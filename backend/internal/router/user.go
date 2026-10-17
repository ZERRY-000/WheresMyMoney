package router

import (
	"expense-tracker/internal/handler"
	appmw "expense-tracker/internal/middleware"

	"github.com/labstack/echo/v5"
	"github.com/labstack/echo/v5/middleware"
)

func NewServer(h *handler.UserHandler, auth *handler.AuthHandler, jwtSecret string) *echo.Echo {
	e := echo.New()
	e.Use(middleware.RequestLogger())
	e.Use(middleware.Recover())

	e.POST("/auth/register", auth.Register)
	e.POST("/auth/login", auth.Login)

	// routes below require a valid token; the user id comes from it
	me := e.Group("/users/me", appmw.JWT(jwtSecret))
	me.GET("", h.GetMe)
	me.PUT("", h.UpdateMe)
	me.DELETE("", h.DeleteMe)
	return e
}
