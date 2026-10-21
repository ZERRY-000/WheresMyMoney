package handler

import (
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/labstack/echo/v5"

	"wheresmymoney/internal/middleware"
	"wheresmymoney/internal/model"
	"wheresmymoney/internal/repository"
	"wheresmymoney/internal/service"
)

const maxCategoryNameLen = 100

type CategoryHandler struct {
	svc *service.CategoryService
}

func NewCategoryHandler(svc *service.CategoryService) *CategoryHandler {
	return &CategoryHandler{svc: svc}
}

type categoryRequest struct {
	Name string `json:"name"`
	Type string `json:"type"` // only read on create; a category's type can't change
}

func validType(typ string) bool {
	return typ == model.TypeIncome || typ == model.TypeExpense
}

// bindCategory reads the request body and returns the validated, trimmed name and the type.
func bindCategory(c *echo.Context) (name, typ string, err error) {
	var req categoryRequest
	if err := c.Bind(&req); err != nil {
		return "", "", echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
	}
	name = strings.TrimSpace(req.Name)
	if name == "" {
		return "", "", echo.NewHTTPError(http.StatusBadRequest, "name is required")
	}
	if utf8.RuneCountInString(name) > maxCategoryNameLen {
		return "", "", echo.NewHTTPError(http.StatusBadRequest, "name must be at most 100 characters")
	}
	return name, req.Type, nil
}

func categoryID(c *echo.Context) (uuid.UUID, error) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		return uuid.Nil, echo.NewHTTPError(http.StatusBadRequest, "invalid category id")
	}
	return id, nil
}

func categoryErr(err error) error {
	if errors.Is(err, repository.ErrCategoryNotFound) {
		return echo.NewHTTPError(http.StatusNotFound, "category not found")
	}
	if errors.Is(err, repository.ErrCategoryNameTaken) {
		return echo.NewHTTPError(http.StatusConflict, "category name already taken")
	}
	return err
}

// List takes an optional ?type=income|expense filter.
func (h *CategoryHandler) List(c *echo.Context) error {
	typ := c.QueryParam("type")
	if typ != "" && !validType(typ) {
		return echo.NewHTTPError(http.StatusBadRequest, "type must be income or expense")
	}
	categories, err := h.svc.List(c.Request().Context(), middleware.UserID(c), typ)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, categories)
}

func (h *CategoryHandler) Get(c *echo.Context) error {
	id, err := categoryID(c)
	if err != nil {
		return err
	}
	cat, err := h.svc.GetByID(c.Request().Context(), middleware.UserID(c), id)
	if err != nil {
		return categoryErr(err)
	}
	return c.JSON(http.StatusOK, cat)
}

func (h *CategoryHandler) Create(c *echo.Context) error {
	name, typ, err := bindCategory(c)
	if err != nil {
		return err
	}
	if !validType(typ) {
		return echo.NewHTTPError(http.StatusBadRequest, "type must be income or expense")
	}
	cat, err := h.svc.Create(c.Request().Context(), middleware.UserID(c), name, typ)
	if err != nil {
		return categoryErr(err)
	}
	return c.JSON(http.StatusCreated, cat)
}

func (h *CategoryHandler) Update(c *echo.Context) error {
	id, err := categoryID(c)
	if err != nil {
		return err
	}
	name, _, err := bindCategory(c)
	if err != nil {
		return err
	}
	cat, err := h.svc.Update(c.Request().Context(), middleware.UserID(c), id, name)
	if err != nil {
		return categoryErr(err)
	}
	return c.JSON(http.StatusOK, cat)
}

func (h *CategoryHandler) Delete(c *echo.Context) error {
	id, err := categoryID(c)
	if err != nil {
		return err
	}
	if err := h.svc.Delete(c.Request().Context(), middleware.UserID(c), id); err != nil {
		return categoryErr(err)
	}
	return c.NoContent(http.StatusNoContent)
}
