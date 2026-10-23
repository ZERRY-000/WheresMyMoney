package router

import (
	"wheresmymoney/internal/handler"
	appmw "wheresmymoney/internal/middleware"

	"github.com/labstack/echo/v5"
	"github.com/labstack/echo/v5/middleware"
)

func NewServer(h *handler.UserHandler, auth *handler.AuthHandler, nb *handler.NotebookHandler, cat *handler.CategoryHandler, tx *handler.TransactionHandler, jwtSecret string) *echo.Echo {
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
	notebooks.POST("/:id/transactions", tx.Create)

	categories := e.Group("/categories", appmw.JWT(jwtSecret))
	categories.GET("", cat.List)
	categories.POST("", cat.Create)
	categories.GET("/:id", cat.Get)
	categories.PUT("/:id", cat.Update)
	categories.DELETE("/:id", cat.Delete)

	transactions := e.Group("/transactions", appmw.JWT(jwtSecret))
	transactions.GET("", tx.List)            // ?notebook_id=&type=&category_id=&from=&to=&limit=&cursor=
	transactions.GET("/summary", tx.Summary) // same filters as above, without limit and cursor
	transactions.GET("/export", tx.Export)   // same filters as summary, plus format=csv|xlsx
	transactions.GET("/:id", tx.Get)
	transactions.PUT("/:id", tx.Update)
	transactions.DELETE("/:id", tx.Delete)
	return e
}
