package main

import (
	"context"
	"log/slog"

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

	// connect to postgres
	pool, err := pgxpool.New(context.Background(), cfg.DatabaseURL)
	if err != nil {
		slog.Error("failed to create db pool", "error", err)
		return
	}
	defer pool.Close()
	if err := pool.Ping(context.Background()); err != nil {
		slog.Error("failed to connect to db", "error", err)
		return
	}

	repo := repository.NewUserRepository(pool)
	svc := service.NewUserService(repo)
	h := handler.NewUserHandler(svc)
	authSvc := service.NewAuthService(svc, cfg.JWTSecret)
	authH := handler.NewAuthHandler(authSvc, cfg.CookieSecure)
	nbRepo := repository.NewNotebookRepository(pool)
	catRepo := repository.NewCategoryRepository(pool)
	nbH := handler.NewNotebookHandler(service.NewNotebookService(nbRepo))
	catH := handler.NewCategoryHandler(service.NewCategoryService(catRepo))
	txH := handler.NewTransactionHandler(service.NewTransactionService(repository.NewTransactionRepository(pool), nbRepo, catRepo))
	e := router.NewServer(h, authH, nbH, catH, txH, cfg.JWTSecret, cfg.CORSOrigins)

	// Start server
	sc := echo.StartConfig{Address: ":" + cfg.Port}
	if err := sc.Start(context.Background(), e); err != nil {
		e.Logger.Error("failed to start server", "error", err)
	}
}
