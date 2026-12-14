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
	maxBatchItems   = 500 // per POST /notebooks/:id/transactions/batch and POST /transactions/changes
)

type TransactionHandler struct {
	svc       *service.TransactionService
	extractor service.Extractor // nil (no GEMINI_API_KEY): POST .../transactions/extract answers 503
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

// validate checks one transaction body and returns the trimmed input. now is used when
// occurred_at is missing. The error's message is what the client sees, so the single
// and the batch endpoints answer with the same words.
func (req transactionRequest) validate(now time.Time) (model.TransactionInput, error) {
	if !validType(req.Type) {
		return model.TransactionInput{}, errors.New("type must be income or expense")
	}
	topic := strings.TrimSpace(req.Topic)
	if topic == "" {
		return model.TransactionInput{}, errors.New("topic is required")
	}
	if utf8.RuneCountInString(topic) > maxTopicLen {
		return model.TransactionInput{}, errors.New("topic must be at most 100 characters")
	}
	var detail *string
	if req.Detail != nil {
		d := strings.TrimSpace(*req.Detail)
		if utf8.RuneCountInString(d) > maxDetailLen {
			return model.TransactionInput{}, errors.New("detail must be at most 1000 characters")
		}
		if d != "" { // blank detail is stored as NULL
			detail = &d
		}
	}
	if req.Amount <= 0 {
		return model.TransactionInput{}, errors.New("amount must be a positive number of satang")
	}
	occurredAt := now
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

// bindTransaction reads the request body and returns the validated input.
// PUT uses it too, so an update replaces every field.
func bindTransaction(c *echo.Context) (model.TransactionInput, error) {
	var req transactionRequest
	if err := c.Bind(&req); err != nil {
		return model.TransactionInput{}, echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
	}
	in, err := req.validate(time.Now())
	if err != nil {
		return model.TransactionInput{}, echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	return in, nil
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
// GET /transactions/summary: notebook_id (repeatable), type, category_id (repeatable), from, to (RFC 3339).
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
	seen = map[uuid.UUID]bool{}
	for _, s := range q["category_id"] {
		id, err := uuid.Parse(s)
		if err != nil {
			return f, echo.NewHTTPError(http.StatusBadRequest, "invalid category id")
		}
		if !seen[id] {
			seen[id] = true
			f.CategoryIDs = append(f.CategoryIDs, id)
		}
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

// ByCategory is GET /transactions/summary/categories: the total per category and type of
// the transactions matching the same filters as Summary, largest first.
func (h *TransactionHandler) ByCategory(c *echo.Context) error {
	f, err := bindTransactionFilter(c)
	if err != nil {
		return err
	}
	totals, err := h.svc.ByCategory(c.Request().Context(), middleware.UserID(c), f)
	if err != nil {
		return transactionErr(err)
	}
	return c.JSON(http.StatusOK, totals)
}

// ByPeriod is GET /transactions/summary/periods?unit=day|month: income and expense per day
// or month (Thai time) of the transactions matching the same filters as Summary, oldest
// first. Periods without transactions are left out.
func (h *TransactionHandler) ByPeriod(c *echo.Context) error {
	unit := c.QueryParam("unit")
	if unit != model.PeriodDay && unit != model.PeriodMonth {
		return echo.NewHTTPError(http.StatusBadRequest, "unit must be day or month")
	}
	f, err := bindTransactionFilter(c)
	if err != nil {
		return err
	}
	totals, err := h.svc.ByPeriod(c.Request().Context(), middleware.UserID(c), f, unit)
	if err != nil {
		return transactionErr(err)
	}
	return c.JSON(http.StatusOK, totals)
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

// batchRequest is the body of POST /notebooks/:id/transactions/batch. Each item is the
// same as the body of POST /notebooks/:id/transactions.
type batchRequest struct {
	Items []transactionRequest `json:"items"`
}

// itemError says what is wrong with one item; Index is its position in items.
type itemError struct {
	Index   int    `json:"index"`
	Message string `json:"message"`
}

// batchErrorResponse is the 400 body when some items are invalid, so the client can
// mark each of those rows.
type batchErrorResponse struct {
	Message string      `json:"message"`
	Errors  []itemError `json:"errors"`
}

func badItems(c *echo.Context, errs []itemError) error {
	return c.JSON(http.StatusBadRequest, batchErrorResponse{Message: "some items are invalid", Errors: errs})
}

// CreateBatch is POST /notebooks/:id/transactions/batch: it creates 1 to maxBatchItems
// transactions in the notebook, all or nothing. If any item is invalid nothing is saved,
// and the 400 lists every invalid item with its index. Items are checked in two rounds:
// first the fields (no DB), then, if they all pass, the categories.
func (h *TransactionHandler) CreateBatch(c *echo.Context) error {
	nbID, err := notebookID(c)
	if err != nil {
		return err
	}
	var req batchRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
	}
	if len(req.Items) == 0 || len(req.Items) > maxBatchItems {
		return echo.NewHTTPError(http.StatusBadRequest, "items must have 1 to 500 transactions")
	}

	now := time.Now() // one time for every item without occurred_at
	ins := make([]model.TransactionInput, len(req.Items))
	var errs []itemError
	for i, item := range req.Items {
		in, err := item.validate(now)
		if err != nil {
			errs = append(errs, itemError{Index: i, Message: err.Error()})
			continue
		}
		ins[i] = in
	}
	if len(errs) > 0 {
		return badItems(c, errs)
	}

	created, err := h.svc.CreateBatch(c.Request().Context(), middleware.UserID(c), nbID, ins)
	var batchErr *service.BatchError
	if errors.As(err, &batchErr) {
		for _, item := range batchErr.Items {
			errs = append(errs, itemError{Index: item.Index, Message: errorMessage(transactionErr(item.Err))})
		}
		return badItems(c, errs)
	}
	if err != nil {
		return transactionErr(err)
	}
	return c.JSON(http.StatusCreated, created)
}

// changeCreate is one new row of POST /transactions/changes: a transaction body plus the
// notebook it goes in, and where the row came from ("manual" if missing, or "import" for a
// row read from a file by POST /notebooks/:id/transactions/import).
type changeCreate struct {
	NotebookID *uuid.UUID `json:"notebook_id"`
	Source     string     `json:"source"`
	transactionRequest
}

// changeUpdate is one edited row: the id plus every field, as for PUT /transactions/:id.
type changeUpdate struct {
	ID *uuid.UUID `json:"id"`
	transactionRequest
}

// changesRequest is the body of POST /transactions/changes. Each list may be missing.
type changesRequest struct {
	Create []changeCreate `json:"create"`
	Update []changeUpdate `json:"update"`
	Delete []uuid.UUID    `json:"delete"`
}

// changeError says what is wrong with one item: Op is the list ("create", "update",
// "delete") and Index its position in that list.
type changeError struct {
	Op      string `json:"op"`
	Index   int    `json:"index"`
	Message string `json:"message"`
}

type changesErrorResponse struct {
	Message string        `json:"message"`
	Errors  []changeError `json:"errors"`
}

func badChanges(c *echo.Context, errs []changeError) error {
	return c.JSON(http.StatusBadRequest, changesErrorResponse{Message: "some changes are invalid", Errors: errs})
}

// ApplyChanges is POST /transactions/changes: it saves new rows (in any of the user's
// notebooks), edited rows and deleted rows together, 1 to maxBatchItems in all, all or
// nothing. Like CreateBatch it checks in two rounds, first the fields (no DB), then the
// notebooks, categories and ids, and a 400 lists every bad item by op and index.
func (h *TransactionHandler) ApplyChanges(c *echo.Context) error {
	var req changesRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
	}
	if n := len(req.Create) + len(req.Update) + len(req.Delete); n == 0 || n > maxBatchItems {
		return echo.NewHTTPError(http.StatusBadRequest, "changes must have 1 to 500 items")
	}

	now := time.Now() // one time for every new row without occurred_at
	var ch model.TransactionChanges
	var errs []changeError
	bad := func(op string, i int, msg string) { errs = append(errs, changeError{Op: op, Index: i, Message: msg}) }

	for i, item := range req.Create {
		in, err := item.validate(now)
		source := item.Source
		if source == "" {
			source = model.SourceManual
		}
		switch {
		case item.NotebookID == nil:
			bad("create", i, "notebook_id is required")
		case source != model.SourceManual && source != model.SourceImport:
			bad("create", i, "source must be manual or import")
		case err != nil:
			bad("create", i, err.Error())
		default:
			ch.Create = append(ch.Create, model.TransactionCreate{NotebookID: *item.NotebookID, Input: in, Source: source})
		}
	}
	seen := map[uuid.UUID]bool{} // an id may appear once across update and delete
	for i, item := range req.Update {
		in, err := item.validate(now)
		switch {
		case item.ID == nil:
			bad("update", i, "id is required")
		case seen[*item.ID]:
			bad("update", i, "transaction appears more than once")
		case err != nil:
			bad("update", i, err.Error())
		default:
			ch.Update = append(ch.Update, model.TransactionUpdate{ID: *item.ID, Input: in})
		}
		if item.ID != nil {
			seen[*item.ID] = true
		}
	}
	for i, id := range req.Delete {
		if seen[id] {
			bad("delete", i, "transaction appears more than once")
		} else {
			ch.Delete = append(ch.Delete, id)
		}
		seen[id] = true
	}
	if len(errs) > 0 {
		return badChanges(c, errs)
	}

	res, err := h.svc.ApplyChanges(c.Request().Context(), middleware.UserID(c), ch)
	var batchErr *service.BatchError
	if errors.As(err, &batchErr) {
		for _, item := range batchErr.Items {
			bad(item.Op, item.Index, errorMessage(transactionErr(item.Err)))
		}
		return badChanges(c, errs)
	}
	if err != nil {
		return transactionErr(err)
	}
	return c.JSON(http.StatusOK, res)
}

// errorMessage is the text an error is sent with: the message of an echo.HTTPError,
// otherwise the error itself.
func errorMessage(err error) string {
	var httpErr *echo.HTTPError
	if errors.As(err, &httpErr) {
		return httpErr.Message
	}
	return err.Error()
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
