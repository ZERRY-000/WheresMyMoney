package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/labstack/echo/v5"
)

func TestRequireOriginSecret(t *testing.T) {
	const secret = "0123456789abcdef0123456789abcdef"

	testCases := []struct {
		name     string
		secret   string // what the server is configured with
		path     string
		header   string // X-Origin-Secret sent, "" = none
		wantPass bool
	}{
		{"check off: no header", "", "/auth/login", "", true},
		{"check off: any header", "", "/auth/login", "whatever", true},
		{"right secret", secret, "/auth/login", secret, true},
		{"no header (straight to the Function URL)", secret, "/auth/login", "", false},
		{"wrong secret", secret, "/auth/login", "0123456789abcdef0123456789abcdeX", false},
		{"prefix of the secret", secret, "/auth/login", secret[:16], false},
		{"healthz without header (Lambda Web Adapter)", secret, "/healthz", "", true},
		{"other path that starts with healthz", secret, "/healthzz", "", false},
	}

	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			echoServer := echo.New()
			request := httptest.NewRequest(http.MethodPost, testCase.path, nil)
			if testCase.header != "" {
				request.Header.Set(HeaderOriginSecret, testCase.header)
			}
			echoContext := echoServer.NewContext(request, httptest.NewRecorder())

			handlerCalled := false
			fakeHandler := func(*echo.Context) error {
				handlerCalled = true
				return nil
			}
			err := RequireOriginSecret(testCase.secret)(fakeHandler)(echoContext)

			if handlerCalled != testCase.wantPass {
				t.Fatalf("handler called = %v, want %v (err: %v)", handlerCalled, testCase.wantPass, err)
			}
		})
	}
}
