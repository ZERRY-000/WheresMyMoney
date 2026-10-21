package repository

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"wheresmymoney/internal/model"
)

var ErrTransactionNotFound = errors.New("transaction not found")

// prefixed with the t alias because most queries join notebooks
const transactionColumns = `t.id, t.notebook_id, t.category_id, t.type, t.topic, t.detail, t.amount, t.occurred_at, t.source, t.is_delete, t.created_at, t.updated_at`

type TransactionRepository struct {
	db *pgxpool.Pool
}

func NewTransactionRepository(db *pgxpool.Pool) *TransactionRepository {
	return &TransactionRepository{db: db}
}

func scanTransaction(row pgx.Row) (model.Transaction, error) {
	var t model.Transaction
	err := row.Scan(&t.ID, &t.NotebookID, &t.CategoryID, &t.Type, &t.Topic, &t.Detail, &t.Amount,
		&t.OccurredAt, &t.Source, &t.IsDelete, &t.CreatedAt, &t.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return model.Transaction{}, ErrTransactionNotFound
	}
	return t, err
}

// Transactions have no user_id of their own: every query joins notebooks and
// filters by its user_id, so a transaction in someone else's (or a deleted)
// notebook looks the same as a missing one.

func (r *TransactionRepository) List(ctx context.Context, userID uuid.UUID, notebookID uuid.UUID) ([]model.Transaction, error) {
	rows, err := r.db.Query(ctx,
		`SELECT `+transactionColumns+` FROM transactions t JOIN notebooks n ON n.id = t.notebook_id
		WHERE t.notebook_id = $1 AND n.user_id = $2 AND n.is_delete = FALSE AND t.is_delete = FALSE
		ORDER BY t.occurred_at DESC, t.id DESC`,
		notebookID, userID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	transactions := []model.Transaction{} // non-nil so an empty list encodes as []
	for rows.Next() {
		t, err := scanTransaction(rows)
		if err != nil {
			return nil, err
		}
		transactions = append(transactions, t)
	}
	return transactions, rows.Err()
}

func (r *TransactionRepository) GetByID(ctx context.Context, userID uuid.UUID, id uuid.UUID) (model.Transaction, error) {
	return scanTransaction(r.db.QueryRow(ctx,
		`SELECT `+transactionColumns+` FROM transactions t JOIN notebooks n ON n.id = t.notebook_id
		WHERE t.id = $1 AND n.user_id = $2 AND n.is_delete = FALSE AND t.is_delete = FALSE`,
		id, userID,
	))
}

// Create inserts a transaction. The caller must have checked that the notebook
// (and category, if any) belong to the user.
func (r *TransactionRepository) Create(ctx context.Context, notebookID uuid.UUID, source string, in model.TransactionInput) (model.Transaction, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return model.Transaction{}, err
	}
	return scanTransaction(r.db.QueryRow(ctx,
		`INSERT INTO transactions AS t (id, notebook_id, category_id, type, topic, detail, amount, occurred_at, source)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING `+transactionColumns,
		id, notebookID, in.CategoryID, in.Type, in.Topic, in.Detail, in.Amount, in.OccurredAt, source,
	))
}

// Update replaces the user-set fields. The caller must have checked the category, if any.
func (r *TransactionRepository) Update(ctx context.Context, userID uuid.UUID, id uuid.UUID, in model.TransactionInput) (model.Transaction, error) {
	return scanTransaction(r.db.QueryRow(ctx,
		`UPDATE transactions t
		SET category_id = $1, type = $2, topic = $3, detail = $4, amount = $5, occurred_at = $6, updated_at = now()
		FROM notebooks n
		WHERE n.id = t.notebook_id AND t.id = $7 AND n.user_id = $8 AND n.is_delete = FALSE AND t.is_delete = FALSE
		RETURNING `+transactionColumns,
		in.CategoryID, in.Type, in.Topic, in.Detail, in.Amount, in.OccurredAt, id, userID,
	))
}

// Delete soft-deletes a transaction by setting is_delete = TRUE.
func (r *TransactionRepository) Delete(ctx context.Context, userID uuid.UUID, id uuid.UUID) error {
	tag, err := r.db.Exec(ctx,
		`UPDATE transactions t SET is_delete = TRUE, updated_at = now()
		FROM notebooks n
		WHERE n.id = t.notebook_id AND t.id = $1 AND n.user_id = $2 AND n.is_delete = FALSE AND t.is_delete = FALSE`,
		id, userID,
	)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 { // no such transaction for this user, or already deleted
		return ErrTransactionNotFound
	}
	return nil
}
