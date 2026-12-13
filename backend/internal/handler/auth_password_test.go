package handler

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/labstack/echo/v5"
)

// Every case here is rejected before the service is called, so the handler needs no DB.
// current_password isn't checked here: a user without a password sets one without it, and
// the service decides (403 when the user has one and it doesn't match).
func TestChangePasswordValidation(t *testing.T) {
	const wantLength = "password must be 8-72 characters"
	testCases := []struct {
		name      string
		body      string
		wantError string // message of the 400
	}{
		{"not JSON", `{`, "invalid request body"},
		{"wrong type", `{"current_password": 12345678, "new_password": "abcdefgh"}`, "invalid request body"},
		{"empty body", `{}`, wantLength},
		{"no new password", `{"current_password": "abcdefgh"}`, wantLength},
		{"new too short", `{"current_password": "abcdefgh", "new_password": "1234567"}`, wantLength},
		{"new too long", `{"current_password": "abcdefgh", "new_password": "` + strings.Repeat("a", 73) + `"}`, wantLength},
		// the limit is bcrypt's 72 bytes: 25 Thai letters are 25 characters but 75 bytes
		{"new too long in bytes", `{"current_password": "abcdefgh", "new_password": "` + strings.Repeat("ก", 25) + `"}`, wantLength},
	}
	h := NewAuthHandler(nil, true) // validation runs before the service
	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodPut, "/users/me/password", strings.NewReader(testCase.body))
			request.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
			echoContext := echo.New().NewContext(request, httptest.NewRecorder())

			err := h.ChangePassword(echoContext)
			var httpErr *echo.HTTPError
			if !errors.As(err, &httpErr) || httpErr.Code != http.StatusBadRequest {
				t.Fatalf("err = %v, want a 400", err)
			}
			if httpErr.Message != testCase.wantError {
				t.Errorf("message = %q, want %q", httpErr.Message, testCase.wantError)
			}
		})
	}
}
