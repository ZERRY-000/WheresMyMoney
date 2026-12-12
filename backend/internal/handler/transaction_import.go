package handler

import (
	"bytes"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/labstack/echo/v5"
	"github.com/xuri/excelize/v2"

	"wheresmymoney/internal/middleware"
	"wheresmymoney/internal/model"
)

const (
	maxImportBytes = 1024 * 1024   // the uploaded file itself
	maxImportRows  = maxBatchItems // so one Save can take every row of a file
	// an .xlsx is a zip: cap what it may unzip to, so a small file can't fill the memory
	maxImportUnzip = 32 * 1024 * 1024
)

// importItem is one row of the file that can become a draft row. It has the fields of a
// transaction body, plus the file's row number and what the user should check.
type importItem struct {
	Row          int        `json:"row"`           // row number in the file, the header being row 1
	CategoryName string     `json:"category_name"` // as written in the file, trimmed; "" if none
	CategoryID   *uuid.UUID `json:"category_id"`   // nil when CategoryName is "" or matched none
	Type         string     `json:"type"`
	Topic        string     `json:"topic"`
	Detail       *string    `json:"detail"`
	Amount       int64      `json:"amount"`      // satang
	OccurredAt   time.Time  `json:"occurred_at"` // in Thai time
	Warnings     []string   `json:"warnings"`
}

// importRowError is a row of the file that can't be used, and why.
type importRowError struct {
	Row     int    `json:"row"`
	Message string `json:"message"`
}

// importResponse is the 200 body of Import. Every non-blank row of the file is in exactly
// one of the two lists, in file order.
type importResponse struct {
	Items  []importItem     `json:"items"`
	Errors []importRowError `json:"errors"`
}

// Import is POST /notebooks/:id/transactions/import: it reads a CSV or XLSX file (the
// multipart field "file") and answers with its rows as transaction bodies. Nothing is
// saved: the client shows the rows as drafts and saves them with POST /transactions/changes.
// A bad row doesn't fail the request; it is listed in errors. A file of the export format
// (GET /transactions/export) reads back as the same rows; its Notebook column is ignored,
// since every row goes into the notebook in the URL.
func (h *TransactionHandler) Import(c *echo.Context) error {
	nbID, err := notebookID(c)
	if err != nil {
		return err
	}
	fh, err := c.FormFile("file")
	if errors.Is(err, echo.ErrStatusRequestEntityTooLarge) {
		return err
	}
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "file is required")
	}
	if fh.Size > maxImportBytes {
		return echo.NewHTTPError(http.StatusRequestEntityTooLarge, "file must be at most 1 MB")
	}
	name := strings.ToLower(fh.Filename)
	isXLSX := strings.HasSuffix(name, ".xlsx")
	if !isXLSX && !strings.HasSuffix(name, ".csv") {
		return echo.NewHTTPError(http.StatusBadRequest, "file must be .csv or .xlsx")
	}
	f, err := fh.Open()
	if err != nil {
		return err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxImportBytes+1))
	if err != nil {
		return err
	}

	var records [][]string
	if isXLSX {
		records, err = readXLSX(data)
	} else {
		records, err = readCSV(data)
	}
	if err != nil {
		return err
	}

	// check the notebook only now, so a bad file costs no DB query
	categories, err := h.svc.ImportCategories(c.Request().Context(), middleware.UserID(c), nbID)
	if err != nil {
		return transactionErr(err)
	}
	res, err := parseImport(records, categories)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	return c.JSON(http.StatusOK, res)
}

var errUnreadableFile = echo.NewHTTPError(http.StatusBadRequest, "cannot read file")

// readCSV reads every record of a UTF-8 CSV file, with or without the BOM that export writes.
func readCSV(data []byte) ([][]string, error) {
	data = bytes.TrimPrefix(data, []byte("\xEF\xBB\xBF"))
	if !utf8.Valid(data) {
		// Excel's plain "CSV" is saved in the Windows code page, which garbles Thai
		return nil, echo.NewHTTPError(http.StatusBadRequest, "file must be UTF-8: in Excel, save as \"CSV UTF-8\"")
	}
	r := csv.NewReader(bytes.NewReader(data))
	r.FieldsPerRecord = -1 // rows may have fewer cells than the header
	records, err := r.ReadAll()
	if err != nil {
		return nil, errUnreadableFile
	}
	return records, nil
}

// readXLSX reads the sheet export writes (Transactions), or else the first sheet. Cells are
// read raw, without their number format: an amount comes as 1234.5 rather than "1,234.50",
// and a date cell as its serial number, which parseImportDate understands.
func readXLSX(data []byte) ([][]string, error) {
	x, err := excelize.OpenReader(bytes.NewReader(data), excelize.Options{UnzipSizeLimit: maxImportUnzip, UnzipXMLSizeLimit: maxImportUnzip})
	if err != nil {
		return nil, errUnreadableFile
	}
	defer x.Close()
	sheets := x.GetSheetList()
	if len(sheets) == 0 {
		return nil, errUnreadableFile
	}
	sheet := sheets[0]
	if slices.Contains(sheets, exportSheet) {
		sheet = exportSheet
	}
	records, err := x.GetRows(sheet, excelize.Options{RawCellValue: true})
	if err != nil {
		return nil, errUnreadableFile
	}
	return records, nil
}

// importColumns are the header names Import knows, lower case. Notebook is not one of them.
var importColumns = []string{"date", "type", "category", "topic", "detail", "amount"}

// requiredColumns must be in the header, named as export names them.
var requiredColumns = []string{"Date", "Type", "Topic", "Amount"}

// parseImport turns the records of a file into rows. The header is the first non-blank
// record; its names are matched ignoring case and order. The error is for the whole file
// (missing column, no rows, too many rows); a problem with one row goes in Errors.
func parseImport(records [][]string, categories []model.Category) (importResponse, error) {
	header := slices.IndexFunc(records, func(r []string) bool { return !isBlankRecord(r) })
	if header < 0 {
		return importResponse{}, errors.New("file has no rows")
	}
	col := map[string]int{}
	for j, name := range records[header] {
		key := strings.ToLower(strings.TrimSpace(name))
		if _, seen := col[key]; !seen && slices.Contains(importColumns, key) {
			col[key] = j
		}
	}
	for _, name := range requiredColumns {
		if _, ok := col[strings.ToLower(name)]; !ok {
			return importResponse{}, fmt.Errorf("missing column: %s", name)
		}
	}

	var data []int // indexes of the non-blank records after the header
	for i := header + 1; i < len(records); i++ {
		if !isBlankRecord(records[i]) {
			data = append(data, i)
		}
	}
	if len(data) == 0 {
		return importResponse{}, errors.New("file has no rows")
	}
	if len(data) > maxImportRows {
		return importResponse{}, fmt.Errorf("file has more than %d rows", maxImportRows)
	}

	byName := map[string]model.Category{} // type + "|" + lower-case name; names are unique per type
	for _, c := range categories {
		byName[c.Type+"|"+strings.ToLower(c.Name)] = c
	}

	res := importResponse{Items: []importItem{}, Errors: []importRowError{}}
	for _, i := range data {
		cell := func(name string) string {
			j, ok := col[name]
			if !ok || j >= len(records[i]) {
				return ""
			}
			return strings.TrimSpace(unsafeCell(records[i][j]))
		}
		item, err := parseImportRow(cell, byName)
		if err != nil {
			res.Errors = append(res.Errors, importRowError{Row: i + 1, Message: err.Error()})
			continue
		}
		item.Row = i + 1
		res.Items = append(res.Items, item)
	}
	return res, nil
}

// parseImportRow reads one row through cell (a column name to its trimmed text). It checks
// the fields with transactionRequest.validate, so the rules and messages are the same as
// when the row is saved.
func parseImportRow(cell func(string) string, categories map[string]model.Category) (importItem, error) {
	occurredAt, err := parseImportDate(cell("date"))
	if err != nil {
		return importItem{}, err
	}
	amount, err := parseAmount(cell("amount"))
	if err != nil {
		return importItem{}, err
	}
	req := transactionRequest{
		Type:       importType(cell("type")),
		Topic:      cell("topic"),
		Amount:     amount,
		OccurredAt: &occurredAt,
	}
	if d := cell("detail"); d != "" {
		req.Detail = &d
	}
	in, err := req.validate(occurredAt)
	if err != nil {
		return importItem{}, err
	}

	name := cell("category")
	item := importItem{CategoryName: name, Type: in.Type, Topic: in.Topic, Detail: in.Detail, Amount: in.Amount, OccurredAt: in.OccurredAt, Warnings: []string{}}
	if name == "" {
		return item, nil
	}
	if c, ok := categories[in.Type+"|"+strings.ToLower(name)]; ok {
		item.CategoryID = &c.ID
		return item, nil
	}
	other := model.TypeIncome
	if in.Type == model.TypeIncome {
		other = model.TypeExpense
	}
	if c, ok := categories[other+"|"+strings.ToLower(name)]; ok {
		// the name is the user's, but for the other type: say so, a plain "not found" puzzles
		item.Warnings = append(item.Warnings, fmt.Sprintf("category %q is an %s category, left empty", c.Name, c.Type))
	} else {
		item.Warnings = append(item.Warnings, fmt.Sprintf("category %q not found, left empty", name))
	}
	return item, nil
}

func isBlankRecord(r []string) bool {
	return !slices.ContainsFunc(r, func(s string) bool { return strings.TrimSpace(s) != "" })
}

// unsafeCell undoes safeCell: it drops the ' that export puts before = + - @ tab or CR.
func unsafeCell(s string) string {
	if len(s) >= 2 && s[0] == '\'' && strings.ContainsRune("=+-@\t\r", rune(s[1])) {
		return s[1:]
	}
	return s
}

// importType reads the Type cell: income or expense in any case, or the Thai words.
// Anything else is passed on for validate to reject.
func importType(s string) string {
	switch strings.ToLower(s) {
	case "income", "รายรับ":
		return "income"
	case "expense", "รายจ่าย":
		return "expense"
	}
	return s
}

var errBadAmount = errors.New("amount must be a positive number of baht with at most 2 decimals")

// parseAmount turns baht text into satang without floats: "1,234.50" -> 123450. ฿, commas
// and spaces are ignored. A spreadsheet may store a number like 1234.55 as
// 1234.5499999999999; such a binary float (10 or more decimals) is rounded to 2 decimals,
// but a person's 12.345 is refused.
func parseAmount(s string) (int64, error) {
	s = strings.NewReplacer("฿", "", ",", "", " ", "", "\u00a0", "").Replace(s) // \u00a0: no-break space
	whole, frac, _ := strings.Cut(s, ".")
	if whole == "" {
		whole = "0" // ".5"
	}
	if !isDigits(whole) || (frac != "" && !isDigits(frac)) || len(whole) > 12 {
		return 0, errBadAmount
	}
	frac = strings.TrimRight(frac, "0")
	roundUp := false
	if len(frac) > 2 {
		if len(frac) < 10 {
			return 0, errBadAmount
		}
		roundUp = frac[2] >= '5'
		frac = frac[:2]
	}
	baht, _ := strconv.ParseInt(whole, 10, 64)
	cents, _ := strconv.ParseInt((frac + "00")[:2], 10, 64)
	satang := baht*100 + cents
	if roundUp {
		satang++
	}
	if satang <= 0 {
		return 0, errBadAmount
	}
	return satang, nil
}

func isDigits(s string) bool {
	return s != "" && !strings.ContainsFunc(s, func(r rune) bool { return r < '0' || r > '9' })
}

var (
	isoDate = regexp.MustCompile(`^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$`)
	dmyDate = regexp.MustCompile(`^(\d{1,2})/(\d{1,2})/(\d{4})(?: +(\d{1,2}):(\d{2})(?::\d{2})?)?$`)
)

var errBadDate = errors.New("date must look like 2026-12-31 18:30 or 31/12/2026")

// parseImportDate reads the Date cell in Thai time: YYYY-MM-DD [HH:MM] (as export writes
// it), DD/MM/YYYY [HH:MM], or a spreadsheet date cell (a serial number of days). Without a
// time it is midnight. A year past 2400 is a Buddhist year (2569 -> 2026).
func parseImportDate(s string) (time.Time, error) {
	if whole, frac, _ := strings.Cut(s, "."); isDigits(whole) && (frac == "" || isDigits(frac)) {
		serial, _ := strconv.ParseFloat(s, 64)
		if serial < 1 || serial > 2958465 { // 1900-01-01 to 9999-12-31
			return time.Time{}, errBadDate
		}
		t, err := excelize.ExcelDateToTime(serial, false)
		if err != nil {
			return time.Time{}, errBadDate
		}
		// the cell holds a wall-clock time, so read it in Thai time; seconds are dropped
		// like in export (a serial's fraction is rarely exact to the second)
		return time.Date(t.Year(), t.Month(), t.Day(), t.Hour(), t.Minute(), 0, 0, exportZone), nil
	}

	var y, m, d, hh, mm string
	if p := isoDate.FindStringSubmatch(s); p != nil {
		y, m, d, hh, mm = p[1], p[2], p[3], p[4], p[5]
	} else if p := dmyDate.FindStringSubmatch(s); p != nil {
		d, m, y, hh, mm = p[1], p[2], p[3], p[4], p[5]
	} else {
		return time.Time{}, errBadDate
	}
	num := func(s string) int { n, _ := strconv.Atoi(s); return n } // "" (no time) is 0
	year, month, day, hour, minute := num(y), num(m), num(d), num(hh), num(mm)
	if year > 2400 {
		year -= 543
	}
	if year < 1900 || month < 1 || month > 12 || hour > 23 || minute > 59 {
		return time.Time{}, errBadDate
	}
	t := time.Date(year, time.Month(month), day, hour, minute, 0, 0, exportZone)
	if t.Day() != day { // 31/02 rolled over into March
		return time.Time{}, errBadDate
	}
	return t, nil
}
