package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/labstack/echo/v5"

	"wheresmymoney/config"
	"wheresmymoney/internal/handler"
	"wheresmymoney/internal/repository"
	"wheresmymoney/internal/router"
	"wheresmymoney/internal/service"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		slog.Error("failed to load config", "error", err)
		return
	}

	// Ctrl+C or SIGTERM (docker stop) cancels ctx; Start then stops taking new connections and
	// waits for in-flight requests, and the deferred pool.Close runs on the way out
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// connect to postgres
	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		slog.Error("failed to create db pool", "error", err)
		return
	}
	defer pool.Close()
	if err := pool.Ping(ctx); err != nil {
		slog.Error("failed to connect to db", "error", err)
		return
	}

	repo := repository.NewUserRepository(pool)
	svc := service.NewUserService(repo)
	h := handler.NewUserHandler(svc)
	authSvc := service.NewAuthService(svc, repository.NewLoginThrottleRepository(pool), cfg.JWTSecret)
	authH := handler.NewAuthHandler(authSvc, cfg.CookieSecure)
	nbRepo := repository.NewNotebookRepository(pool)
	catRepo := repository.NewCategoryRepository(pool)
	nbH := handler.NewNotebookHandler(service.NewNotebookService(nbRepo))
	catH := handler.NewCategoryHandler(service.NewCategoryService(catRepo))
	txH := handler.NewTransactionHandler(service.NewTransactionService(repository.NewTransactionRepository(pool), nbRepo, catRepo))
	// Read with AI only when a Gemini API key is configured (not in CI or e2e)
	if cfg.GeminiAPIKey != "" {
		txH.WithExtractor(service.NewGemini(cfg.GeminiAPIKey, cfg.GeminiModel))
	}
	// Sign in with Google only when a Google OAuth client is configured (not in CI or e2e)
	var googleH *handler.GoogleAuthHandler
	if cfg.GoogleClientID != "" {
		googleH = handler.NewGoogleAuthHandler(
			service.NewGoogleOIDC(cfg.GoogleClientID, cfg.GoogleClientSecret, cfg.GoogleRedirectURL),
			service.NewGoogleAuthService(repo, authSvc), authH, cfg.JWTSecret)
	}
	e := router.NewServer(h, authH, nbH, catH, txH, svc, cfg.JWTSecret, cfg.CORSOrigins, cfg.OriginSecret, googleH)

	// Start server. Without timeouts a slow client (e.g. slowloris sending headers a byte at a time)
	// holds a connection open forever.
	sc := echo.StartConfig{
		Address:         ":" + cfg.Port,
		GracefulTimeout: 30 * time.Second, // same as WriteTimeout, so a running export can finish
		BeforeServeFunc: func(s *http.Server) error {
			s.ReadHeaderTimeout = 5 * time.Second
			s.ReadTimeout = 10 * time.Second
			s.WriteTimeout = 30 * time.Second // room for a large xlsx export
			s.IdleTimeout = 60 * time.Second  // keep-alive between requests
			return nil
		},
	}
	if err := sc.Start(ctx, e); err != nil {
		e.Logger.Error("failed to start server", "error", err)
		return
	}
	e.Logger.Info("server stopped")
}
