package handler

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/labstack/echo/v5"
)

func TestBindCategoryColor(t *testing.T) {
	testCases := []struct {
		name      string
		body      string
		wantColor string // when the body is valid
		wantError string // message of the 400, empty when the body is valid
	}{
		{"preset color", `{"name": "Food", "color": "orange"}`, "orange", ""},
		{"last preset", `{"name": "Food", "color": "stone"}`, "stone", ""},
		{"no color", `{"name": "Food"}`, "", errInvalidColor.Message},
		{"hex instead of a name", `{"name": "Food", "color": "#ff0000"}`, "", errInvalidColor.Message},
		{"name not in the palette", `{"name": "Food", "color": "gold"}`, "", errInvalidColor.Message},
		{"names are case-sensitive", `{"name": "Food", "color": "Red"}`, "", errInvalidColor.Message},
		{"name is checked first", `{"name": " ", "color": "gold"}`, "", "name is required"},
	}
	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodPost, "/categories", strings.NewReader(testCase.body))
			request.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
			echoContext := echo.New().NewContext(request, httptest.NewRecorder())

			req, err := bindCategory(echoContext)
			if testCase.wantError == "" {
				if err != nil {
					t.Fatalf("err = %v, want nil", err)
				}
				if req.Color != testCase.wantColor {
					t.Errorf("color = %q, want %q", req.Color, testCase.wantColor)
				}
				return
			}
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
