package handler

import (
	"encoding/base64"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/labstack/echo/v5"

	"wheresmymoney/internal/middleware"
	"wheresmymoney/internal/model"
	"wheresmymoney/internal/repository"
	"wheresmymoney/internal/service"
)

const (
	maxTopicLen     = 100
	maxDetailLen    = 1000
	defaultPageSize = 50
	maxPageSize     = 200
)

type TransactionHandler struct {
	svc *service.TransactionService
}

func NewTransactionHandler(svc *service.TransactionService) *TransactionHandler {
	return &TransactionHandler{svc: svc}
}

type transactionRequest struct {
	CategoryID *uuid.UUID `json:"category_id"`
	Type       string     `json:"type"`
	Topic      string     `json:"topic"`
	Detail     *string    `json:"detail"`
	Amount     int64      `json:"amount"`      // satang
	OccurredAt *time.Time `json:"occurred_at"` // RFC 3339; now if omitted
}

// bindTransaction reads the request body and returns the validated input.
// PUT uses it too, so an update replaces every field.
func bindTransaction(c *echo.Context) (model.TransactionInput, error) {
	var req transactionRequest
	if err := c.Bind(&req); err != nil {
		return model.TransactionInput{}, echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
	}
	if !validType(req.Type) {
		return model.TransactionInput{}, echo.NewHTTPError(http.StatusBadRequest, "type must be income or expense")
	}
	topic := strings.TrimSpace(req.Topic)
	if topic == "" {
		return model.TransactionInput{}, echo.NewHTTPError(http.StatusBadRequest, "topic is required")
	}
	if utf8.RuneCountInString(topic) > maxTopicLen {
		return model.TransactionInput{}, echo.NewHTTPError(http.StatusBadRequest, "topic must be at most 100 characters")
	}
	var detail *string
	if req.Detail != nil {
		d := strings.TrimSpace(*req.Detail)
		if utf8.RuneCountInString(d) > maxDetailLen {
			return model.TransactionInput{}, echo.NewHTTPError(http.StatusBadRequest, "detail must be at most 1000 characters")
		}
		if d != "" { // blank detail is stored as NULL
			detail = &d
		}
	}
	if req.Amount <= 0 {
		return model.TransactionInput{}, echo.NewHTTPError(http.StatusBadRequest, "amount must be a positive number of satang")
	}
	occurredAt := time.Now()
	if req.OccurredAt != nil {
		occurredAt = *req.OccurredAt
	}
	return model.TransactionInput{
		CategoryID: req.CategoryID,
		Type:       req.Type,
		Topic:      topic,
		Detail:     detail,
		Amount:     req.Amount,
		OccurredAt: occurredAt,
	}, nil
}

func transactionID(c *echo.Context) (uuid.UUID, error) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		return uuid.Nil, echo.NewHTTPError(http.StatusBadRequest, "invalid transaction id")
	}
	return id, nil
}

func transactionErr(err error) error {
	switch {
	case errors.Is(err, repository.ErrTransactionNotFound):
		return echo.NewHTTPError(http.StatusNotFound, "transaction not found")
	case errors.Is(err, repository.ErrNotebookNotFound):
		return echo.NewHTTPError(http.StatusNotFound, "notebook not found")
	case errors.Is(err, service.ErrInvalidCategory):
		return echo.NewHTTPError(http.StatusBadRequest, "category not found")
	case errors.Is(err, service.ErrCategoryTypeMismatch):
		return echo.NewHTTPError(http.StatusBadRequest, "category type does not match transaction type")
	}
	return err
}

type transactionPage struct {
	Items      []model.Transaction `json:"items"`
	NextCursor *string             `json:"next_cursor"` // null on the last page
}

// encodeCursor makes the opaque next_cursor string: base64 of "<occurred_at>|<id>".
// RFC3339Nano keeps Postgres' microseconds, so the next page starts exactly after the row.
func encodeCursor(cur model.TransactionCursor) string {
	return base64.RawURLEncoding.EncodeToString([]byte(cur.OccurredAt.Format(time.RFC3339Nano) + "|" + cur.ID.String()))
}

func decodeCursor(s string) (model.TransactionCursor, error) {
	raw, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return model.TransactionCursor{}, err
	}
	at, id, ok := strings.Cut(string(raw), "|")
	if !ok {
		return model.TransactionCursor{}, errors.New("missing separator")
	}
	t, err := time.Parse(time.RFC3339Nano, at)
	if err != nil {
		return model.TransactionCursor{}, err
	}
	u, err := uuid.Parse(id)
	if err != nil {
		return model.TransactionCursor{}, err
	}
	return model.TransactionCursor{OccurredAt: t, ID: u}, nil
}

// bindTransactionFilter reads the filters shared by GET /transactions and
// GET /transactions/summary: notebook_id (repeatable), type, category_id, from, to (RFC 3339).
func bindTransactionFilter(c *echo.Context) (model.TransactionFilter, error) {
	q := c.QueryParams()
	var f model.TransactionFilter

	seen := map[uuid.UUID]bool{}
	for _, s := range q["notebook_id"] {
		id, err := uuid.Parse(s)
		if err != nil {
			return f, echo.NewHTTPError(http.StatusBadRequest, "invalid notebook id")
		}
		if !seen[id] { // ?notebook_id=A&notebook_id=A counts once
			seen[id] = true
			f.NotebookIDs = append(f.NotebookIDs, id)
		}
	}
	if typ := q.Get("type"); typ != "" {
		if !validType(typ) {
			return f, echo.NewHTTPError(http.StatusBadRequest, "type must be income or expense")
		}
		f.Type = typ
	}
	if s := q.Get("category_id"); s != "" {
		id, err := uuid.Parse(s)
		if err != nil {
			return f, echo.NewHTTPError(http.StatusBadRequest, "invalid category id")
		}
		f.CategoryID = &id
	}
	for name, dst := range map[string]**time.Time{"from": &f.From, "to": &f.To} {
		if s := q.Get(name); s != "" {
			t, err := time.Parse(time.RFC3339, s)
			if err != nil {
				return f, echo.NewHTTPError(http.StatusBadRequest, name+" must be an RFC 3339 time, e.g. 2026-01-01T00:00:00+07:00")
			}
			*dst = &t
		}
	}
	if f.From != nil && f.To != nil && !f.From.Before(*f.To) {
		return f, echo.NewHTTPError(http.StatusBadRequest, "from must be before to")
	}
	return f, nil
}

// bindTransactionPage reads the filters plus the paging params of GET /transactions: limit, cursor.
func bindTransactionPage(c *echo.Context) (model.TransactionFilter, error) {
	f, err := bindTransactionFilter(c)
	if err != nil {
		return f, err
	}
	q := c.QueryParams()
	f.Limit = defaultPageSize
	if s := q.Get("limit"); s != "" {
		n, err := strconv.Atoi(s)
		if err != nil || n < 1 || n > maxPageSize {
			return f, echo.NewHTTPError(http.StatusBadRequest, "limit must be between 1 and 200")
		}
		f.Limit = n
	}
	if s := q.Get("cursor"); s != "" {
		cur, err := decodeCursor(s)
		if err != nil {
			return f, echo.NewHTTPError(http.StatusBadRequest, "invalid cursor")
		}
		f.After = &cur
	}
	return f, nil
}

// List is GET /transactions: one page of the user's transactions across the selected
// notebooks (all of them if none is given), newest first. Send next_cursor back as
// ?cursor= with the same filters to get the following page.
func (h *TransactionHandler) List(c *echo.Context) error {
	f, err := bindTransactionPage(c)
	if err != nil {
		return err
	}
	items, next, err := h.svc.Search(c.Request().Context(), middleware.UserID(c), f)
	if err != nil {
		return transactionErr(err)
	}
	page := transactionPage{Items: items}
	if next != nil {
		s := encodeCursor(*next)
		page.NextCursor = &s
	}
	return c.JSON(http.StatusOK, page)
}

// Summary is GET /transactions/summary: income, expense, balance and count of the
// transactions matching the same filters as List (limit and cursor are ignored).
func (h *TransactionHandler) Summary(c *echo.Context) error {
	f, err := bindTransactionFilter(c)
	if err != nil {
		return err
	}
	s, err := h.svc.Summary(c.Request().Context(), middleware.UserID(c), f)
	if err != nil {
		return transactionErr(err)
	}
	return c.JSON(http.StatusOK, s)
}

// Create is under /notebooks/:id/transactions, so :id is the notebook id.

func (h *TransactionHandler) Create(c *echo.Context) error {
	nbID, err := notebookID(c)
	if err != nil {
		return err
	}
	in, err := bindTransaction(c)
	if err != nil {
		return err
	}
	t, err := h.svc.Create(c.Request().Context(), middleware.UserID(c), nbID, in)
	if err != nil {
		return transactionErr(err)
	}
	return c.JSON(http.StatusCreated, t)
}

func (h *TransactionHandler) Get(c *echo.Context) error {
	id, err := transactionID(c)
	if err != nil {
		return err
	}
	t, err := h.svc.GetByID(c.Request().Context(), middleware.UserID(c), id)
	if err != nil {
		return transactionErr(err)
	}
	return c.JSON(http.StatusOK, t)
}

func (h *TransactionHandler) Update(c *echo.Context) error {
	id, err := transactionID(c)
	if err != nil {
		return err
	}
	in, err := bindTransaction(c)
	if err != nil {
		return err
	}
	t, err := h.svc.Update(c.Request().Context(), middleware.UserID(c), id, in)
	if err != nil {
		return transactionErr(err)
	}
	return c.JSON(http.StatusOK, t)
}

func (h *TransactionHandler) Delete(c *echo.Context) error {
	id, err := transactionID(c)
	if err != nil {
		return err
	}
	if err := h.svc.Delete(c.Request().Context(), middleware.UserID(c), id); err != nil {
		return transactionErr(err)
	}
	return c.NoContent(http.StatusNoContent)
}
