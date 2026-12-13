package handler

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/labstack/echo/v5"

	"wheresmymoney/internal/middleware"
	"wheresmymoney/internal/model"
	"wheresmymoney/internal/service"
)

const googleTestSecret = "test-secret"

// fakeGoogle stands in for Google: AuthCodeURL records what it got, Exchange returns claims
// (or err) and records the verifier and nonce the handler sent.
type fakeGoogle struct {
	claims                       service.GoogleClaims
	err                          error
	gotState, gotNonce, gotVerif string
}

func (f *fakeGoogle) AuthCodeURL(state, nonce, verifier string) string {
	f.gotState, f.gotNonce, f.gotVerif = state, nonce, verifier
	return "https://accounts.google.com/o/oauth2/v2/auth?state=" + url.QueryEscape(state)
}

func (f *fakeGoogle) Exchange(_ context.Context, code, verifier, nonce string) (service.GoogleClaims, error) {
	if code != "the-code" || verifier != f.gotVerif || nonce != f.gotNonce {
		return service.GoogleClaims{}, errors.New("wrong code, verifier or nonce")
	}
	return f.claims, f.err
}

// fakeAccounts records the Login and Link calls and answers with err; Login says reclaimed.
type fakeAccounts struct {
	err       error
	reclaimed bool
	loggedIn  bool
	linkedTo  uuid.UUID
}

func (f *fakeAccounts) Login(context.Context, service.GoogleClaims) (service.GoogleLogin, error) {
	f.loggedIn = f.err == nil
	return service.GoogleLogin{Token: "the-token", User: model.User{Email: "a@example.com"}, Reclaimed: f.reclaimed}, f.err
}

func (f *fakeAccounts) Link(_ context.Context, id uuid.UUID, _ service.GoogleClaims) error {
	if f.err == nil {
		f.linkedTo = id
	}
	return f.err
}

func (f *fakeAccounts) DeviceToken(string) string { return "the-device" }

func newGoogleTestHandler(g *fakeGoogle, a *fakeAccounts) *GoogleAuthHandler {
	return NewGoogleAuthHandler(g, a, NewAuthHandler(nil, true), googleTestSecret)
}

// startGoogle runs Login (or Link for uid) and returns the oauth_google cookie it set.
func startGoogle(t *testing.T, h *GoogleAuthHandler, uid uuid.UUID) *http.Cookie {
	t.Helper()
	recorder := httptest.NewRecorder()
	c := echo.New().NewContext(httptest.NewRequest(http.MethodGet, "/auth/google/login", nil), recorder)
	handle := h.Login
	if uid != uuid.Nil {
		c.Set("userID", uid) // what the JWT middleware sets
		handle = h.Link
	}
	if err := handle(c); err != nil {
		t.Fatal(err)
	}
	for _, cookie := range recorder.Result().Cookies() {
		if cookie.Name == GoogleStateCookie {
			return cookie
		}
	}
	t.Fatal("no oauth_google cookie")
	return nil
}

// callback runs Callback with the query and the cookie (nil = none), returning the response.
func callback(t *testing.T, h *GoogleAuthHandler, query string, cookie *http.Cookie) *http.Response {
	t.Helper()
	request := httptest.NewRequest(http.MethodGet, "/auth/google/callback?"+query, nil)
	if cookie != nil {
		request.AddCookie(cookie)
	}
	recorder := httptest.NewRecorder()
	if err := h.Callback(echo.New().NewContext(request, recorder)); err != nil {
		t.Fatal(err)
	}
	return recorder.Result()
}

func cookieNamed(res *http.Response, name string) *http.Cookie {
	for _, c := range res.Cookies() {
		if c.Name == name {
			return c
		}
	}
	return nil
}

func TestGoogleStart(t *testing.T) {
	g := &fakeGoogle{}
	h := newGoogleTestHandler(g, &fakeAccounts{})
	recorder := httptest.NewRecorder()
	c := echo.New().NewContext(httptest.NewRequest(http.MethodGet, "/auth/google/login", nil), recorder)
	if err := h.Login(c); err != nil {
		t.Fatal(err)
	}

	if recorder.Code != http.StatusFound {
		t.Fatalf("status = %d, want 302", recorder.Code)
	}
	if loc := recorder.Header().Get("Location"); loc != g.AuthCodeURL(g.gotState, g.gotNonce, g.gotVerif) {
		t.Errorf("Location = %q, want Google's URL", loc)
	}
	if g.gotState == "" || g.gotNonce == "" || len(g.gotVerif) < 43 {
		t.Errorf("state %q nonce %q verifier %q: want random values, a verifier of 43+ characters", g.gotState, g.gotNonce, g.gotVerif)
	}
	cookie := cookieNamed(recorder.Result(), GoogleStateCookie)
	if cookie == nil {
		t.Fatal("no oauth_google cookie")
	}
	// Lax, or the browser won't send it back on Google's redirect
	if !cookie.HttpOnly || !cookie.Secure || cookie.SameSite != http.SameSiteLaxMode || cookie.Path != "/" || cookie.MaxAge != 600 {
		t.Errorf("cookie HttpOnly=%v Secure=%v SameSite=%v Path=%q MaxAge=%d, want true true Lax / 600",
			cookie.HttpOnly, cookie.Secure, cookie.SameSite, cookie.Path, cookie.MaxAge)
	}
	// the cookie can't stand in for a login token: the JWT middleware wants a user id in sub
	var claims jwt.RegisteredClaims
	if _, _, err := jwt.NewParser().ParseUnverified(cookie.Value, &claims); err != nil || claims.Subject != "" {
		t.Errorf("cookie JWT sub = %q (err %v), want none", claims.Subject, err)
	}
}

func TestGoogleCallbackLogin(t *testing.T) {
	g := &fakeGoogle{claims: service.GoogleClaims{Sub: "sub", Email: "a@example.com", EmailVerified: true}}
	accounts := &fakeAccounts{}
	h := newGoogleTestHandler(g, accounts)
	cookie := startGoogle(t, h, uuid.Nil)

	res := callback(t, h, "code=the-code&state="+url.QueryEscape(g.gotState), cookie)
	if loc := res.Header.Get("Location"); res.StatusCode != http.StatusFound || loc != "/management" {
		t.Fatalf("got %d to %q, want 302 to /management", res.StatusCode, loc)
	}
	if !accounts.loggedIn {
		t.Error("Login not called")
	}
	token := cookieNamed(res, middleware.TokenCookie)
	if token == nil || token.Value != "the-token" || token.SameSite != http.SameSiteStrictMode {
		t.Errorf("token cookie = %+v, want the-token, the password login's attributes", token)
	}
	if device := cookieNamed(res, DeviceCookie); device == nil || device.Value != "the-device" {
		t.Errorf("device cookie = %+v, want the-device", device)
	}
	if state := cookieNamed(res, GoogleStateCookie); state == nil || state.MaxAge >= 0 {
		t.Errorf("oauth_google cookie = %+v, want deleted", state)
	}
}

// A login that took the email's user back goes to Account (to set a password), logged in.
func TestGoogleCallbackReclaimed(t *testing.T) {
	g := &fakeGoogle{claims: service.GoogleClaims{Sub: "sub", Email: "a@gmail.com", EmailVerified: true}}
	h := newGoogleTestHandler(g, &fakeAccounts{reclaimed: true})
	cookie := startGoogle(t, h, uuid.Nil)

	res := callback(t, h, "code=the-code&state="+url.QueryEscape(g.gotState), cookie)
	if loc := res.Header.Get("Location"); res.StatusCode != http.StatusFound || loc != "/account?google=reclaimed" {
		t.Fatalf("got %d to %q, want 302 to /account?google=reclaimed", res.StatusCode, loc)
	}
	if token := cookieNamed(res, middleware.TokenCookie); token == nil || token.Value != "the-token" {
		t.Errorf("token cookie = %+v, want the-token", token)
	}
}

func TestGoogleCallbackRefused(t *testing.T) {
	expired := func() *http.Cookie {
		st := googleState{RegisteredClaims: jwt.RegisteredClaims{
			Audience:  jwt.ClaimStrings{googleStateAudience},
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(-time.Minute)),
		}, State: "s", Mode: googleModeLogin}
		v, _ := jwt.NewWithClaims(jwt.SigningMethodHS256, st).SignedString([]byte(googleTestSecret))
		return &http.Cookie{Name: GoogleStateCookie, Value: v}
	}

	tests := []struct {
		name       string
		query      func(state string) string
		cookie     func(good *http.Cookie) *http.Cookie
		accountErr error
		want       string
	}{
		{"no cookie", func(s string) string { return "code=the-code&state=" + s },
			func(*http.Cookie) *http.Cookie { return nil }, nil, "/login?error=google"},
		{"state doesn't match (CSRF)", func(string) string { return "code=the-code&state=someone-elses" },
			func(c *http.Cookie) *http.Cookie { return c }, nil, "/login?error=google"},
		{"cookie edited", func(s string) string { return "code=the-code&state=" + s },
			func(c *http.Cookie) *http.Cookie { return &http.Cookie{Name: c.Name, Value: c.Value + "x"} }, nil, "/login?error=google"},
		{"cookie expired", func(string) string { return "code=the-code&state=s" },
			func(*http.Cookie) *http.Cookie { return expired() }, nil, "/login?error=google"},
		{"cancelled on Google", func(s string) string { return "error=access_denied&state=" + s },
			func(c *http.Cookie) *http.Cookie { return c }, nil, "/login?error=google_cancelled"},
		{"wrong code", func(s string) string { return "code=stolen&state=" + s },
			func(c *http.Cookie) *http.Cookie { return c }, nil, "/login?error=google"},
		{"email has a password account", func(s string) string { return "code=the-code&state=" + s },
			func(c *http.Cookie) *http.Cookie { return c }, service.ErrGoogleEmailTaken, "/login?error=google_email_taken"},
		{"email not verified", func(s string) string { return "code=the-code&state=" + s },
			func(c *http.Cookie) *http.Cookie { return c }, service.ErrGoogleEmailNotVerified, "/login?error=google_email_unverified"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			g := &fakeGoogle{}
			accounts := &fakeAccounts{err: tt.accountErr}
			h := newGoogleTestHandler(g, accounts)
			good := startGoogle(t, h, uuid.Nil)

			res := callback(t, h, tt.query(url.QueryEscape(g.gotState)), tt.cookie(good))
			if loc := res.Header.Get("Location"); res.StatusCode != http.StatusFound || loc != tt.want {
				t.Errorf("got %d to %q, want 302 to %q", res.StatusCode, loc, tt.want)
			}
			if cookieNamed(res, middleware.TokenCookie) != nil {
				t.Error("token cookie set")
			}
		})
	}
}

func TestGoogleCallbackLink(t *testing.T) {
	uid := uuid.New()
	tests := []struct {
		name string
		err  error
		want string
	}{
		{"linked", nil, "/account?google=linked"},
		{"linked to someone else", service.ErrGoogleAlreadyLinked, "/account?error=google_already_linked"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			g := &fakeGoogle{claims: service.GoogleClaims{Sub: "sub"}}
			accounts := &fakeAccounts{err: tt.err}
			h := newGoogleTestHandler(g, accounts)
			cookie := startGoogle(t, h, uid)

			// no token cookie on the callback (it is Strict): the user comes from oauth_google
			res := callback(t, h, "code=the-code&state="+url.QueryEscape(g.gotState), cookie)
			if loc := res.Header.Get("Location"); loc != tt.want {
				t.Errorf("Location = %q, want %q", loc, tt.want)
			}
			if tt.err == nil && accounts.linkedTo != uid {
				t.Errorf("linked to %v, want %v", accounts.linkedTo, uid)
			}
			if accounts.loggedIn || cookieNamed(res, middleware.TokenCookie) != nil {
				t.Error("a link logged in")
			}
		})
	}
}
