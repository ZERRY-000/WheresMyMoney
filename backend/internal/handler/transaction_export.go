package handler

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/labstack/echo/v5"
	"github.com/xuri/excelize/v2"

	"wheresmymoney/internal/middleware"
	"wheresmymoney/internal/model"
)

const (
	csvContentType  = "text/csv; charset=utf-8"
	xlsxContentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
	exportSheet     = "Transactions"
	exportDateFmt   = "2006-01-02 15:04"
)

// Thailand has no daylight saving time, so a fixed zone needs no tzdata (missing on Windows).
var exportZone = time.FixedZone("ICT", 7*60*60)

var exportHeader = []string{"Date", "Notebook", "Type", "Category", "Topic", "Detail", "Amount"}

// Export is GET /transactions/export: every transaction matching the same filters as
// Summary, as a CSV (default) or XLSX download chosen by ?format=.
func (h *TransactionHandler) Export(c *echo.Context) error {
	format := c.QueryParam("format")
	if format == "" {
		format = "csv"
	}
	if format != "csv" && format != "xlsx" {
		return echo.NewHTTPError(http.StatusBadRequest, "format must be csv or xlsx")
	}
	f, err := bindTransactionFilter(c)
	if err != nil {
		return err
	}
	rows, err := h.svc.Export(c.Request().Context(), middleware.UserID(c), f)
	if err != nil {
		return transactionErr(err)
	}

	// build the whole file first, so an encoding error can still become a 500 response
	var buf bytes.Buffer
	contentType := csvContentType
	if format == "xlsx" {
		contentType = xlsxContentType
		err = writeXLSX(&buf, rows)
	} else {
		err = writeCSV(&buf, rows)
	}
	if err != nil {
		return err
	}
	filename := fmt.Sprintf("transactions-%s.%s", time.Now().In(exportZone).Format("20060102"), format)
	c.Response().Header().Set(echo.HeaderContentDisposition, `attachment; filename="`+filename+`"`)
	return c.Blob(http.StatusOK, contentType, buf.Bytes())
}

// formatBaht turns satang into baht with two decimals, e.g. 123450 -> "1234.50",
// using integer math only.
func formatBaht(satang int64) string {
	sign := ""
	if satang < 0 {
		sign = "-"
		satang = -satang
	}
	return fmt.Sprintf("%s%d.%02d", sign, satang/100, satang%100)
}

// safeCell stops a spreadsheet from running user text as a formula (CSV injection):
// text starting with = + - @ or a tab / carriage return gets a leading '.
func safeCell(s string) string {
	if s != "" && strings.ContainsRune("=+-@\t\r", rune(s[0])) {
		return "'" + s
	}
	return s
}

// exportRecord is one row of the file as text, in the order of exportHeader.
func exportRecord(r model.TransactionExportRow) []string {
	category, detail := "", ""
	if r.CategoryName != nil {
		category = *r.CategoryName
	}
	if r.Detail != nil {
		detail = *r.Detail
	}
	return []string{
		r.OccurredAt.In(exportZone).Format(exportDateFmt),
		safeCell(r.NotebookName),
		r.Type,
		safeCell(category),
		safeCell(r.Topic),
		safeCell(detail),
		formatBaht(r.Amount),
	}
}

// writeCSV writes a UTF-8 BOM first, so Excel reads Thai text correctly.
func writeCSV(w io.Writer, rows []model.TransactionExportRow) error {
	if _, err := io.WriteString(w, "\xEF\xBB\xBF"); err != nil {
		return err
	}
	cw := csv.NewWriter(w)
	if err := cw.Write(exportHeader); err != nil {
		return err
	}
	for _, r := range rows {
		if err := cw.Write(exportRecord(r)); err != nil {
			return err
		}
	}
	cw.Flush()
	return cw.Error()
}

// writeXLSX writes one sheet. Amount is a number cell (baht, shown as #,##0.00) so it
// can be summed in Excel; the float is only for display, the stored value is satang.
func writeXLSX(w io.Writer, rows []model.TransactionExportRow) error {
	x := excelize.NewFile()
	defer x.Close()
	if err := x.SetSheetName("Sheet1", exportSheet); err != nil {
		return err
	}

	header := make([]any, len(exportHeader))
	for i, h := range exportHeader {
		header[i] = h
	}
	if err := x.SetSheetRow(exportSheet, "A1", &header); err != nil {
		return err
	}
	bold, err := x.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true}})
	if err != nil {
		return err
	}
	if err := x.SetRowStyle(exportSheet, 1, 1, bold); err != nil {
		return err
	}

	amountCol := len(exportHeader) - 1
	for i, r := range rows {
		rec := exportRecord(r)
		cells := make([]any, len(rec))
		for j, v := range rec {
			cells[j] = v
		}
		cells[amountCol] = float64(r.Amount) / 100
		cell, err := excelize.CoordinatesToCellName(1, i+2)
		if err != nil {
			return err
		}
		if err := x.SetSheetRow(exportSheet, cell, &cells); err != nil {
			return err
		}
	}

	money, err := x.NewStyle(&excelize.Style{CustomNumFmt: ptr("#,##0.00")})
	if err != nil {
		return err
	}
	if err := x.SetColStyle(exportSheet, "G", money); err != nil {
		return err
	}
	for col, width := range map[string]float64{"A": 17, "B": 18, "C": 9, "D": 16, "E": 30, "F": 40, "G": 14} {
		if err := x.SetColWidth(exportSheet, col, col, width); err != nil {
			return err
		}
	}
	return x.Write(w)
}

func ptr[T any](v T) *T { return &v }
