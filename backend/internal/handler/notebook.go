package handler

import (
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/labstack/echo/v5"

	"wheresmymoney/internal/middleware"
	"wheresmymoney/internal/repository"
	"wheresmymoney/internal/service"
)

const maxNotebookNameLen = 100

type NotebookHandler struct {
	svc *service.NotebookService
}

func NewNotebookHandler(svc *service.NotebookService) *NotebookHandler {
	return &NotebookHandler{svc: svc}
}

type notebookRequest struct {
	Name string `json:"name"`
}

// bindName reads the request body and returns the validated, trimmed name.
func bindName(c *echo.Context) (string, error) {
	var req notebookRequest
	if err := c.Bind(&req); err != nil {
		return "", echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		return "", echo.NewHTTPError(http.StatusBadRequest, "name is required")
	}
	if utf8.RuneCountInString(name) > maxNotebookNameLen {
		return "", echo.NewHTTPError(http.StatusBadRequest, "name must be at most 100 characters")
	}
	return name, nil
}

func notebookID(c *echo.Context) (uuid.UUID, error) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		return uuid.Nil, echo.NewHTTPError(http.StatusBadRequest, "invalid notebook id")
	}
	return id, nil
}

func notebookErr(err error) error {
	if errors.Is(err, repository.ErrNotebookNotFound) {
		return echo.NewHTTPError(http.StatusNotFound, "notebook not found")
	}
	return err
}

func (h *NotebookHandler) List(c *echo.Context) error {
	notebooks, err := h.svc.List(c.Request().Context(), middleware.UserID(c))
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, notebooks)
}

func (h *NotebookHandler) Get(c *echo.Context) error {
	id, err := notebookID(c)
	if err != nil {
		return err
	}
	n, err := h.svc.GetByID(c.Request().Context(), middleware.UserID(c), id)
	if err != nil {
		return notebookErr(err)
	}
	return c.JSON(http.StatusOK, n)
}

func (h *NotebookHandler) Create(c *echo.Context) error {
	name, err := bindName(c)
	if err != nil {
		return err
	}
	n, err := h.svc.Create(c.Request().Context(), middleware.UserID(c), name)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, n)
}

func (h *NotebookHandler) Update(c *echo.Context) error {
	id, err := notebookID(c)
	if err != nil {
		return err
	}
	name, err := bindName(c)
	if err != nil {
		return err
	}
	n, err := h.svc.Update(c.Request().Context(), middleware.UserID(c), id, name)
	if err != nil {
		return notebookErr(err)
	}
	return c.JSON(http.StatusOK, n)
}

func (h *NotebookHandler) Delete(c *echo.Context) error {
	id, err := notebookID(c)
	if err != nil {
		return err
	}
	if err := h.svc.Delete(c.Request().Context(), middleware.UserID(c), id); err != nil {
		return notebookErr(err)
	}
	return c.NoContent(http.StatusNoContent)
}
