package repository

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"wheresmymoney/internal/model"
)

var ErrNotebookNotFound = errors.New("notebook not found")

const notebookColumns = `id, user_id, name, is_delete, created_at, updated_at`

type NotebookRepository struct {
	db *pgxpool.Pool
}

func NewNotebookRepository(db *pgxpool.Pool) *NotebookRepository {
	return &NotebookRepository{db: db}
}

func scanNotebook(row pgx.Row) (model.Notebook, error) {
	var n model.Notebook
	err := row.Scan(&n.ID, &n.UserID, &n.Name, &n.IsDelete, &n.CreatedAt, &n.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return model.Notebook{}, ErrNotebookNotFound
	}
	return n, err
}

// All queries filter by user_id, so a user only ever sees their own notebooks;
// someone else's notebook looks the same as a missing one.

func (r *NotebookRepository) List(ctx context.Context, userID uuid.UUID) ([]model.Notebook, error) {
	rows, err := r.db.Query(ctx,
		`SELECT `+notebookColumns+` FROM notebooks WHERE user_id = $1 AND is_delete = FALSE ORDER BY id`, userID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	notebooks := []model.Notebook{} // non-nil so an empty list encodes as []
	for rows.Next() {
		n, err := scanNotebook(rows)
		if err != nil {
			return nil, err
		}
		notebooks = append(notebooks, n)
	}
	return notebooks, rows.Err()
}

func (r *NotebookRepository) GetByID(ctx context.Context, userID uuid.UUID, id uuid.UUID) (model.Notebook, error) {
	return scanNotebook(r.db.QueryRow(ctx,
		`SELECT `+notebookColumns+` FROM notebooks WHERE id = $1 AND user_id = $2 AND is_delete = FALSE`, id, userID,
	))
}

func (r *NotebookRepository) Create(ctx context.Context, userID uuid.UUID, name string) (model.Notebook, error) {
	// v7 is time-ordered, so ORDER BY id still lists notebooks in creation order
	id, err := uuid.NewV7()
	if err != nil {
		return model.Notebook{}, err
	}
	return scanNotebook(r.db.QueryRow(ctx,
		`INSERT INTO notebooks (id, user_id, name) VALUES ($1, $2, $3) RETURNING `+notebookColumns, id, userID, name,
	))
}

func (r *NotebookRepository) Update(ctx context.Context, userID uuid.UUID, id uuid.UUID, name string) (model.Notebook, error) {
	return scanNotebook(r.db.QueryRow(ctx,
		`UPDATE notebooks SET name = $1, updated_at = now() WHERE id = $2 AND user_id = $3 AND is_delete = FALSE RETURNING `+notebookColumns,
		name, id, userID,
	))
}

// Delete soft-deletes a notebook by setting is_delete = TRUE.
func (r *NotebookRepository) Delete(ctx context.Context, userID uuid.UUID, id uuid.UUID) error {
	tag, err := r.db.Exec(ctx,
		`UPDATE notebooks SET is_delete = TRUE, updated_at = now() WHERE id = $1 AND user_id = $2 AND is_delete = FALSE`, id, userID,
	)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 { // no such notebook for this user, or already deleted
		return ErrNotebookNotFound
	}
	return nil
}
