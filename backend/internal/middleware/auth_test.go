package middleware

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/labstack/echo/v5"
)

// testUserID is the subject of every token makeToken signs.
var testUserID = uuid.MustParse("0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7d")

// makeToken signs an HS256 token for testUserID that expires at expiresAt.
func makeToken(t *testing.T, secret string, expiresAt time.Time) string {
	t.Helper()
	return signToken(t, secret, jwt.RegisteredClaims{
		Subject:   testUserID.String(),
		ExpiresAt: jwt.NewNumericDate(expiresAt),
	})
}

// makeTokenWithSubject signs a valid, unexpired token with the given subject.
func makeTokenWithSubject(t *testing.T, secret, subject string) string {
	t.Helper()
	return signToken(t, secret, jwt.RegisteredClaims{
		Subject:   subject,
		ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
	})
}

// fakeUsers stands in for UserService: active and err are what IsActive returns.
type fakeUsers struct {
	active bool
	err    error
}

func (f fakeUsers) IsActive(context.Context, uuid.UUID) (bool, error) {
	return f.active, f.err
}

func signToken(t *testing.T, secret string, claims jwt.RegisteredClaims) string {
	t.Helper()
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signedToken, err := token.SignedString([]byte(secret))
	if err != nil {
		t.Fatal(err)
	}
	return signedToken
}

func TestJWT(t *testing.T) {
	const secret = "test-secret"

	validToken := makeToken(t, secret, time.Now().Add(time.Hour))

	activeUser := fakeUsers{active: true}

	testCases := []struct {
		name     string
		header   string
		cookie   string    // value of the token cookie; empty = no cookie
		users    fakeUsers // zero value = deleted user; only reached by a valid token
		wantPass bool
	}{
		{"valid token", "Bearer " + validToken, "", activeUser, true},
		{"no header", "", "", activeUser, false},
		{"missing Bearer prefix", validToken, "", activeUser, false},
		{"expired", "Bearer " + makeToken(t, secret, time.Now().Add(-time.Hour)), "", activeUser, false},
		{"non-UUID subject", "Bearer " + makeTokenWithSubject(t, secret, "42"), "", activeUser, false},
		{"wrong secret", "Bearer " + makeToken(t, "other", time.Now().Add(time.Hour)), "", activeUser, false},
		{"valid cookie, no header", "", validToken, activeUser, true},
		{"expired cookie", "", makeToken(t, secret, time.Now().Add(-time.Hour)), activeUser, false},
		{"garbage cookie", "", "not-a-jwt", activeUser, false},
		// the header wins, so a bad header isn't rescued by a good cookie
		{"bad header with valid cookie", "Token " + validToken, validToken, activeUser, false},
		// the token is still signed and unexpired, but its user was deleted
		{"deleted user", "Bearer " + validToken, "", fakeUsers{}, false},
		{"db error", "Bearer " + validToken, "", fakeUsers{err: errors.New("db down")}, false},
	}

	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			echoServer := echo.New()
			request := httptest.NewRequest(http.MethodGet, "/", nil)
			request.Header.Set("Authorization", testCase.header)
			if testCase.cookie != "" {
				request.AddCookie(&http.Cookie{Name: TokenCookie, Value: testCase.cookie})
			}
			echoContext := echoServer.NewContext(request, httptest.NewRecorder())

			handlerCalled := false
			var gotUserID uuid.UUID
			authMiddleware := JWT(secret, testCase.users)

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
			if testCase.wantPass && gotUserID != testUserID {
				t.Errorf("UserID = %s, want %s", gotUserID, testUserID)
			}
		})
	}
}
