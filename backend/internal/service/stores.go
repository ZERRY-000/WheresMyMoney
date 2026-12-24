package service

import (
	"context"
	"time"

	"github.com/google/uuid"

	"wheresmymoney/internal/model"
)

// The stores are what the services need from the database. The repositories implement them;
// they are interfaces so handlers and services can be tested without a database (a failing
// one, for example). GoogleUserStore in auth_google.go is the one for Google login.

// UserStore is the part of repository.UserRepository that UserService uses.
type UserStore interface {
	GetByID(ctx context.Context, id uuid.UUID) (model.User, error)
	TokenVersion(ctx context.Context, id uuid.UUID) (version int, active bool, err error)
	GetByEmail(ctx context.Context, email string) (model.User, error)
	PasswordHash(ctx context.Context, id uuid.UUID) (string, error)
	SetPassword(ctx context.Context, id uuid.UUID, passwordHash string) (model.User, error)
	Create(ctx context.Context, username, email, passwordHash string) (model.User, error)
	Update(ctx context.Context, id uuid.UUID, username, email *string) (model.User, error)
	Delete(ctx context.Context, id uuid.UUID) error
}

// LoginThrottleStore counts login attempts per email (repository.LoginThrottleRepository).
type LoginThrottleStore interface {
	Attempt(ctx context.Context, email string, window time.Duration) (int, time.Duration, error)
	Clear(ctx context.Context, email string) error
}

// NotebookStore is repository.NotebookRepository.
type NotebookStore interface {
	List(ctx context.Context, userID uuid.UUID) ([]model.Notebook, error)
	GetByID(ctx context.Context, userID uuid.UUID, id uuid.UUID) (model.Notebook, error)
	Create(ctx context.Context, userID uuid.UUID, name string) (model.Notebook, error)
	Update(ctx context.Context, userID uuid.UUID, id uuid.UUID, name string) (model.Notebook, error)
	Delete(ctx context.Context, userID uuid.UUID, id uuid.UUID) error
}

// CategoryStore is repository.CategoryRepository.
type CategoryStore interface {
	List(ctx context.Context, userID uuid.UUID, typ string) ([]model.Category, error)
	GetByID(ctx context.Context, userID uuid.UUID, id uuid.UUID) (model.Category, error)
	Create(ctx context.Context, userID uuid.UUID, name, typ, color string) (model.Category, error)
	Update(ctx context.Context, userID uuid.UUID, id uuid.UUID, name, color string) (model.Category, error)
	Delete(ctx context.Context, userID uuid.UUID, id uuid.UUID) error
}

// TransactionStore is repository.TransactionRepository.
type TransactionStore interface {
	Search(ctx context.Context, userID uuid.UUID, f model.TransactionFilter) ([]model.Transaction, error)
	Export(ctx context.Context, userID uuid.UUID, f model.TransactionFilter) ([]model.TransactionExportRow, error)
	Summary(ctx context.Context, userID uuid.UUID, f model.TransactionFilter) (model.TransactionSummary, error)
	ByCategory(ctx context.Context, userID uuid.UUID, f model.TransactionFilter) ([]model.CategoryTotal, error)
	ByPeriod(ctx context.Context, userID uuid.UUID, f model.TransactionFilter, unit string) ([]model.PeriodTotal, error)
	GetByID(ctx context.Context, userID uuid.UUID, id uuid.UUID) (model.Transaction, error)
	Create(ctx context.Context, notebookID uuid.UUID, source string, in model.TransactionInput) (model.Transaction, error)
	CreateBatch(ctx context.Context, notebookID uuid.UUID, source string, ins []model.TransactionInput) ([]model.Transaction, error)
	Update(ctx context.Context, userID uuid.UUID, id uuid.UUID, in model.TransactionInput) (model.Transaction, error)
	ActiveIDs(ctx context.Context, userID uuid.UUID, ids []uuid.UUID) (map[uuid.UUID]bool, error)
	ApplyChanges(ctx context.Context, userID uuid.UUID, ch model.TransactionChanges) (model.TransactionChangesResult, error)
	Delete(ctx context.Context, userID uuid.UUID, id uuid.UUID) error
}
