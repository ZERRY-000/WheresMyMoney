package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/labstack/echo/v5"
)

// makeToken signs an HS256 token for user 42 that expires at expiresAt.
func makeToken(t *testing.T, secret string, expiresAt time.Time) string {
	t.Helper()
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{
		Subject:   "42",
		ExpiresAt: jwt.NewNumericDate(expiresAt),
	})
	signedToken, err := token.SignedString([]byte(secret))
	if err != nil {
		t.Fatal(err)
	}
	return signedToken
}

func TestJWT(t *testing.T) {
	const secret = "test-secret"

	testCases := []struct {
		name     string
		header   string
		wantPass bool
	}{
		{"valid token", "Bearer " + makeToken(t, secret, time.Now().Add(time.Hour)), true},
		{"no header", "", false},
		{"missing Bearer prefix", makeToken(t, secret, time.Now().Add(time.Hour)), false},
		{"expired", "Bearer " + makeToken(t, secret, time.Now().Add(-time.Hour)), false},
		{"wrong secret", "Bearer " + makeToken(t, "other", time.Now().Add(time.Hour)), false},
	}

	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			echoServer := echo.New()
			request := httptest.NewRequest(http.MethodGet, "/", nil)
			request.Header.Set("Authorization", testCase.header)
			echoContext := echoServer.NewContext(request, httptest.NewRecorder())

			handlerCalled := false
			gotUserID := 0
			authMiddleware := JWT(secret)

			// stands in for a real handler like h.GetMe; records that it ran
			fakeHandler := func(echoContext *echo.Context) error {
				handlerCalled = true
				gotUserID = UserID(echoContext)
				return nil
			}

			protectedHandler := authMiddleware(fakeHandler)
			err := protectedHandler(echoContext)

			if handlerCalled != testCase.wantPass {
				t.Fatalf("handler called = %v, want %v (err: %v)", handlerCalled, testCase.wantPass, err)
			}
			if testCase.wantPass && gotUserID != 42 {
				t.Errorf("UserID = %d, want 42", gotUserID)
			}
		})
	}
}
