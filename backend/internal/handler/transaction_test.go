package handler

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/labstack/echo/v5"
)

func TestBindTransactionFilterCategoryIDs(t *testing.T) {
	const a, b = "0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c01", "0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c02"
	testCases := []struct {
		name, query string
		want        []uuid.UUID
	}{
		{"none", "", nil},
		{"one", "?category_id=" + a, []uuid.UUID{uuid.MustParse(a)}},
		{"two", "?category_id=" + a + "&category_id=" + b, []uuid.UUID{uuid.MustParse(a), uuid.MustParse(b)}},
		{"same twice counts once", "?category_id=" + a + "&category_id=" + a, []uuid.UUID{uuid.MustParse(a)}},
	}
	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			c := echo.New().NewContext(httptest.NewRequest(http.MethodGet, "/transactions"+testCase.query, nil), httptest.NewRecorder())
			f, err := bindTransactionFilter(c)
			if err != nil {
				t.Fatal(err)
			}
			if !slices.Equal(f.CategoryIDs, testCase.want) {
				t.Errorf("CategoryIDs = %v, want %v", f.CategoryIDs, testCase.want)
			}
		})
	}
}

func TestBindTransactionFilterRejectsBadCategoryID(t *testing.T) {
	c := echo.New().NewContext(httptest.NewRequest(http.MethodGet, "/transactions?category_id=0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c01&category_id=abc", nil), httptest.NewRecorder())
	_, err := bindTransactionFilter(c)
	var he *echo.HTTPError
	if !errors.As(err, &he) || he.Code != http.StatusBadRequest || he.Message != "invalid category id" {
		t.Errorf("err = %v, want 400 invalid category id", err)
	}
}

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
		{"items missing", batchNotebook, `{}`, "items must have 1 to 500 transactions"},
		{"items empty", batchNotebook, `{"items": []}`, "items must have 1 to 500 transactions"},
		{"501 items", batchNotebook, tooMany, "items must have 1 to 500 transactions"},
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

// postChanges sends body to ApplyChanges. The handler has no service: every case here must
// be answered before the service would be called.
func postChanges(t *testing.T, body string) *httptest.ResponseRecorder {
	t.Helper()
	e := echo.New()
	e.POST("/transactions/changes", NewTransactionHandler(nil).ApplyChanges)
	request := httptest.NewRequest(http.MethodPost, "/transactions/changes", strings.NewReader(body))
	request.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	recorder := httptest.NewRecorder()
	e.ServeHTTP(recorder, request)
	return recorder
}

const (
	changeNotebook = `"notebook_id": "0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7d"`
	changeTxA      = "0192f0c4-7a3e-7b8a-9c1d-00000000000a"
	changeTxB      = "0192f0c4-7a3e-7b8a-9c1d-00000000000b"
)

func TestApplyChangesRejectsTheWholeRequest(t *testing.T) {
	tooMany := `{"delete": [` + strings.TrimSuffix(strings.Repeat(`"`+changeTxA+`",`, maxBatchItems+1), ",") + `]}`
	testCases := []struct{ name, body, wantMessage string }{
		{"body is not JSON", `{"create": [`, "invalid request body"},
		{"no lists", `{}`, "changes must have 1 to 500 items"},
		{"empty lists", `{"create": [], "update": [], "delete": []}`, "changes must have 1 to 500 items"},
		{"501 items", tooMany, "changes must have 1 to 500 items"},
	}
	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			recorder := postChanges(t, testCase.body)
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

func TestApplyChangesListsEveryInvalidItem(t *testing.T) {
	body := `{
		"create": [
			{` + changeNotebook + `, "type": "expense", "topic": "ok", "amount": 100},
			{"type": "expense", "topic": "no notebook", "amount": 100},
			{` + changeNotebook + `, "type": "expense", "topic": "   ", "amount": 100},
			{` + changeNotebook + `, "source": "import", "type": "expense", "topic": "from a file", "amount": 100},
			{` + changeNotebook + `, "source": "ai", "type": "expense", "topic": "ok", "amount": 100}
		],
		"update": [
			{"id": "` + changeTxA + `", "type": "expense", "topic": "ok", "amount": 100},
			{"type": "expense", "topic": "no id", "amount": 100},
			{"id": "` + changeTxB + `", "type": "expense", "topic": "x", "amount": 0}
		],
		"delete": ["` + changeTxA + `"]
	}`
	recorder := postChanges(t, body)
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400 (body %s)", recorder.Code, recorder.Body)
	}
	var got changesErrorResponse
	if err := json.Unmarshal(recorder.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	want := []changeError{
		{Op: "create", Index: 1, Message: "notebook_id is required"},
		{Op: "create", Index: 2, Message: "topic is required"},
		{Op: "create", Index: 4, Message: "source must be manual or import"},
		{Op: "update", Index: 1, Message: "id is required"},
		{Op: "update", Index: 2, Message: "amount must be a positive number of satang"},
		{Op: "delete", Index: 0, Message: "transaction appears more than once"}, // already in update
	}
	if got.Message != "some changes are invalid" || !slices.Equal(got.Errors, want) {
		t.Errorf("got %+v\nwant message %q and errors %+v", got, "some changes are invalid", want)
	}
}

func TestByPeriodRejectsBadUnit(t *testing.T) {
	for _, query := range []string{"", "?unit=week", "?unit=DAY"} {
		t.Run(query, func(t *testing.T) {
			e := echo.New()
			e.GET("/transactions/summary/periods", NewTransactionHandler(nil).ByPeriod)
			recorder := httptest.NewRecorder()
			e.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/transactions/summary/periods"+query, nil))
			if recorder.Code != http.StatusBadRequest {
				t.Fatalf("status = %d, want 400", recorder.Code)
			}
			if !strings.Contains(recorder.Body.String(), "unit must be day or month") {
				t.Fatalf("body = %s", recorder.Body.String())
			}
		})
	}
}
