package router

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/labstack/echo/v5"
)

const allowedOrigin = "http://localhost:5173"

func TestCORS(t *testing.T) {
	// nil handlers: every case ends in the CORS or JWT middleware, before any handler runs
	server := NewServer(nil, nil, nil, nil, nil, "test-secret", []string{allowedOrigin})

	testCases := []struct {
		name           string
		method         string
		path           string
		origin         string
		preflightFor   string // Access-Control-Request-Method; empty for a normal request
		wantStatus     int
		wantAllowedFor string // expected Access-Control-Allow-Origin; empty = header must be absent
	}{
		{"preflight from allowed origin", http.MethodOptions, "/notebooks", allowedOrigin, http.MethodPost, http.StatusNoContent, allowedOrigin},
		{"preflight for a path with an id", http.MethodOptions, "/transactions/0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7d", allowedOrigin, http.MethodPut, http.StatusNoContent, allowedOrigin},
		{"preflight from other origin", http.MethodOptions, "/notebooks", "https://evil.example", http.MethodPost, http.StatusNoContent, ""},
		{"401 is readable by allowed origin", http.MethodGet, "/users/me", allowedOrigin, "", http.StatusUnauthorized, allowedOrigin},
		{"401 to other origin has no CORS header", http.MethodGet, "/users/me", "https://evil.example", "", http.StatusUnauthorized, ""},
		// CSRF guard runs before any handler, so even login from another site's page is refused
		{"login from other origin is 403", http.MethodPost, "/auth/login", "https://evil.example", "", http.StatusForbidden, ""},
		{"logout from other origin is 403", http.MethodPost, "/auth/logout", "https://evil.example", "", http.StatusForbidden, ""},
	}

	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			request := httptest.NewRequest(testCase.method, testCase.path, nil)
			request.Header.Set(echo.HeaderOrigin, testCase.origin)
			if testCase.preflightFor != "" {
				request.Header.Set(echo.HeaderAccessControlRequestMethod, testCase.preflightFor)
				request.Header.Set(echo.HeaderAccessControlRequestHeaders, "authorization,content-type")
			}
			recorder := httptest.NewRecorder()
			server.ServeHTTP(recorder, request)

			if recorder.Code != testCase.wantStatus {
				t.Fatalf("status = %d, want %d", recorder.Code, testCase.wantStatus)
			}
			header := recorder.Header()
			if got := header.Get(echo.HeaderAccessControlAllowOrigin); got != testCase.wantAllowedFor {
				t.Fatalf("Access-Control-Allow-Origin = %q, want %q", got, testCase.wantAllowedFor)
			}
			if testCase.preflightFor == "" || testCase.wantAllowedFor == "" {
				return
			}
			// an allowed preflight also lists what the real request may send
			for name, want := range map[string]string{
				echo.HeaderAccessControlAllowMethods:     "GET,POST,PUT,DELETE",
				echo.HeaderAccessControlAllowHeaders:     "Authorization,Content-Type",
				echo.HeaderAccessControlMaxAge:           "600",
				echo.HeaderAccessControlAllowCredentials: "true",
			} {
				if got := header.Get(name); got != want {
					t.Errorf("%s = %q, want %q", name, got, want)
				}
			}
		})
	}
}
