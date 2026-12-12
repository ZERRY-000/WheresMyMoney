package handler

import (
	"bytes"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/labstack/echo/v5"

	"wheresmymoney/internal/model"
)

func TestParseAmount(t *testing.T) {
	good := map[string]int64{
		"1":                   100,
		"0.01":                1,
		".5":                  50,
		"45.5":                4550,
		"1234.50":             123450,
		"1,234.50":            123450,
		"฿ 1,234":             123400,
		"1\u00a0234.50":       123450, // a no-break space between thousands
		"12.500":              1250,   // trailing zeros are not decimals
		"1234.5499999999999":  123455, // a spreadsheet's binary float
		"0.30000000000000004": 30,
		"999999999999.99":     99999999999999,
	}
	for in, want := range good {
		if got, err := parseAmount(in); err != nil || got != want {
			t.Errorf("parseAmount(%q) = %d, %v; want %d", in, got, err, want)
		}
	}
	for _, in := range []string{"", "0", "0.00", "-5", "12.345", "1.2.3", "abc", "1e3", "NaN", "1000000000000"} {
		if got, err := parseAmount(in); err == nil {
			t.Errorf("parseAmount(%q) = %d, want an error", in, got)
		}
	}
}

func TestParseImportDate(t *testing.T) {
	at := func(y int, m time.Month, d, hh, mm int) time.Time {
		return time.Date(y, m, d, hh, mm, 0, 0, exportZone)
	}
	good := map[string]time.Time{
		"2026-12-01 12:30":    at(2026, 12, 1, 12, 30), // what export writes
		"2026-12-01":          at(2026, 12, 1, 0, 0),
		"2026-1-5 7:05":       at(2026, 1, 5, 7, 5),
		"2026-12-01T12:30:45": at(2026, 12, 1, 12, 30),
		"31/12/2026":          at(2026, 12, 31, 0, 0),
		"1/2/2026 18:00":      at(2026, 2, 1, 18, 0), // day first, as in Thailand
		"29/02/2567":          at(2024, 2, 29, 0, 0), // Buddhist year of a leap year
		"46357":               at(2026, 12, 1, 0, 0), // spreadsheet date cell
		"46357.5":             at(2026, 12, 1, 12, 0),
	}
	for in, want := range good {
		if got, err := parseImportDate(in); err != nil || !got.Equal(want) || got.Location() != exportZone {
			t.Errorf("parseImportDate(%q) = %v, %v; want %v", in, got, err, want)
		}
	}
	for _, in := range []string{"", "yesterday", "31/02/2026", "2026-13-01", "2026-12-01 24:00", "12/2026", "NaN", "0", "-1", "1800-01-01"} {
		if got, err := parseImportDate(in); err == nil {
			t.Errorf("parseImportDate(%q) = %v, want an error", in, got)
		}
	}
}

func TestUnsafeCellUndoesSafeCell(t *testing.T) {
	for _, s := range []string{"=SUM(A1)", "+1", "-1", "@x", "\tx", "plain", "'quoted", ""} {
		if got := unsafeCell(safeCell(s)); got != s {
			t.Errorf("unsafeCell(safeCell(%q)) = %q", s, got)
		}
	}
}

var (
	foodID   = uuid.MustParse("0192f0c4-7a3e-7b8a-9c1d-0000000000f0")
	salaryID = uuid.MustParse("0192f0c4-7a3e-7b8a-9c1d-0000000000f1")
	testCats = []model.Category{
		{ID: foodID, Name: "อาหาร", Type: "expense"},
		{ID: salaryID, Name: "Salary", Type: "income"},
	}
)

// exportRows is what export would get from the DB: one row per case import must read back.
func exportRows() []model.TransactionExportRow {
	food, salary, gone, detail := "อาหาร", "Salary", "Deleted category", "ร้านป้า\nline 2, with \"quotes\""
	at := func(d, hh, mm int) time.Time { return time.Date(2026, 12, d, hh, mm, 0, 0, exportZone) }
	return []model.TransactionExportRow{
		{Transaction: model.Transaction{Type: "expense", Topic: "ข้าวมันไก่", Detail: &detail, Amount: 6000, OccurredAt: at(1, 12, 30)}, NotebookName: "Daily", CategoryName: &food},
		{Transaction: model.Transaction{Type: "income", Topic: "=SUM(A1)", Amount: 3000001, OccurredAt: at(2, 0, 0)}, NotebookName: "Other", CategoryName: &salary},
		{Transaction: model.Transaction{Type: "expense", Topic: "BTS", Amount: 1, OccurredAt: at(3, 23, 59)}, NotebookName: "Daily", CategoryName: &gone},
		{Transaction: model.Transaction{Type: "expense", Topic: "No category", Amount: 99999, OccurredAt: at(4, 8, 0)}, NotebookName: "Daily"},
	}
}

func TestImportReadsBackWhatExportWrites(t *testing.T) {
	rows := exportRows()
	detail := "ร้านป้า\nline 2, with \"quotes\""
	want := []importItem{
		{Row: 2, CategoryName: "อาหาร", CategoryID: &foodID, Type: "expense", Topic: "ข้าวมันไก่", Detail: &detail, Amount: 6000, OccurredAt: rows[0].OccurredAt, Warnings: []string{}},
		{Row: 3, CategoryName: "Salary", CategoryID: &salaryID, Type: "income", Topic: "=SUM(A1)", Amount: 3000001, OccurredAt: rows[1].OccurredAt, Warnings: []string{}},
		{Row: 4, CategoryName: "Deleted category", Type: "expense", Topic: "BTS", Amount: 1, OccurredAt: rows[2].OccurredAt, Warnings: []string{`category "Deleted category" not found, left empty`}},
		{Row: 5, Type: "expense", Topic: "No category", Amount: 99999, OccurredAt: rows[3].OccurredAt, Warnings: []string{}},
	}

	for _, format := range []string{"csv", "xlsx"} {
		t.Run(format, func(t *testing.T) {
			var buf bytes.Buffer
			var records [][]string
			var err error
			if format == "csv" {
				err = writeCSV(&buf, rows)
				if err == nil {
					records, err = readCSV(buf.Bytes())
				}
			} else {
				err = writeXLSX(&buf, rows)
				if err == nil {
					records, err = readXLSX(buf.Bytes())
				}
			}
			if err != nil {
				t.Fatal(err)
			}
			got, err := parseImport(records, testCats)
			if err != nil {
				t.Fatal(err)
			}
			if len(got.Errors) != 0 {
				t.Errorf("errors = %+v, want none", got.Errors)
			}
			if len(got.Items) != len(want) {
				t.Fatalf("got %d items, want %d: %+v", len(got.Items), len(want), got.Items)
			}
			for i := range want {
				if g, w := fmt.Sprintf("%+v", deref(got.Items[i])), fmt.Sprintf("%+v", deref(want[i])); g != w {
					t.Errorf("item %d\n got %s\nwant %s", i, g, w)
				}
			}
		})
	}
}

// deref makes an item printable for comparison: its pointers become values.
func deref(it importItem) any {
	var cat, detail string
	if it.CategoryID != nil {
		cat = it.CategoryID.String()
	}
	if it.Detail != nil {
		detail = *it.Detail
	}
	return struct {
		Row                        int
		Name, Cat, Type, Topic, De string
		Amount                     int64
		At                         string
		Warnings                   []string
	}{it.Row, it.CategoryName, cat, it.Type, it.Topic, detail, it.Amount, it.OccurredAt.Format(time.RFC3339), it.Warnings}
}

func TestParseImportRows(t *testing.T) {
	// header in another order and case, an unknown column, blank rows around, short rows
	records := [][]string{
		{"", ""},
		{"AMOUNT", "topic", "Note", "TYPE", "date", "Category"},
		{"60", "Lunch", "x", "Expense", "2026-12-01", "อาหาร"},
		{},
		{"1,000", "Pay", "", "รายรับ", "01/12/2026", "salary"}, // category matched ignoring case
		{"abc", "Bad amount", "", "expense", "2026-12-01"},
		{"10", "Bad type", "", "gift", "2026-12-01"},
		{"10", "  ", "", "expense", "2026-12-01"},
		{"10", "Bad date", "", "expense", "tomorrow"},
		{"10", "Wrong-type category", "", "income", "2026-12-01", "อาหาร"},
	}
	got, err := parseImport(records, testCats)
	if err != nil {
		t.Fatal(err)
	}
	var rows []int
	for _, it := range got.Items {
		rows = append(rows, it.Row)
	}
	if !slices.Equal(rows, []int{3, 5, 10}) {
		t.Errorf("item rows = %v, want [3 5 10]", rows)
	}
	if c := got.Items[0].CategoryID; c == nil || *c != foodID {
		t.Errorf("row 3 category = %v, want %v", c, foodID)
	}
	if it := got.Items[1]; it.Type != "income" || it.Amount != 100000 || it.CategoryID == nil || *it.CategoryID != salaryID {
		t.Errorf("row 5 = %+v", it)
	}
	if it := got.Items[2]; it.CategoryName != "อาหาร" || it.CategoryID != nil ||
		!slices.Equal(it.Warnings, []string{`category "อาหาร" is an expense category, left empty`}) {
		t.Errorf("row 10 = %+v, want no category and the other-type warning", it)
	}
	if it := got.Items[1]; it.CategoryName != "salary" { // as written in the file, not as saved
		t.Errorf("row 5 category_name = %q, want %q", it.CategoryName, "salary")
	}
	wantErrors := []importRowError{
		{Row: 6, Message: errBadAmount.Error()},
		{Row: 7, Message: "type must be income or expense"},
		{Row: 8, Message: "topic is required"},
		{Row: 9, Message: errBadDate.Error()},
	}
	if !slices.Equal(got.Errors, wantErrors) {
		t.Errorf("errors = %+v\nwant %+v", got.Errors, wantErrors)
	}
}

func TestParseImportRejectsTheFile(t *testing.T) {
	header := []string{"Date", "Type", "Topic", "Amount"}
	row := []string{"2026-12-01", "expense", "x", "1"}
	tooMany := [][]string{header}
	for range maxImportRows + 1 {
		tooMany = append(tooMany, row)
	}
	testCases := []struct {
		name    string
		records [][]string
		want    string
	}{
		{"empty", nil, "file has no rows"},
		{"only blank rows", [][]string{{""}, {" ", ""}}, "file has no rows"},
		{"header only", [][]string{header}, "file has no rows"},
		{"missing column", [][]string{{"Date", "Type", "Topic"}, {"2026-12-01", "expense", "x"}}, "missing column: Amount"},
		{"too many rows", tooMany, "file has more than 500 rows"},
	}
	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			_, err := parseImport(testCase.records, nil)
			if err == nil || err.Error() != testCase.want {
				t.Errorf("err = %v, want %q", err, testCase.want)
			}
		})
	}
	if _, err := parseImport(tooMany[:maxImportRows+1], nil); err != nil {
		t.Errorf("exactly %d rows: %v", maxImportRows, err)
	}
}

func TestReadCSVRejectsNonUTF8(t *testing.T) {
	// "อาหาร" in Windows-874 (TIS-620), as Excel's plain CSV saves it
	_, err := readCSV([]byte("Date,Topic\n2026-12-01,\xcd\xd2\xcb\xd2\xc3\n"))
	if err == nil || !strings.Contains(err.Error(), "UTF-8") {
		t.Errorf("err = %v, want the UTF-8 message", err)
	}
}

// postImport sends a multipart body to Import. The handler has no service: every case
// here must be answered before the service would be called.
func postImport(t *testing.T, path, filename, content string) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	if filename != "" {
		part, err := w.CreateFormFile("file", filename)
		if err != nil {
			t.Fatal(err)
		}
		part.Write([]byte(content))
	}
	w.Close()
	e := echo.New()
	e.POST("/notebooks/:id/transactions/import", NewTransactionHandler(nil).Import)
	request := httptest.NewRequest(http.MethodPost, path, &body)
	request.Header.Set(echo.HeaderContentType, w.FormDataContentType())
	recorder := httptest.NewRecorder()
	e.ServeHTTP(recorder, request)
	return recorder
}

func TestImportRejectsTheRequest(t *testing.T) {
	const nb = "/notebooks/0192f0c4-7a3e-7b8a-9c1d-2e3f4a5b6c7d/transactions/import"
	testCases := []struct {
		name, path, filename, content string
		wantStatus                    int
		wantMessage                   string
	}{
		{"notebook id is not a UUID", "/notebooks/123/transactions/import", "a.csv", "x", 400, "invalid notebook id"},
		{"no file", nb, "", "", 400, "file is required"},
		{"not csv or xlsx", nb, "a.txt", "x", 400, "file must be .csv or .xlsx"},
		{"broken xlsx", nb, "a.XLSX", "not a zip", 400, "cannot read file"},
		{"broken csv", nb, "a.csv", "a,\"b\nc", 400, "cannot read file"},
		{"over 1 MB", nb, "a.csv", strings.Repeat("a", maxImportBytes+1), 413, "file must be at most 1 MB"},
	}
	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			recorder := postImport(t, testCase.path, testCase.filename, testCase.content)
			if recorder.Code != testCase.wantStatus || !strings.Contains(recorder.Body.String(), `"`+testCase.wantMessage+`"`) {
				t.Errorf("got %d %s, want %d %q", recorder.Code, recorder.Body, testCase.wantStatus, testCase.wantMessage)
			}
		})
	}
}
