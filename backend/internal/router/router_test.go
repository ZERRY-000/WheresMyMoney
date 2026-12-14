package router

import (
	"context"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/labstack/echo/v5"

	"wheresmymoney/internal/handler"
	appmw "wheresmymoney/internal/middleware"
)

const allowedOrigin = "http://localhost:5173"

func TestCORS(t *testing.T) {
	// nil handlers and users: every case ends in the CORS or JWT middleware, before any
	// handler runs or a token is checked against the DB
	server := NewServer(nil, nil, nil, nil, nil, nil, "test-secret", []string{allowedOrigin}, "", nil)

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

// postAuth sends an empty JSON body to an auth route from remoteAddr and returns the status.
func postAuth(server http.Handler, path, remoteAddr string) int {
	request := httptest.NewRequest(http.MethodPost, path, strings.NewReader("{}"))
	request.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	request.RemoteAddr = remoteAddr
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	return recorder.Code
}

func TestAuthRateLimit(t *testing.T) {
	// a nil service is fine: an empty body fails validation (400) before the service is used
	server := NewServer(nil, handler.NewAuthHandler(nil, false), nil, nil, nil, nil, "test-secret", []string{allowedOrigin}, "", nil)
	const attacker = "203.0.113.1:5000"

	for i := range authRateLimit {
		if got := postAuth(server, "/auth/login", attacker); got != http.StatusBadRequest {
			t.Fatalf("attempt %d: status = %d, want %d", i+1, got, http.StatusBadRequest)
		}
	}
	if got := postAuth(server, "/auth/login", attacker); got != http.StatusTooManyRequests {
		t.Fatalf("login past the limit: status = %d, want %d", got, http.StatusTooManyRequests)
	}
	// register shares the quota, so it's blocked too
	if got := postAuth(server, "/auth/register", attacker); got != http.StatusTooManyRequests {
		t.Fatalf("register past the limit: status = %d, want %d", got, http.StatusTooManyRequests)
	}
	// the quota is per IP, so someone else still gets through
	if got := postAuth(server, "/auth/login", "198.51.100.7:5000"); got != http.StatusBadRequest {
		t.Fatalf("other IP: status = %d, want %d", got, http.StatusBadRequest)
	}
}

const testOriginSecret = "0123456789abcdef0123456789abcdef"

// postAuthVia is postAuth for a request that came through the proxy: the connection is from
// 127.0.0.1 (the Lambda Web Adapter) and the visitor claims to be fakeIP in X-Real-IP and
// X-Forwarded-For (values a visitor could get through Vercel). originSecret "" leaves out
// X-Origin-Secret.
func postAuthVia(server http.Handler, path, fakeIP, originSecret string) int {
	request := httptest.NewRequest(http.MethodPost, path, strings.NewReader("{}"))
	request.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	request.Header.Set(echo.HeaderXRealIP, fakeIP)
	request.Header.Set(echo.HeaderXForwardedFor, fakeIP)
	if originSecret != "" {
		request.Header.Set(appmw.HeaderOriginSecret, originSecret)
	}
	request.RemoteAddr = "127.0.0.1:40000"
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	return recorder.Code
}

func TestAuthRateLimitIgnoresIPHeaders(t *testing.T) {
	// a new fake IP header on every try must not reset the quota, with ORIGIN_SECRET (Lambda)
	// or without (local, CI): the IP is always the connection's
	for _, originSecret := range []string{testOriginSecret, ""} {
		t.Run(fmt.Sprintf("origin secret set: %v", originSecret != ""), func(t *testing.T) {
			server := NewServer(nil, handler.NewAuthHandler(nil, false), nil, nil, nil, nil, "test-secret", []string{allowedOrigin}, originSecret, nil)

			for i := range authRateLimit {
				fakeIP := fmt.Sprintf("203.0.113.%d", i+1)
				if got := postAuthVia(server, "/auth/login", fakeIP, originSecret); got != http.StatusBadRequest {
					t.Fatalf("attempt %d: status = %d, want %d", i+1, got, http.StatusBadRequest)
				}
			}
			if got := postAuthVia(server, "/auth/login", "203.0.113.250", originSecret); got != http.StatusTooManyRequests {
				t.Fatalf("login past the limit with a new fake IP: status = %d, want %d", got, http.StatusTooManyRequests)
			}
		})
	}
}

func TestOriginSecretRequiredBehindProxy(t *testing.T) {
	// straight to the Function URL: no secret or a wrong one gets 403
	server := NewServer(nil, handler.NewAuthHandler(nil, false), nil, nil, nil, nil, "test-secret", []string{allowedOrigin}, testOriginSecret, nil)

	if got := postAuthVia(server, "/auth/login", "192.0.2.50", ""); got != http.StatusForbidden {
		t.Fatalf("without the origin secret: status = %d, want %d", got, http.StatusForbidden)
	}
	if got := postAuthVia(server, "/auth/login", "192.0.2.50", "wrong-secret"); got != http.StatusForbidden {
		t.Fatalf("with a wrong origin secret: status = %d, want %d", got, http.StatusForbidden)
	}
	if got := postAuthVia(server, "/auth/login", "192.0.2.50", testOriginSecret); got != http.StatusBadRequest {
		t.Fatalf("with the origin secret: status = %d, want %d", got, http.StatusBadRequest)
	}
}

func TestHealthzWithoutOriginSecretHeader(t *testing.T) {
	// the Lambda Web Adapter's readiness check has no X-Origin-Secret and must still get 200
	server := NewServer(nil, nil, nil, nil, nil, nil, "test-secret", []string{allowedOrigin}, testOriginSecret, nil)

	request := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", recorder.Code)
	}
}

func TestHealthz(t *testing.T) {
	// nil handlers and users: /healthz uses no handler, service or DB
	server := NewServer(nil, nil, nil, nil, nil, nil, "test-secret", []string{allowedOrigin}, "", nil)

	request := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK || recorder.Body.String() != "ok" {
		t.Fatalf("status = %d, body = %q, want 200 \"ok\"", recorder.Code, recorder.Body)
	}
}

func TestBodyLimit(t *testing.T) {
	server := NewServer(nil, handler.NewAuthHandler(nil, false), nil, nil, nil, nil, "test-secret", []string{allowedOrigin}, "", nil)

	body := `{"username":"` + strings.Repeat("a", 65*1024) + `"}`
	request := httptest.NewRequest(http.MethodPost, "/auth/register", strings.NewReader(body))
	request.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status = %d, want %d", recorder.Code, http.StatusRequestEntityTooLarge)
	}
}

func TestGoogleRoutes(t *testing.T) {
	get := func(server *echo.Echo, path string) int {
		recorder := httptest.NewRecorder()
		server.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, path, nil))
		return recorder.Code
	}

	// GOOGLE_CLIENT_ID not set: no Google routes
	off := NewServer(nil, nil, nil, nil, nil, nil, "test-secret", []string{allowedOrigin}, "", nil)
	for _, path := range []string{"/auth/google/login", "/auth/google/callback", "/auth/google/link"} {
		if code := get(off, path); code != http.StatusNotFound {
			t.Errorf("off: GET %s = %d, want 404", path, code)
		}
	}

	// set: linking needs a logged-in user (nil provider and accounts: the JWT check stops it first)
	google := handler.NewGoogleAuthHandler(nil, nil, handler.NewAuthHandler(nil, false), "test-secret")
	on := NewServer(nil, nil, nil, nil, nil, nil, "test-secret", []string{allowedOrigin}, "", google)
	if code := get(on, "/auth/google/link"); code != http.StatusUnauthorized {
		t.Errorf("on: GET /auth/google/link without a token = %d, want 401", code)
	}
	// a callback without the oauth_google cookie goes back to the login page
	if code := get(on, "/auth/google/callback?code=x&state=y"); code != http.StatusFound {
		t.Errorf("on: GET /auth/google/callback without the cookie = %d, want 302", code)
	}
}

// activeUsers says every user still exists, so a validly signed token passes the JWT check.
type activeUsers struct{}

func (activeUsers) TokenVersion(context.Context, uuid.UUID) (int, bool, error) { return 0, true, nil }

func TestBatchBodyLimit(t *testing.T) {
	const secret = "test-secret"
	// a nil service is fine: the one item below is invalid, so the handler answers 400
	// before calling it
	server := NewServer(nil, nil, nil, nil, handler.NewTransactionHandler(nil), activeUsers{}, secret, []string{allowedOrigin}, "", nil)
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{
		Subject:   "0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7d",
		ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
	}).SignedString([]byte(secret))
	if err != nil {
		t.Fatal(err)
	}

	testCases := []struct {
		name       string
		size       int // bytes of padding in the item's topic
		wantStatus int
	}{
		{"over the 64 KB of other routes, under 2 MB", 1024 * 1024, http.StatusBadRequest},
		{"over 2 MB", 2*1024*1024 + 1024, http.StatusRequestEntityTooLarge},
	}
	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			body := `{"items": [{"type": "x", "topic": "` + strings.Repeat("a", testCase.size) + `", "amount": 1}]}`
			request := httptest.NewRequest(http.MethodPost, "/notebooks/0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7d/transactions/batch", strings.NewReader(body))
			request.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
			request.Header.Set(echo.HeaderAuthorization, "Bearer "+token)
			recorder := httptest.NewRecorder()
			server.ServeHTTP(recorder, request)

			if recorder.Code != testCase.wantStatus {
				t.Fatalf("status = %d, want %d (body %.200s)", recorder.Code, testCase.wantStatus, recorder.Body)
			}
			// the 400 must come from the handler having read the whole body
			if testCase.wantStatus == http.StatusBadRequest && !strings.Contains(recorder.Body.String(), "type must be income or expense") {
				t.Errorf("body = %.200s, want the item's validation error", recorder.Body)
			}
		})
	}
}

func TestImportBodyLimit(t *testing.T) {
	const secret = "test-secret"
	// a nil service is fine: a .txt file gets 400 before the handler would call it
	server := NewServer(nil, nil, nil, nil, handler.NewTransactionHandler(nil), activeUsers{}, secret, []string{allowedOrigin}, "", nil)
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{
		Subject:   "0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7d",
		ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
	}).SignedString([]byte(secret))
	if err != nil {
		t.Fatal(err)
	}

	testCases := []struct {
		name       string
		size       int // bytes of the file
		wantStatus int
	}{
		{"over the 64 KB of other routes, under 1 MB", 512 * 1024, http.StatusBadRequest},
		{"over the route's limit", 1100 * 1024, http.StatusRequestEntityTooLarge},
	}
	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			var body strings.Builder
			w := multipart.NewWriter(&body)
			part, err := w.CreateFormFile("file", "a.txt")
			if err != nil {
				t.Fatal(err)
			}
			part.Write([]byte(strings.Repeat("a", testCase.size)))
			w.Close()
			request := httptest.NewRequest(http.MethodPost, "/notebooks/0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7d/transactions/import", strings.NewReader(body.String()))
			request.Header.Set(echo.HeaderContentType, w.FormDataContentType())
			request.Header.Set(echo.HeaderAuthorization, "Bearer "+token)
			recorder := httptest.NewRecorder()
			server.ServeHTTP(recorder, request)

			if recorder.Code != testCase.wantStatus {
				t.Fatalf("status = %d, want %d (body %.200s)", recorder.Code, testCase.wantStatus, recorder.Body)
			}
			// the 400 must come from the handler having read the file
			if testCase.wantStatus == http.StatusBadRequest && !strings.Contains(recorder.Body.String(), "file must be .csv or .xlsx") {
				t.Errorf("body = %.200s, want the handler's file type error", recorder.Body)
			}
		})
	}
}

func TestExtractLimits(t *testing.T) {
	const secret = "test-secret"
	// a nil service and no extractor: a file that isn't a picture gets 400, and a note 503,
	// before the handler would call either
	server := NewServer(nil, nil, nil, nil, handler.NewTransactionHandler(nil), activeUsers{}, secret, []string{allowedOrigin}, "", nil)
	tokenFor := func(sub string) string {
		token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{
			Subject:   sub,
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		}).SignedString([]byte(secret))
		if err != nil {
			t.Fatal(err)
		}
		return token
	}
	post := func(token string, fileSize int) *httptest.ResponseRecorder {
		var body strings.Builder
		w := multipart.NewWriter(&body)
		if fileSize > 0 {
			part, err := w.CreateFormFile("file", "a.txt")
			if err != nil {
				t.Fatal(err)
			}
			part.Write([]byte(strings.Repeat("a", fileSize)))
		} else {
			w.WriteField("text", "lunch 50")
		}
		w.Close()
		request := httptest.NewRequest(http.MethodPost, "/notebooks/0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7d/transactions/extract", strings.NewReader(body.String()))
		request.Header.Set(echo.HeaderContentType, w.FormDataContentType())
		request.Header.Set(echo.HeaderAuthorization, "Bearer "+token)
		recorder := httptest.NewRecorder()
		server.ServeHTTP(recorder, request)
		return recorder
	}

	alice := tokenFor("0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7d")
	t.Run("over the 64 KB of other routes, under 4 MB", func(t *testing.T) {
		recorder := post(alice, 3*1024*1024)
		if recorder.Code != http.StatusBadRequest || !strings.Contains(recorder.Body.String(), "must be a JPEG") {
			t.Fatalf("got %d %.200s, want the handler's file type error", recorder.Code, recorder.Body)
		}
	})
	t.Run("over the route's limit", func(t *testing.T) {
		if recorder := post(alice, 4*1024*1024+100*1024); recorder.Code != http.StatusRequestEntityTooLarge {
			t.Fatalf("status = %d, want 413", recorder.Code)
		}
	})

	t.Run("rate limited per user", func(t *testing.T) {
		bob := tokenFor("0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7e")
		for i := range extractRateLimit {
			if recorder := post(bob, 0); recorder.Code != http.StatusServiceUnavailable {
				t.Fatalf("request %d: status = %d, want 503 (no API key)", i+1, recorder.Code)
			}
		}
		if recorder := post(bob, 0); recorder.Code != http.StatusTooManyRequests || !strings.Contains(recorder.Body.String(), "too many reads; try again in a minute") {
			t.Fatalf("past the limit: got %d %s, want 429 with the app's message", recorder.Code, recorder.Body)
		}
		// another user has a quota of their own
		carol := tokenFor("0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7f")
		if recorder := post(carol, 0); recorder.Code != http.StatusServiceUnavailable {
			t.Fatalf("another user: status = %d, want 503", recorder.Code)
		}
	})
}
