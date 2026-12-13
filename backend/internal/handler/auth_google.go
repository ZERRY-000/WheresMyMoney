package handler

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/labstack/echo/v5"

	"wheresmymoney/internal/middleware"
	"wheresmymoney/internal/service"
)

// GoogleProvider is the Google side of the login (service.GoogleOIDC; a fake in tests).
type GoogleProvider interface {
	AuthCodeURL(state, nonce, verifier string) string
	Exchange(ctx context.Context, code, verifier, nonce string) (service.GoogleClaims, error)
}

// GoogleAccounts is what to do with a verified Google account (service.GoogleAuthService).
type GoogleAccounts interface {
	Login(ctx context.Context, g service.GoogleClaims) (service.GoogleLogin, error)
	Link(ctx context.Context, userID uuid.UUID, g service.GoogleClaims) error
	DeviceToken(email string) string
}

// GoogleStateCookie carries, from the start of a Google login to its callback, what only this
// browser should know: the state, the nonce, the PKCE verifier, and for a link the user.
const GoogleStateCookie = "oauth_google"

const (
	googleStateTTL      = 10 * time.Minute // time to finish on Google's pages
	googleStateAudience = "oauth_google"   // so the cookie's JWT can't pass as a login token, or one as it
	googleModeLogin     = "login"
	googleModeLink      = "link"
)

// where the browser goes after the callback (paths of the frontend, on the same origin)
const (
	googleLoginDone = "/management"
	// a user taken back from whoever had the email lost its password: Account shows why and
	// the form to set one
	googleReclaimDone = "/account?google=reclaimed"
	googleLinkDone    = "/account?google=linked"
	googleLoginFail   = "/login?error="
	googleLinkFail    = "/account?error="
)

// googleState is the GoogleStateCookie value: a JWT signed with the JWT secret, so the browser
// can hold it but not change it (a changed uid would link Google to someone else's user).
type googleState struct {
	jwt.RegisteredClaims
	State    string `json:"state"`
	Nonce    string `json:"nonce"`
	Verifier string `json:"verifier"`
	Mode     string `json:"mode"`          // googleModeLogin or googleModeLink
	UID      string `json:"uid,omitempty"` // the logged-in user, for a link
}

type GoogleAuthHandler struct {
	google   GoogleProvider
	accounts GoogleAccounts
	auth     *AuthHandler // for the token and device cookies, so they match password login's
	secret   []byte
}

func NewGoogleAuthHandler(google GoogleProvider, accounts GoogleAccounts, auth *AuthHandler, jwtSecret string) *GoogleAuthHandler {
	return &GoogleAuthHandler{google: google, accounts: accounts, auth: auth, secret: []byte(jwtSecret)}
}

// Login (GET /auth/google/login) sends the browser to Google to sign in.
func (h *GoogleAuthHandler) Login(c *echo.Context) error {
	return h.start(c, googleModeLogin, "")
}

// Link (GET /auth/google/link, logged in) sends the browser to Google to pick the account to
// link to the logged-in user.
func (h *GoogleAuthHandler) Link(c *echo.Context) error {
	return h.start(c, googleModeLink, middleware.UserID(c).String())
}

func (h *GoogleAuthHandler) start(c *echo.Context, mode, uid string) error {
	now := time.Now()
	st := googleState{
		RegisteredClaims: jwt.RegisteredClaims{
			Audience:  jwt.ClaimStrings{googleStateAudience},
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(googleStateTTL)),
		},
		State:    rand.Text(),
		Nonce:    rand.Text(),
		Verifier: rand.Text() + rand.Text(), // PKCE wants 43-128 characters; this is 52
		Mode:     mode,
		UID:      uid,
	}
	signed, err := jwt.NewWithClaims(jwt.SigningMethodHS256, st).SignedString(h.secret)
	if err != nil {
		return err
	}
	c.SetCookie(h.stateCookie(signed, int(googleStateTTL.Seconds())))
	return c.Redirect(http.StatusFound, h.google.AuthCodeURL(st.State, st.Nonce, st.Verifier))
}

// stateCookie is SameSite=Lax, not Strict like the token cookie: the callback is a navigation
// from Google's site, and a browser sends a Strict cookie only on navigations from this site.
func (h *GoogleAuthHandler) stateCookie(value string, maxAge int) *http.Cookie {
	return &http.Cookie{
		Name:     GoogleStateCookie,
		Value:    value,
		Path:     "/",
		MaxAge:   maxAge, // seconds; negative deletes the cookie
		HttpOnly: true,
		Secure:   h.auth.cookieSecure,
		SameSite: http.SameSiteLaxMode,
	}
}

// readState returns the GoogleStateCookie's claims if the cookie is there, signed by us,
// not expired, and meant for this.
func (h *GoogleAuthHandler) readState(c *echo.Context) (googleState, bool) {
	cookie, err := c.Cookie(GoogleStateCookie)
	if err != nil {
		return googleState{}, false
	}
	var st googleState
	_, err = jwt.ParseWithClaims(cookie.Value, &st,
		func(*jwt.Token) (any, error) { return h.secret, nil },
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Name}),
		jwt.WithAudience(googleStateAudience),
		jwt.WithExpirationRequired(),
	)
	if err != nil {
		return googleState{}, false
	}
	return st, true
}

// Callback (GET /auth/google/callback) is where Google sends the browser back. It always
// redirects to a frontend page, never answers JSON: the person sees it in the address bar.
func (h *GoogleAuthHandler) Callback(c *echo.Context) error {
	st, ok := h.readState(c)
	c.SetCookie(h.stateCookie("", -1)) // used once, whatever happens next
	if !ok {
		return c.Redirect(http.StatusFound, googleLoginFail+"google")
	}
	fail := googleLoginFail
	if st.Mode == googleModeLink {
		fail = googleLinkFail
	}

	// the state proves this browser started this login (CSRF): without it, someone could send
	// a link that finishes a login to their own account in the victim's browser
	q := c.QueryParams()
	if subtle.ConstantTimeCompare([]byte(q.Get("state")), []byte(st.State)) != 1 {
		return c.Redirect(http.StatusFound, fail+"google")
	}
	if q.Get("error") != "" { // e.g. access_denied when the person pressed Cancel
		return c.Redirect(http.StatusFound, fail+"google_cancelled")
	}
	ctx := c.Request().Context()
	claims, err := h.google.Exchange(ctx, q.Get("code"), st.Verifier, st.Nonce)
	if err != nil {
		slog.Warn("google callback: exchange or verify failed", "error", err)
		return c.Redirect(http.StatusFound, fail+"google")
	}

	if st.Mode == googleModeLink {
		return h.finishLink(c, st.UID, claims)
	}
	login, err := h.accounts.Login(ctx, claims)
	switch {
	case errors.Is(err, service.ErrGoogleEmailTaken):
		return c.Redirect(http.StatusFound, fail+"google_email_taken")
	case errors.Is(err, service.ErrGoogleEmailNotVerified):
		return c.Redirect(http.StatusFound, fail+"google_email_unverified")
	case err != nil:
		slog.Error("google login failed", "error", err)
		return c.Redirect(http.StatusFound, fail+"google")
	}
	c.SetCookie(h.auth.tokenCookie(login.Token, int(service.TokenTTL.Seconds())))
	c.SetCookie(h.auth.deviceCookie(h.accounts.DeviceToken(login.User.Email)))
	if login.Reclaimed {
		return c.Redirect(http.StatusFound, googleReclaimDone)
	}
	return c.Redirect(http.StatusFound, googleLoginDone)
}

func (h *GoogleAuthHandler) finishLink(c *echo.Context, uid string, claims service.GoogleClaims) error {
	userID, err := uuid.Parse(uid)
	if err != nil {
		return c.Redirect(http.StatusFound, googleLinkFail+"google")
	}
	err = h.accounts.Link(c.Request().Context(), userID, claims)
	switch {
	case errors.Is(err, service.ErrGoogleAlreadyLinked):
		return c.Redirect(http.StatusFound, googleLinkFail+"google_already_linked")
	case err != nil: // includes the user deleted since the link started
		slog.Error("google link failed", "error", err)
		return c.Redirect(http.StatusFound, googleLinkFail+"google")
	}
	return c.Redirect(http.StatusFound, googleLinkDone)
}
