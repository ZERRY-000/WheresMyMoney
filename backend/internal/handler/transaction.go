package handler

import (
	"errors"
	"net/http"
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
	maxTopicLen  = 100
	maxDetailLen = 1000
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

// List and Create are under /notebooks/:id/transactions, so :id is the notebook id.

func (h *TransactionHandler) List(c *echo.Context) error {
	nbID, err := notebookID(c)
	if err != nil {
		return err
	}
	transactions, err := h.svc.List(c.Request().Context(), middleware.UserID(c), nbID)
	if err != nil {
		return transactionErr(err)
	}
	return c.JSON(http.StatusOK, transactions)
}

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
