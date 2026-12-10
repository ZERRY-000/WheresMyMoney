package router

import (
	"context"
	"log/slog"
	"net"
	"net/http"
	"strings"

	"wheresmymoney/internal/handler"
	appmw "wheresmymoney/internal/middleware"

	"github.com/labstack/echo/v5"
	"github.com/labstack/echo/v5/middleware"
)

const (
	bodyLimit      = 64 * 1024  // bytes, every route but the batch one
	batchBodyLimit = 512 * 1024 // bytes, POST /notebooks/:id/transactions/batch
	batchPath      = "/notebooks/:id/transactions/batch"
	changesPath    = "/transactions/changes"
)

// originSecret is ORIGIN_SECRET: empty when the API is reached directly (local, CI), set when
// it runs behind Vercel (Lambda).
func NewServer(h *handler.UserHandler, auth *handler.AuthHandler, nb *handler.NotebookHandler, cat *handler.CategoryHandler, tx *handler.TransactionHandler, users appmw.UserChecker, jwtSecret string, corsOrigins []string, originSecret string) *echo.Echo {
	e := echo.New()
	// c.RealIP() (rate limit, request log) is the connection's address by default, which a
	// client can't fake. Behind Vercel that's 127.0.0.1 for everyone (the Lambda Web Adapter
	// forwards from inside the sandbox), so read the X-Real-IP header Vercel sets instead,
	// trusting any address in it (Echo's default only trusts private ones). That's safe only
	// because RequireOriginSecret below refuses every request that didn't come through Vercel.
	if originSecret != "" {
		e.IPExtractor = echo.ExtractIPFromRealIPHeader(
			echo.TrustIPRange(&net.IPNet{IP: net.IPv4zero, Mask: net.CIDRMask(0, 32)}),
			echo.TrustIPRange(&net.IPNet{IP: net.IPv6zero, Mask: net.CIDRMask(0, 128)}),
		)
	}
	e.Use(middleware.RequestLogger())
	// TEMPORARY: logs the raw client-IP headers Vercel forwards, to find one a visitor can't
	// fake (a visitor-sent X-Real-IP sometimes got through). Removed by the fix that uses it.
	// X-Origin-Secret and every other header are left out on purpose.
	e.Use(func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			h := c.Request().Header
			c.Logger().LogAttrs(context.Background(), slog.LevelInfo, "IP_HEADERS",
				slog.String("uri", c.Request().RequestURI),
				slog.String("remote_addr", c.Request().RemoteAddr),
				slog.String("x_forwarded_for", strings.Join(h.Values(echo.HeaderXForwardedFor), " | ")),
				slog.String("x_real_ip", strings.Join(h.Values(echo.HeaderXRealIP), " | ")),
				slog.String("x_vercel_forwarded_for", strings.Join(h.Values("X-Vercel-Forwarded-For"), " | ")),
			)
			return next(c)
		}
	})
	e.Use(middleware.Recover())
	// before everything else, so a request that skipped Vercel gets 403 and nothing more
	e.Use(appmw.RequireOriginSecret(originSecret))
	// every endpoint takes small JSON, so a bigger body gets 413 before it's read.
	// The two batch routes are skipped here and get their own larger limit below, so the rest
	// stay at 64 KB (a future file upload route would do the same).
	e.Use(middleware.BodyLimitWithConfig(middleware.BodyLimitConfig{
		LimitBytes: bodyLimit,
		Skipper:    func(c *echo.Context) bool { return c.Path() == batchPath || c.Path() == changesPath },
	}))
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

	// health check for the Lambda Web Adapter (AWS_LWA_READINESS_CHECK_PATH) and the deploy
	// smoke test. It answers as soon as the server is up and never touches the DB, so a
	// sleeping Neon database neither slows a cold start nor stops Lambda from starting.
	e.GET("/healthz", func(c *echo.Context) error { return c.String(http.StatusOK, "ok") })

	// brute-force guard: register and login share one quota of 10 per minute per IP (429 past it).
	// The IP is c.RealIP(): see e.IPExtractor at the top. The quota lives in this process's
	// memory, so on Lambda each instance counts on its own.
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
	me.PUT("/password", h.ChangePassword) // tokens issued before the change stay valid until they expire

	notebooks := e.Group("/notebooks", requireAuth)
	notebooks.GET("", nb.List)
	notebooks.POST("", nb.Create)
	notebooks.GET("/:id", nb.Get)
	notebooks.PUT("/:id", nb.Update)
	notebooks.DELETE("/:id", nb.Delete)
	notebooks.POST("/:id/transactions", tx.Create)
	// up to 100 items, each up to ~3.5 KB of JSON, so 512 KB. It runs after the group's
	// JWT, so only a logged-in user can send a body this big.
	notebooks.POST("/:id/transactions/batch", tx.CreateBatch, middleware.BodyLimit(batchBodyLimit))

	categories := e.Group("/categories", requireAuth)
	categories.GET("", cat.List)
	categories.POST("", cat.Create)
	categories.GET("/:id", cat.Get)
	categories.PUT("/:id", cat.Update)
	categories.DELETE("/:id", cat.Delete)

	transactions := e.Group("/transactions", requireAuth)
	transactions.GET("", tx.List) // ?notebook_id=&type=&category_id=&from=&to=&limit=&cursor= (ids repeatable)
	// creates + updates + deletes in one DB transaction, up to 100 items: same limit as batch
	transactions.POST("/changes", tx.ApplyChanges, middleware.BodyLimit(batchBodyLimit))
	transactions.GET("/summary", tx.Summary) // same filters as above, without limit and cursor
	transactions.GET("/export", tx.Export)   // same filters as summary, plus format=csv|xlsx
	transactions.GET("/:id", tx.Get)
	transactions.PUT("/:id", tx.Update)
	transactions.DELETE("/:id", tx.Delete)
	return e
}
