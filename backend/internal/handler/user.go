package handler

import (
	"errors"
	"net/http"
	"net/mail"
	"strings"

	"github.com/labstack/echo/v5"

	"wheresmymoney/internal/middleware"
	"wheresmymoney/internal/repository"
	"wheresmymoney/internal/service"
)

type UserHandler struct {
	svc *service.UserService
}

func NewUserHandler(svc *service.UserService) *UserHandler {
	return &UserHandler{svc: svc}
}

func (h *UserHandler) GetMe(c *echo.Context) error {
	u, err := h.svc.GetByID(c.Request().Context(), middleware.UserID(c))
	if errors.Is(err, repository.ErrUserNotFound) {
		return echo.NewHTTPError(http.StatusNotFound, "user not found")
	}
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, u)
}

type updateUserRequest struct {
	Username *string `json:"username"` // nil = leave unchanged
	Email    *string `json:"email"`    // nil = leave unchanged
}

func (h *UserHandler) UpdateMe(c *echo.Context) error {
	var req updateUserRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
	}
	if req.Username == nil && req.Email == nil {
		return echo.NewHTTPError(http.StatusBadRequest, "username or email is required")
	}
	if req.Username != nil && *req.Username == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "username must not be empty")
	}
	if req.Email != nil {
		email := strings.ToLower(strings.TrimSpace(*req.Email))
		// require a bare address, same as register
		addr, err := mail.ParseAddress(email)
		if err != nil || addr.Address != email {
			return echo.NewHTTPError(http.StatusBadRequest, "invalid email")
		}
		req.Email = &email
	}

	u, err := h.svc.Update(c.Request().Context(), middleware.UserID(c), req.Username, req.Email)
	if errors.Is(err, repository.ErrUserNotFound) {
		return echo.NewHTTPError(http.StatusNotFound, "user not found")
	}
	if errors.Is(err, repository.ErrEmailTaken) {
		return echo.NewHTTPError(http.StatusConflict, "email already taken")
	}
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, u)
}

func (h *UserHandler) DeleteMe(c *echo.Context) error {
	err := h.svc.Delete(c.Request().Context(), middleware.UserID(c))
	if errors.Is(err, repository.ErrUserNotFound) {
		return echo.NewHTTPError(http.StatusNotFound, "user not found")
	}
	if err != nil {
		return err
	}
	return c.NoContent(http.StatusNoContent)
}

type changePasswordRequest struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

// ChangePassword needs the current password, so a stolen session alone can't lock the
// owner out. JWTs are stateless: a token issued before the change stays valid until it
// expires, so other devices stay logged in until then.
func (h *UserHandler) ChangePassword(c *echo.Context) error {
	var req changePasswordRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
	}
	if req.CurrentPassword == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "current_password is required")
	}
	// same rule as register; bcrypt rejects inputs over 72 bytes
	if len(req.NewPassword) < 8 || len(req.NewPassword) > 72 {
		return echo.NewHTTPError(http.StatusBadRequest, "password must be 8-72 characters")
	}

	err := h.svc.ChangePassword(c.Request().Context(), middleware.UserID(c), req.CurrentPassword, req.NewPassword)
	if errors.Is(err, service.ErrWrongPassword) {
		return echo.NewHTTPError(http.StatusForbidden, "current password is wrong")
	}
	if errors.Is(err, repository.ErrUserNotFound) {
		return echo.NewHTTPError(http.StatusNotFound, "user not found")
	}
	if err != nil {
		return err
	}
	return c.NoContent(http.StatusNoContent)
}
