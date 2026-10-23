package handler

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/labstack/echo/v5"

	"wheresmymoney/internal/middleware"
)

func TestLogoutClearsCookie(t *testing.T) {
	for _, secure := range []bool{true, false} {
		h := NewAuthHandler(nil, secure) // Logout doesn't use the service
		recorder := httptest.NewRecorder()
		echoContext := echo.New().NewContext(httptest.NewRequest(http.MethodPost, "/auth/logout", nil), recorder)

		if err := h.Logout(echoContext); err != nil {
			t.Fatal(err)
		}
		if recorder.Code != http.StatusNoContent {
			t.Fatalf("status = %d, want %d", recorder.Code, http.StatusNoContent)
		}
		cookies := recorder.Result().Cookies()
		if len(cookies) != 1 {
			t.Fatalf("got %d cookies, want 1", len(cookies))
		}
		c := cookies[0]
		// a browser only drops the cookie if name and path match the one login set
		if c.Name != middleware.TokenCookie || c.Path != "/" || c.Value != "" {
			t.Errorf("cookie = %q=%q path %q, want %q=\"\" path \"/\"", c.Name, c.Value, c.Path, middleware.TokenCookie)
		}
		if c.MaxAge >= 0 {
			t.Errorf("MaxAge = %d, want negative (delete now)", c.MaxAge)
		}
		if !c.HttpOnly || c.SameSite != http.SameSiteStrictMode || c.Secure != secure {
			t.Errorf("HttpOnly=%v SameSite=%v Secure=%v, want true Strict %v", c.HttpOnly, c.SameSite, c.Secure, secure)
		}
	}
}
