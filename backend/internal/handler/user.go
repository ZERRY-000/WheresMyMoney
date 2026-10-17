package handler

import (
	"errors"
	"net/http"
	"net/mail"
	"strings"

	"github.com/labstack/echo/v5"

	"expense-tracker/internal/middleware"
	"expense-tracker/internal/repository"
	"expense-tracker/internal/service"
)

type UserHandler struct {
	svc *service.UserService
}

func NewUserHandler(svc *service.UserService) *UserHandler {
	return &UserHandler{svc: svc}
}

func (h *UserHandler) GetMe(c *echo.Context) error {
	u, err := h.svc.GetByID(c.Request().Context(), middleware.UserID(c))
	if errors.Is(err, repository.ErrUserNotFound) {
		return echo.NewHTTPError(http.StatusNotFound, "user not found")
	}
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, u)
}

type updateUserRequest struct {
	Username *string `json:"username"` // nil = leave unchanged
	Email    *string `json:"email"`    // nil = leave unchanged
}

func (h *UserHandler) UpdateMe(c *echo.Context) error {
	var req updateUserRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
	}
	if req.Username == nil && req.Email == nil {
		return echo.NewHTTPError(http.StatusBadRequest, "username or email is required")
	}
	if req.Username != nil && *req.Username == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "username must not be empty")
	}
	if req.Email != nil {
		email := strings.ToLower(strings.TrimSpace(*req.Email))
		// require a bare address, same as register
		addr, err := mail.ParseAddress(email)
		if err != nil || addr.Address != email {
			return echo.NewHTTPError(http.StatusBadRequest, "invalid email")
		}
		req.Email = &email
	}

	u, err := h.svc.Update(c.Request().Context(), middleware.UserID(c), req.Username, req.Email)
	if errors.Is(err, repository.ErrUserNotFound) {
		return echo.NewHTTPError(http.StatusNotFound, "user not found")
	}
	if errors.Is(err, repository.ErrEmailTaken) {
		return echo.NewHTTPError(http.StatusConflict, "email already taken")
	}
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, u)
}

func (h *UserHandler) DeleteMe(c *echo.Context) error {
	err := h.svc.Delete(c.Request().Context(), middleware.UserID(c))
	if errors.Is(err, repository.ErrUserNotFound) {
		return echo.NewHTTPError(http.StatusNotFound, "user not found")
	}
	if err != nil {
		return err
	}
	return c.NoContent(http.StatusNoContent)
}
