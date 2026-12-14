package router

import (
	"net/http"

	"wheresmymoney/internal/handler"
	appmw "wheresmymoney/internal/middleware"

	"github.com/labstack/echo/v5"
	"github.com/labstack/echo/v5/middleware"
)

const (
	bodyLimit      = 64 * 1024       // bytes, every route but the batch ones
	batchBodyLimit = 2 * 1024 * 1024 // bytes, POST /notebooks/:id/transactions/batch and /transactions/changes
	batchPath      = "/notebooks/:id/transactions/batch"
	changesPath    = "/transactions/changes"
	// a 1 MB file (handler maxImportBytes) plus the multipart headers around it
	importBodyLimit = 1024*1024 + 16*1024
	importPath      = "/notebooks/:id/transactions/import"
	// a 4 MB picture or PDF (handler maxExtractBytes), a note and the multipart headers
	extractBodyLimit = 4*1024*1024 + 64*1024
	extractPath      = "/notebooks/:id/transactions/extract"
	extractRateLimit = 10 // AI reads per minute per user, so one user can't spend the free quota
	authRateLimit    = 60 // register + login per minute, shared (see the auth routes)
)

// originSecret is ORIGIN_SECRET: empty when the API is reached directly (local, CI), set when
// it runs behind Vercel (Lambda). google is nil when GOOGLE_CLIENT_ID isn't set: no Google routes.
func NewServer(h *handler.UserHandler, auth *handler.AuthHandler, nb *handler.NotebookHandler, cat *handler.CategoryHandler, tx *handler.TransactionHandler, users appmw.UserChecker, jwtSecret string, corsOrigins []string, originSecret string, google *handler.GoogleAuthHandler) *echo.Echo {
	e := echo.New()
	// No e.IPExtractor on purpose: c.RealIP() (rate limit, request log) is the connection's
	// address, which a client can't fake. Behind Vercel that's 127.0.0.1 for everyone (the
	// Lambda Web Adapter forwards from inside the sandbox). X-Real-IP, X-Forwarded-For and
	// X-Vercel-Forwarded-For are not used: measured in production, a value the visitor sent in
	// any of them sometimes reached the API unchanged, even with Vercel told to delete them.
	e.Use(middleware.RequestLogger())
	e.Use(middleware.Recover())
	// before everything else, so a request sent straight to the Lambda Function URL (skipping
	// Vercel) gets 403 and nothing more
	e.Use(appmw.RequireOriginSecret(originSecret))
	// every endpoint takes small JSON, so a bigger body gets 413 before it's read.
	// The two batch routes and the file upload are skipped here and get their own larger
	// limit below, so the rest stay at 64 KB.
	e.Use(middleware.BodyLimitWithConfig(middleware.BodyLimitConfig{
		LimitBytes: bodyLimit,
		Skipper: func(c *echo.Context) bool {
			return c.Path() == batchPath || c.Path() == changesPath || c.Path() == importPath || c.Path() == extractPath
		},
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

	// brute-force guard: register and login share one quota of authRateLimit per minute per IP
	// (429 past it). The IP is c.RealIP() (see the top): on Lambda every visitor shares this one
	// quota. Behind Vercel the per-visitor limit is the Vercel Firewall rule auth-rate-limit
	// (10 per minute per IP, counted where the visitor's real IP is known); this one is the
	// backstop for attempts from many IPs, so bcrypt can't eat the CPU. It lives in this
	// process's memory, so each Lambda instance counts on its own.
	authLimit := middleware.RateLimiter(middleware.NewRateLimiterMemoryStoreWithConfig(
		middleware.RateLimiterMemoryStoreConfig{Rate: authRateLimit / 60.0, Burst: authRateLimit}, // Rate is per second
	))
	e.POST("/auth/register", auth.Register, authLimit)
	e.POST("/auth/login", auth.Login, authLimit)
	e.POST("/auth/logout", auth.Logout)

	// routes below require a valid token of a user that still exists; the user id comes from it
	requireAuth := appmw.JWT(jwtSecret, users)

	// Sign in with Google. GETs, because the browser navigates to them (a link, then Google's
	// redirect), so SameOriginWrites doesn't apply; the state in the oauth_google cookie is
	// their CSRF guard. login and callback share the auth quota (callback calls Google).
	if google != nil {
		e.GET("/auth/google/login", google.Login, authLimit)
		e.GET("/auth/google/callback", google.Callback, authLimit)
		e.GET("/auth/google/link", google.Link, requireAuth) // link to the logged-in user
	}
	me := e.Group("/users/me", requireAuth)
	me.GET("", h.GetMe)
	me.PUT("", h.UpdateMe)
	me.DELETE("", h.DeleteMe)
	me.PUT("/password", auth.ChangePassword) // logs out the tokens issued before; answers a new one

	notebooks := e.Group("/notebooks", requireAuth)
	notebooks.GET("", nb.List)
	notebooks.POST("", nb.Create)
	notebooks.GET("/:id", nb.Get)
	notebooks.PUT("/:id", nb.Update)
	notebooks.DELETE("/:id", nb.Delete)
	notebooks.POST("/:id/transactions", tx.Create)
	// up to 500 items, each up to ~3.5 KB of JSON, so 2 MB (under Vercel's 4.5 MB). It runs
	// after the group's JWT, so only a logged-in user can send a body this big.
	notebooks.POST("/:id/transactions/batch", tx.CreateBatch, middleware.BodyLimit(batchBodyLimit))
	// a CSV or XLSX file (multipart field "file") read into rows; saves nothing
	notebooks.POST("/:id/transactions/import", tx.Import, middleware.BodyLimit(importBodyLimit))
	// a note and/or a picture or PDF (fields "text", "file") read into rows by an AI model;
	// saves nothing. Limited per user (429), after the JWT so the user id is known.
	extractLimit := middleware.RateLimiterWithConfig(middleware.RateLimiterConfig{
		Store: middleware.NewRateLimiterMemoryStoreWithConfig(
			middleware.RateLimiterMemoryStoreConfig{Rate: extractRateLimit / 60.0, Burst: extractRateLimit},
		),
		IdentifierExtractor: func(c *echo.Context) (string, error) { return appmw.UserID(c).String(), nil },
		DenyHandler: func(*echo.Context, string, error) error {
			return echo.NewHTTPError(http.StatusTooManyRequests, "too many reads; try again in a minute")
		},
	})
	notebooks.POST("/:id/transactions/extract", tx.Extract, middleware.BodyLimit(extractBodyLimit), extractLimit)

	categories := e.Group("/categories", requireAuth)
	categories.GET("", cat.List)
	categories.POST("", cat.Create)
	categories.GET("/:id", cat.Get)
	categories.PUT("/:id", cat.Update)
	categories.DELETE("/:id", cat.Delete)

	transactions := e.Group("/transactions", requireAuth)
	transactions.GET("", tx.List) // ?notebook_id=&type=&category_id=&from=&to=&limit=&cursor= (ids repeatable)
	// creates + updates + deletes in one DB transaction, up to 500 items: same limit as batch
	transactions.POST("/changes", tx.ApplyChanges, middleware.BodyLimit(batchBodyLimit))
	transactions.GET("/summary", tx.Summary)               // same filters as above, without limit and cursor
	transactions.GET("/summary/categories", tx.ByCategory) // same filters as summary
	transactions.GET("/summary/periods", tx.ByPeriod)      // same filters as summary, plus unit=day|month
	transactions.GET("/export", tx.Export)                 // same filters as summary, plus format=csv|xlsx
	transactions.GET("/:id", tx.Get)
	transactions.PUT("/:id", tx.Update)
	transactions.DELETE("/:id", tx.Delete)
	return e
}
