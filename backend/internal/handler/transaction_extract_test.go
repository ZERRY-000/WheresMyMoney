package handler

import (
	"bytes"
	"context"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/labstack/echo/v5"

	"wheresmymoney/internal/model"
	"wheresmymoney/internal/service"
)

type noExtractor struct{}

func (noExtractor) Extract(context.Context, service.ExtractInput) ([]service.ExtractedRow, error) {
	panic("must not be called: the request is rejected first")
}

// postExtract sends a multipart body to Extract. The handler has no service: every case here
// must be answered before the service would be called.
func postExtract(t *testing.T, ex service.Extractor, path, text string, file []byte) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	if text != "" {
		w.WriteField("text", text)
	}
	if file != nil {
		part, err := w.CreateFormFile("file", "slip.jpg")
		if err != nil {
			t.Fatal(err)
		}
		part.Write(file)
	}
	w.Close()
	e := echo.New()
	h := NewTransactionHandler(nil)
	if ex != nil {
		h.WithExtractor(ex)
	}
	e.POST("/notebooks/:id/transactions/extract", h.Extract)
	request := httptest.NewRequest(http.MethodPost, path, &body)
	request.Header.Set(echo.HeaderContentType, w.FormDataContentType())
	recorder := httptest.NewRecorder()
	e.ServeHTTP(recorder, request)
	return recorder
}

func TestExtractRejectsTheRequest(t *testing.T) {
	const nb = "/notebooks/0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7d/transactions/extract"
	png := []byte("\x89PNG\r\n\x1a\n rest of a picture")
	testCases := []struct {
		name, path, text string
		file             []byte
		extractor        service.Extractor
		wantStatus       int
		wantMessage      string
	}{
		{"notebook id is not a UUID", "/notebooks/123/transactions/extract", "x", nil, noExtractor{}, 400, "invalid notebook id"},
		{"nothing sent", nb, "", nil, noExtractor{}, 400, "text or file is required"},
		{"only spaces", nb, "   ", nil, noExtractor{}, 400, "text or file is required"},
		{"text too long", nb, strings.Repeat("ก", maxExtractTextLen+1), nil, noExtractor{}, 400, "text must be at most 5000 characters"},
		{"not a picture or PDF", nb, "", []byte("plain text, named .jpg"), noExtractor{}, 400, "file must be a JPEG, PNG or WebP picture, or a PDF"},
		{"over 4 MB", nb, "", append(png, make([]byte, maxExtractBytes)...), noExtractor{}, 413, "file must be at most 4 MB"},
		{"no API key", nb, "lunch 50", nil, nil, 503, "reading with AI is not set up on this server"},
		{"no API key, picture", nb, "", png, nil, 503, "reading with AI is not set up on this server"},
	}
	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			recorder := postExtract(t, testCase.extractor, testCase.path, testCase.text, testCase.file)
			if recorder.Code != testCase.wantStatus || !strings.Contains(recorder.Body.String(), `"`+testCase.wantMessage+`"`) {
				t.Errorf("got %d %s, want %d %q", recorder.Code, recorder.Body, testCase.wantStatus, testCase.wantMessage)
			}
		})
	}
}

func TestExtractedRows(t *testing.T) {
	food := model.Category{ID: uuid.MustParse("0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c70"), Name: "Food", Type: model.TypeExpense}
	salary := model.Category{ID: uuid.MustParse("0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c71"), Name: "Salary", Type: model.TypeIncome}
	now := time.Date(2026, 12, 14, 9, 30, 0, 0, exportZone)

	res := extractedRows([]service.ExtractedRow{
		{Date: "2026-12-13 12:30", Type: "expense", Category: "food", Topic: "ข้าวมันไก่", Amount: "1,234.50"},
		{Date: "", Type: "income", Category: "", Topic: "Refund", Detail: "ref 123", Amount: "20"},
		{Date: "2026-12-13", Type: "expense", Category: "Salary", Topic: "Taxi", Amount: "80"},
		{Date: "2026-12-13", Type: "expense", Category: "", Topic: "Bad", Amount: "-5"},
		{Date: "yesterday", Type: "expense", Category: "", Topic: "Bad date", Amount: "5"},
	}, []model.Category{food, salary}, now)

	if len(res.Items) != 3 || len(res.Errors) != 2 {
		t.Fatalf("items = %+v, errors = %+v", res.Items, res.Errors)
	}
	lunch, refund, taxi := res.Items[0], res.Items[1], res.Items[2]
	if lunch.Row != 1 || lunch.Amount != 123450 || lunch.CategoryID == nil || *lunch.CategoryID != food.ID ||
		!lunch.OccurredAt.Equal(time.Date(2026, 12, 13, 12, 30, 0, 0, exportZone)) {
		t.Errorf("lunch = %+v", lunch)
	}
	if refund.Row != 2 || !refund.OccurredAt.Equal(time.Date(2026, 12, 14, 9, 30, 0, 0, exportZone)) || refund.Detail == nil || *refund.Detail != "ref 123" {
		t.Errorf("a row without a date is dated now: %+v", refund)
	}
	if !taxi.OccurredAt.Equal(time.Date(2026, 12, 13, 9, 30, 0, 0, exportZone)) {
		t.Errorf("a date without a time gets now's time of day: %+v", taxi)
	}
	if taxi.CategoryID != nil || len(taxi.Warnings) != 1 || !strings.Contains(taxi.Warnings[0], "income category") {
		t.Errorf("a category of the other type is left empty with a warning: %+v", taxi)
	}
	if res.Errors[0].Row != 4 || res.Errors[1].Row != 5 {
		t.Errorf("errors = %+v, want rows 4 and 5", res.Errors)
	}
}
