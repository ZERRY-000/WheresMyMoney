package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/labstack/echo/v5"
)

func TestSameOriginWrites(t *testing.T) {
	const allowedOrigin = "http://localhost:5173"
	const otherOrigin = "https://evil.example"

	testCases := []struct {
		name     string
		method   string
		origin   string
		wantPass bool
	}{
		{"GET from other origin (reads are left to CORS)", http.MethodGet, otherOrigin, true},
		{"POST without Origin (curl, Bruno)", http.MethodPost, "", true},
		{"POST from allowed origin", http.MethodPost, allowedOrigin, true},
		{"POST from other origin", http.MethodPost, otherOrigin, false},
		{"PUT from other origin", http.MethodPut, otherOrigin, false},
		{"DELETE from other origin", http.MethodDelete, otherOrigin, false},
		{"origin differing only by port", http.MethodPost, "http://localhost:5174", false},
	}

	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			echoServer := echo.New()
			request := httptest.NewRequest(testCase.method, "/", nil)
			if testCase.origin != "" {
				request.Header.Set(echo.HeaderOrigin, testCase.origin)
			}
			echoContext := echoServer.NewContext(request, httptest.NewRecorder())

			handlerCalled := false
			fakeHandler := func(*echo.Context) error {
				handlerCalled = true
				return nil
			}
			err := SameOriginWrites([]string{allowedOrigin})(fakeHandler)(echoContext)

			if handlerCalled != testCase.wantPass {
				t.Fatalf("handler called = %v, want %v (err: %v)", handlerCalled, testCase.wantPass, err)
			}
		})
	}
}
