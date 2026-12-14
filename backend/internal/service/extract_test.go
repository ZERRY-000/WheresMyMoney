package service

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"wheresmymoney/internal/model"
)

// fakeGemini answers generateContent with status and body, and keeps the last request.
func fakeGemini(t *testing.T, status int, body string) (*Gemini, *http.Request, *map[string]any) {
	t.Helper()
	var got http.Request
	sent := map[string]any{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = *r
		data, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(data, &sent)
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	t.Cleanup(srv.Close)
	g := NewGemini("test-key", "test-model")
	g.baseURL = srv.URL
	return g, &got, &sent
}

// answer wraps the model's JSON text the way generateContent does.
func answer(text string) string {
	b, _ := json.Marshal(map[string]any{
		"candidates": []any{map[string]any{
			"content":      map[string]any{"parts": []any{map[string]any{"text": text}}},
			"finishReason": "STOP",
		}},
	})
	return string(b)
}

var thaiNow = time.Date(2026, 12, 14, 9, 30, 0, 0, time.FixedZone("ICT", 7*60*60))

func TestGeminiExtract(t *testing.T) {
	g, req, sent := fakeGemini(t, http.StatusOK, answer(`{"transactions":[{"date":"2026-12-13 12:30","type":"expense","category":"Food","topic":"ข้าวมันไก่","detail":"","amount":"50"}]}`))
	rows, err := g.Extract(context.Background(), ExtractInput{
		Text:       "ข้าวมันไก่ 50 บาท เมื่อวาน",
		File:       []byte("\x89PNG fake"),
		MIMEType:   "image/png",
		Now:        thaiNow,
		Categories: []model.Category{{Name: "Food", Type: model.TypeExpense}, {Name: "Salary", Type: model.TypeIncome}},
	})
	if err != nil {
		t.Fatal(err)
	}
	want := ExtractedRow{Date: "2026-12-13 12:30", Type: "expense", Category: "Food", Topic: "ข้าวมันไก่", Amount: "50"}
	if len(rows) != 1 || rows[0] != want {
		t.Fatalf("rows = %+v, want [%+v]", rows, want)
	}

	if req.URL.Path != "/models/test-model:generateContent" {
		t.Errorf("path = %q", req.URL.Path)
	}
	if req.Header.Get("x-goog-api-key") != "test-key" || strings.Contains(req.URL.RawQuery, "test-key") {
		t.Error("the key must go in the x-goog-api-key header, never in the URL")
	}
	body, _ := json.Marshal(*sent)
	for _, s := range []string{
		`"responseMimeType":"application/json"`,
		`"mime_type":"image/png"`,
		"2026-12-14 09:30 (Monday)", // today, for "yesterday"
		"Food",                      // the user's categories
		"Salary",
		"เมื่อวาน", // the note
	} {
		if !strings.Contains(string(body), s) {
			t.Errorf("request body is missing %q", s)
		}
	}
}

func TestGeminiExtractErrors(t *testing.T) {
	testCases := []struct {
		name   string
		status int
		body   string
		want   error
	}{
		{"quota", http.StatusTooManyRequests, `{"error":{"code":429}}`, ErrExtractBusy},
		{"bad key", http.StatusBadRequest, `{"error":{"code":400,"status":"INVALID_ARGUMENT"}}`, ErrExtractFailed},
		{"server error", http.StatusInternalServerError, `oops`, ErrExtractFailed},
		{"blocked", http.StatusOK, `{"promptFeedback":{"blockReason":"SAFETY"}}`, ErrExtractFailed},
		{"not the schema", http.StatusOK, answer(`sorry, I can't`), ErrExtractFailed},
	}
	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			g, _, _ := fakeGemini(t, testCase.status, testCase.body)
			_, err := g.Extract(context.Background(), ExtractInput{Text: "x", Now: thaiNow})
			if !errors.Is(err, testCase.want) {
				t.Errorf("err = %v, want %v", err, testCase.want)
			}
		})
	}
}

func TestParseGeminiResponse(t *testing.T) {
	t.Run("skips thought parts and joins the rest", func(t *testing.T) {
		data := `{"candidates":[{"content":{"parts":[{"text":"thinking...","thought":true},{"text":"{\"transactions\":"},{"text":"[]}"}]}}]}`
		rows, err := parseGeminiResponse([]byte(data))
		if err != nil || len(rows) != 0 {
			t.Fatalf("rows = %v, err = %v", rows, err)
		}
	})
	t.Run("caps the rows", func(t *testing.T) {
		row := `{"date":"2026-12-01","type":"expense","category":"","topic":"x","detail":"","amount":"1"}`
		list := strings.TrimSuffix(strings.Repeat(row+",", MaxExtractRows+5), ",")
		rows, err := parseGeminiResponse([]byte(answer(`{"transactions":[` + list + `]}`)))
		if err != nil || len(rows) != MaxExtractRows {
			t.Fatalf("len = %d, err = %v; want %d", len(rows), err, MaxExtractRows)
		}
	})
}

func TestExtractPromptReceiptRule(t *testing.T) {
	total := extractPrompt(thaiNow, nil, false)
	items := extractPrompt(thaiNow, nil, true)
	if !strings.Contains(total, "one transaction for its total") || strings.Contains(total, "one transaction per item") {
		t.Error("default: a receipt is one row for its total")
	}
	if !strings.Contains(items, "one transaction per item") || strings.Contains(items, "one transaction for its total") {
		t.Error("each item: a receipt is one row per item")
	}
	if strings.Contains(total, "%!") || strings.Contains(items, "%!") {
		t.Error("the prompt has a bad format verb")
	}
}
