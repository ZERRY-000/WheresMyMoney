package router

import (
	"net/http"

	"wheresmymoney/internal/handler"
	appmw "wheresmymoney/internal/middleware"

	"github.com/labstack/echo/v5"
	"github.com/labstack/echo/v5/middleware"
)

func NewServer(h *handler.UserHandler, auth *handler.AuthHandler, nb *handler.NotebookHandler, cat *handler.CategoryHandler, tx *handler.TransactionHandler, users appmw.UserChecker, jwtSecret string, corsOrigins []string) *echo.Echo {
	e := echo.New()
	e.Use(middleware.RequestLogger())
	e.Use(middleware.Recover())
	// every endpoint takes small JSON, so a bigger body gets 413 before it's read.
	// A future file upload route: skip it here (BodyLimitWithConfig + Skipper) and give
	// that route its own larger BodyLimit, so the rest stay at 64 KB.
	e.Use(middleware.BodyLimit(64 * 1024))
	// before the JWT groups, so a preflight (OPTIONS, no token) gets 204 instead of 401,
	// and error responses like 401 still carry the CORS headers the browser needs to read them
	e.Use(middleware.CORSWithConfig(middleware.CORSConfig{
		AllowOrigins:     corsOrigins,
		AllowMethods:     []string{http.MethodGet, http.MethodPost, http.MethodPut, http.MethodDelete},
		AllowHeaders:     []string{echo.HeaderAuthorization, echo.HeaderContentType},
		ExposeHeaders:    []string{echo.HeaderContentDisposition}, // export filename
		AllowCredentials: true,                                    // the token is a cookie; the frontend fetches with credentials: "include"
		MaxAge:           600,                                     // seconds the browser may cache a preflight
	}))
	// CSRF guard for the cookie: writes from other origins get 403 (login included)
	e.Use(appmw.SameOriginWrites(corsOrigins))

	// brute-force guard: register and login share one quota of 10 per minute per IP (429 past it).
	// RealIP is the connection's RemoteAddr, so X-Forwarded-For can't fake it; behind a reverse
	// proxy, set e.IPExtractor or every client counts as the proxy's IP.
	authLimit := middleware.RateLimiter(middleware.NewRateLimiterMemoryStoreWithConfig(
		middleware.RateLimiterMemoryStoreConfig{Rate: 10.0 / 60, Burst: 10}, // Rate is per second
	))
	e.POST("/auth/register", auth.Register, authLimit)
	e.POST("/auth/login", auth.Login, authLimit)
	e.POST("/auth/logout", auth.Logout)

	// routes below require a valid token of a user that still exists; the user id comes from it
	requireAuth := appmw.JWT(jwtSecret, users)
	me := e.Group("/users/me", requireAuth)
	me.GET("", h.GetMe)
	me.PUT("", h.UpdateMe)
	me.DELETE("", h.DeleteMe)

	notebooks := e.Group("/notebooks", requireAuth)
	notebooks.GET("", nb.List)
	notebooks.POST("", nb.Create)
	notebooks.GET("/:id", nb.Get)
	notebooks.PUT("/:id", nb.Update)
	notebooks.DELETE("/:id", nb.Delete)
	notebooks.POST("/:id/transactions", tx.Create)

	categories := e.Group("/categories", requireAuth)
	categories.GET("", cat.List)
	categories.POST("", cat.Create)
	categories.GET("/:id", cat.Get)
	categories.PUT("/:id", cat.Update)
	categories.DELETE("/:id", cat.Delete)

	transactions := e.Group("/transactions", requireAuth)
	transactions.GET("", tx.List)            // ?notebook_id=&type=&category_id=&from=&to=&limit=&cursor=
	transactions.GET("/summary", tx.Summary) // same filters as above, without limit and cursor
	transactions.GET("/export", tx.Export)   // same filters as summary, plus format=csv|xlsx
	transactions.GET("/:id", tx.Get)
	transactions.PUT("/:id", tx.Update)
	transactions.DELETE("/:id", tx.Delete)
	return e
}
