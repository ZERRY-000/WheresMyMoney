package handler

import (
	"bytes"
	"encoding/csv"
	"slices"
	"testing"
	"time"

	"wheresmymoney/internal/model"
)

func TestFormatBaht(t *testing.T) {
	cases := map[int64]string{0: "0.00", 1: "0.01", 100: "1.00", 123450: "1234.50", -5: "-0.05"}
	for satang, want := range cases {
		if got := formatBaht(satang); got != want {
			t.Errorf("formatBaht(%d) = %q, want %q", satang, got, want)
		}
	}
}

func TestExportRecord(t *testing.T) {
	cat := "อาหาร"
	r := model.TransactionExportRow{
		Transaction: model.Transaction{
			Type:       "expense",
			Topic:      "=SUM(A1)",
			Amount:     4550,
			OccurredAt: time.Date(2026, 1, 31, 20, 30, 0, 0, time.UTC), // 03:30 next day in Thailand
		},
		NotebookName: "Daily",
		CategoryName: &cat,
	}
	want := []string{"2026-02-01 03:30", "Daily", "expense", "อาหาร", "'=SUM(A1)", "", "45.50"}
	if got := exportRecord(r); !slices.Equal(got, want) {
		t.Errorf("exportRecord = %q, want %q", got, want)
	}

	r.CategoryName = nil
	if got := exportRecord(r)[3]; got != "" {
		t.Errorf("no category: got %q, want empty", got)
	}
}

func TestWriteCSV(t *testing.T) {
	rows := []model.TransactionExportRow{{
		Transaction:  model.Transaction{Type: "income", Topic: "เงินเดือน", Amount: 3000000},
		NotebookName: "Daily",
	}}
	var buf bytes.Buffer
	if err := writeCSV(&buf, rows); err != nil {
		t.Fatal(err)
	}
	bom := []byte{0xEF, 0xBB, 0xBF}
	if !bytes.HasPrefix(buf.Bytes(), bom) {
		t.Fatal("csv does not start with a UTF-8 BOM")
	}
	recs, err := csv.NewReader(bytes.NewReader(buf.Bytes()[len(bom):])).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	if len(recs) != 2 || !slices.Equal(recs[0], exportHeader) {
		t.Fatalf("records = %q", recs)
	}
	if recs[1][4] != "เงินเดือน" || recs[1][6] != "30000.00" {
		t.Errorf("row = %q", recs[1])
	}
}

func TestWriteXLSX(t *testing.T) {
	var buf bytes.Buffer
	if err := writeXLSX(&buf, []model.TransactionExportRow{{Transaction: model.Transaction{Amount: 1}}}); err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(buf.Bytes(), []byte("PK")) { // xlsx is a zip file
		t.Error("xlsx output is not a zip file")
	}
}
