package handler

import (
	"errors"
	"math"
	"net/http"
	"net/mail"
	"strconv"
	"strings"

	"github.com/labstack/echo/v5"

	"wheresmymoney/internal/middleware"
	"wheresmymoney/internal/repository"
	"wheresmymoney/internal/service"
)

type AuthHandler struct {
	svc          *service.AuthService
	cookieSecure bool // Secure flag of the token cookie (config COOKIE_SECURE)
}

func NewAuthHandler(svc *service.AuthService, cookieSecure bool) *AuthHandler {
	return &AuthHandler{svc: svc, cookieSecure: cookieSecure}
}

// tokenCookie builds the token cookie; login and logout share it so the attributes match
// (a browser only replaces a cookie with the same name, path and domain).
// HttpOnly keeps it away from JS (XSS can't read it); SameSite=Strict keeps other sites'
// pages from sending it, so the frontend and the API must be on the same site.
func (h *AuthHandler) tokenCookie(value string, maxAge int) *http.Cookie {
	return &http.Cookie{
		Name:     middleware.TokenCookie,
		Value:    value,
		Path:     "/",
		MaxAge:   maxAge, // seconds; negative deletes the cookie
		HttpOnly: true,
		Secure:   h.cookieSecure,
		SameSite: http.SameSiteStrictMode,
	}
}

// DeviceCookie remembers that this browser has logged in to an email before, so the per-email
// login limit doesn't apply to it (service.AuthService.DeviceToken). Logout keeps it.
const DeviceCookie = "device"

const deviceCookieMaxAge = 365 * 24 * 60 * 60 // seconds: a year

// deviceCookie builds the device cookie, with the token cookie's attributes but a year to live.
func (h *AuthHandler) deviceCookie(value string) *http.Cookie {
	return &http.Cookie{
		Name:     DeviceCookie,
		Value:    value,
		Path:     "/",
		MaxAge:   deviceCookieMaxAge,
		HttpOnly: true,
		Secure:   h.cookieSecure,
		SameSite: http.SameSiteStrictMode,
	}
}

type registerRequest struct {
	Username string `json:"username"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (h *AuthHandler) Register(c *echo.Context) error {
	var req registerRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	if req.Username == "" || req.Email == "" || req.Password == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "username, email and password are required")
	}
	// ParseAddress also accepts "Name <a@b.com>", so require the parsed
	// address to equal the input to allow only a bare email
	addr, err := mail.ParseAddress(req.Email)
	if err != nil || addr.Address != req.Email {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid email")
	}
	// bcrypt rejects inputs over 72 bytes
	if len(req.Password) < 8 || len(req.Password) > 72 {
		return echo.NewHTTPError(http.StatusBadRequest, "password must be 8-72 characters")
	}

	u, err := h.svc.Register(c.Request().Context(), req.Username, req.Email, req.Password)
	if errors.Is(err, repository.ErrEmailTaken) {
		return echo.NewHTTPError(http.StatusConflict, "email already taken")
	}
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, u)
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (h *AuthHandler) Login(c *echo.Context) error {
	var req loginRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
	}
	// normalize the same way as register so the lookup matches
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	if req.Email == "" || req.Password == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "email and password are required")
	}

	var device string
	if cookie, err := c.Cookie(DeviceCookie); err == nil {
		device = cookie.Value
	}
	token, err := h.svc.Login(c.Request().Context(), req.Email, req.Password, device)
	if errors.Is(err, service.ErrInvalidCredentials) {
		return echo.NewHTTPError(http.StatusUnauthorized, "invalid email or password")
	}
	var tooMany *service.TooManyAttemptsError
	if errors.As(err, &tooMany) {
		c.Response().Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(tooMany.RetryAfter.Seconds()))))
		return echo.NewHTTPError(http.StatusTooManyRequests, tooMany.Error())
	}
	if err != nil {
		return err
	}
	// the browser keeps the cookies; the token in the body is for non-browser clients (Bruno, curl)
	c.SetCookie(h.tokenCookie(token, int(service.TokenTTL.Seconds())))
	c.SetCookie(h.deviceCookie(h.svc.DeviceToken(req.Email)))
	return c.JSON(http.StatusOK, map[string]string{"token": token})
}

// Logout clears the token cookie. It needs no token and always succeeds. The JWT itself
// stays valid until it expires (it is stateless); this only removes the browser's copy.
func (h *AuthHandler) Logout(c *echo.Context) error {
	c.SetCookie(h.tokenCookie("", -1))
	return c.NoContent(http.StatusNoContent)
}

type changePasswordRequest struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

// ChangePassword (PUT /users/me/password) changes the password, or sets one for a user who has
// none (signed up with Google). With a password, current_password must match, so a stolen
// session alone can't lock the owner out. The change logs out every token issued before, so
// this device gets a new one: the token cookie, and in the body for non-browser clients.
func (h *AuthHandler) ChangePassword(c *echo.Context) error {
	var req changePasswordRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
	}
	// same rule as register; bcrypt rejects inputs over 72 bytes
	if len(req.NewPassword) < 8 || len(req.NewPassword) > 72 {
		return echo.NewHTTPError(http.StatusBadRequest, "password must be 8-72 characters")
	}

	token, err := h.svc.ChangePassword(c.Request().Context(), middleware.UserID(c), req.CurrentPassword, req.NewPassword)
	if errors.Is(err, service.ErrWrongPassword) {
		return echo.NewHTTPError(http.StatusForbidden, "current password is wrong")
	}
	if errors.Is(err, repository.ErrUserNotFound) {
		return echo.NewHTTPError(http.StatusNotFound, "user not found")
	}
	if err != nil {
		return err
	}
	c.SetCookie(h.tokenCookie(token, int(service.TokenTTL.Seconds())))
	return c.JSON(http.StatusOK, map[string]string{"token": token})
}
