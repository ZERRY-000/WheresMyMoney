package handler

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/labstack/echo/v5"
)

const batchNotebook = "/notebooks/0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7d/transactions/batch"

// postBatch sends body to CreateBatch through a router, so :id is filled in. The handler
// has no service: every case here must be answered before the service would be called.
func postBatch(t *testing.T, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	e := echo.New()
	e.POST("/notebooks/:id/transactions/batch", NewTransactionHandler(nil).CreateBatch)
	request := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	request.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	recorder := httptest.NewRecorder()
	e.ServeHTTP(recorder, request)
	return recorder
}

const validItem = `{"type": "expense", "topic": "Lunch", "amount": 8500}`

func TestCreateBatchRejectsTheWholeRequest(t *testing.T) {
	tooMany := `{"items": [` + strings.TrimSuffix(strings.Repeat(validItem+",", maxBatchItems+1), ",") + `]}`
	testCases := []struct {
		name, path, body, wantMessage string
	}{
		{"notebook id is not a UUID", "/notebooks/123/transactions/batch", `{"items": [` + validItem + `]}`, "invalid notebook id"},
		{"body is not JSON", batchNotebook, `{"items": [`, "invalid request body"},
		{"items missing", batchNotebook, `{}`, "items must have 1 to 100 transactions"},
		{"items empty", batchNotebook, `{"items": []}`, "items must have 1 to 100 transactions"},
		{"101 items", batchNotebook, tooMany, "items must have 1 to 100 transactions"},
	}
	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			recorder := postBatch(t, testCase.path, testCase.body)
			if recorder.Code != http.StatusBadRequest {
				t.Fatalf("status = %d, want 400 (body %s)", recorder.Code, recorder.Body)
			}
			var got struct{ Message string }
			if err := json.Unmarshal(recorder.Body.Bytes(), &got); err != nil {
				t.Fatal(err)
			}
			if got.Message != testCase.wantMessage {
				t.Errorf("message = %q, want %q", got.Message, testCase.wantMessage)
			}
		})
	}
}

func TestCreateBatchListsEveryInvalidItem(t *testing.T) {
	body := `{"items": [
		` + validItem + `,
		{"type": "expense", "topic": "   ", "amount": 100},
		{"type": "expense", "topic": "Bus", "amount": 0},
		` + validItem + `,
		{"type": "gift", "topic": "x", "amount": 1}
	]}`
	recorder := postBatch(t, batchNotebook, body)
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400 (body %s)", recorder.Code, recorder.Body)
	}
	var got batchErrorResponse
	if err := json.Unmarshal(recorder.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	want := []itemError{
		{Index: 1, Message: "topic is required"},
		{Index: 2, Message: "amount must be a positive number of satang"},
		{Index: 4, Message: "type must be income or expense"},
	}
	if got.Message != "some items are invalid" || !slices.Equal(got.Errors, want) {
		t.Errorf("got %+v\nwant message %q and errors %+v", got, "some items are invalid", want)
	}
}
