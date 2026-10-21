package router

import (
	"wheresmymoney/internal/handler"
	appmw "wheresmymoney/internal/middleware"

	"github.com/labstack/echo/v5"
	"github.com/labstack/echo/v5/middleware"
)

func NewServer(h *handler.UserHandler, auth *handler.AuthHandler, nb *handler.NotebookHandler, jwtSecret string) *echo.Echo {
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

	notebooks := e.Group("/notebooks", appmw.JWT(jwtSecret))
	notebooks.GET("", nb.List)
	notebooks.POST("", nb.Create)
	notebooks.GET("/:id", nb.Get)
	notebooks.PUT("/:id", nb.Update)
	notebooks.DELETE("/:id", nb.Delete)
	return e
}
