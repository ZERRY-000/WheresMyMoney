package handler

import (
	"context"
	"errors"
	"io"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/labstack/echo/v5"

	"wheresmymoney/internal/middleware"
	"wheresmymoney/internal/model"
	"wheresmymoney/internal/service"
)

const (
	maxExtractBytes   = 4 * 1024 * 1024 // the picture or PDF; Vercel takes at most 4.5 MB a request
	maxExtractTextLen = 5000            // characters of the note
	// under the server's 30 s WriteTimeout, so a slow model still gets a JSON error back
	extractTimeout = 28 * time.Second
)

// extractTypes are the files the model is sent, by the type their bytes sniff as.
var extractTypes = []string{"image/jpeg", "image/png", "image/webp", "application/pdf"}

// WithExtractor turns on POST /notebooks/:id/transactions/extract. Without it (no
// GEMINI_API_KEY) the route answers 503.
func (h *TransactionHandler) WithExtractor(ex service.Extractor) *TransactionHandler {
	h.extractor = ex
	return h
}

// Extract is POST /notebooks/:id/transactions/extract: an AI model reads transactions out of
// a note (multipart field "text"), a picture or PDF (field "file", e.g. a receipt or a
// transfer slip), or both; each_item=true makes a receipt one row per item instead of one
// for its total. It answers like Import, { items, errors }, with row being the
// position in the model's list. Nothing is saved: the client shows the rows as drafts for
// the user to check, since a model can misread. Every row goes through the same checks as a
// row of an imported file.
func (h *TransactionHandler) Extract(c *echo.Context) error {
	nbID, err := notebookID(c)
	if err != nil {
		return err
	}
	// the file first: it parses the multipart body and so reports a body over the limit (413),
	// which FormValue would swallow
	var file []byte
	var mimeType string
	fh, err := c.FormFile("file")
	switch {
	case errors.Is(err, echo.ErrStatusRequestEntityTooLarge):
		return err
	case errors.Is(err, http.ErrMissingFile), errors.Is(err, http.ErrNotMultipart):
		// a note alone is fine
	case err != nil:
		return echo.NewHTTPError(http.StatusBadRequest, "cannot read file")
	default:
		if fh.Size > maxExtractBytes {
			return echo.NewHTTPError(http.StatusRequestEntityTooLarge, "file must be at most 4 MB")
		}
		f, err := fh.Open()
		if err != nil {
			return err
		}
		defer f.Close()
		if file, err = io.ReadAll(io.LimitReader(f, maxExtractBytes+1)); err != nil {
			return err
		}
		// by the bytes, not the name or the browser's Content-Type
		mimeType = strings.SplitN(http.DetectContentType(file), ";", 2)[0]
		if !slices.Contains(extractTypes, mimeType) {
			return echo.NewHTTPError(http.StatusBadRequest, "file must be a JPEG, PNG or WebP picture, or a PDF")
		}
	}
	text := strings.TrimSpace(c.FormValue("text"))
	if utf8.RuneCountInString(text) > maxExtractTextLen {
		return echo.NewHTTPError(http.StatusBadRequest, "text must be at most 5000 characters")
	}
	if text == "" && file == nil {
		return echo.NewHTTPError(http.StatusBadRequest, "text or file is required")
	}
	if h.extractor == nil {
		return echo.NewHTTPError(http.StatusServiceUnavailable, "reading with AI is not set up on this server")
	}

	categories, err := h.svc.ImportCategories(c.Request().Context(), middleware.UserID(c), nbID)
	if err != nil {
		return transactionErr(err)
	}
	ctx, cancel := context.WithTimeout(c.Request().Context(), extractTimeout)
	defer cancel()
	now := time.Now().In(exportZone)
	rows, err := h.extractor.Extract(ctx, service.ExtractInput{Text: text, File: file, MIMEType: mimeType, Now: now, Categories: categories, EachItem: c.FormValue("each_item") == "true"})
	switch {
	case errors.Is(err, service.ErrExtractBusy):
		return echo.NewHTTPError(http.StatusTooManyRequests, "the AI is busy (free quota used up); try again in a minute")
	case errors.Is(err, service.ErrExtractFailed), errors.Is(err, context.DeadlineExceeded):
		return echo.NewHTTPError(http.StatusBadGateway, "the AI could not read it; try again")
	case err != nil:
		return err
	}
	return c.JSON(http.StatusOK, extractedRows(rows, categories, now))
}

// extractedRows checks the model's rows like the rows of an imported file. A row with no date
// is dated today (the prompt asks for that already; this covers a model that forgets), and a
// date without a time gets the current time of day, like a row added by hand, not midnight.
func extractedRows(rows []service.ExtractedRow, categories []model.Category, now time.Time) importResponse {
	byName := map[string]model.Category{}
	for _, c := range categories {
		byName[c.Type+"|"+strings.ToLower(c.Name)] = c
	}
	res := importResponse{Items: []importItem{}, Errors: []importRowError{}}
	for i, r := range rows {
		r.Date = withTimeOfDay(strings.TrimSpace(r.Date), now)
		fields := map[string]string{"date": r.Date, "type": r.Type, "category": r.Category, "topic": r.Topic, "detail": r.Detail, "amount": r.Amount}
		cell := func(name string) string { return strings.TrimSpace(fields[name]) }
		item, err := parseImportRow(cell, byName)
		if err != nil {
			res.Errors = append(res.Errors, importRowError{Row: i + 1, Message: err.Error()})
			continue
		}
		item.Row = i + 1
		res.Items = append(res.Items, item)
	}
	return res
}

// withTimeOfDay fills in what the model left out: a blank date becomes now, and a day without
// a time (2026-12-13 or 13/12/2026) gets now's hour and minute. Anything else is left for
// parseImportDate to read or reject.
func withTimeOfDay(date string, now time.Time) string {
	if date == "" {
		return now.Format("2006-01-02 15:04")
	}
	for _, re := range []*regexp.Regexp{isoDate, dmyDate} {
		if p := re.FindStringSubmatch(date); p != nil && p[4] == "" {
			return date + now.Format(" 15:04")
		}
	}
	return date
}
