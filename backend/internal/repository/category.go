package repository

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"wheresmymoney/internal/model"
)

var (
	ErrCategoryNotFound  = errors.New("category not found")
	ErrCategoryNameTaken = errors.New("category name already taken")
)

const categoryColumns = `id, user_id, name, type, color, is_delete, created_at`

type CategoryRepository struct {
	db *pgxpool.Pool
}

func NewCategoryRepository(db *pgxpool.Pool) *CategoryRepository {
	return &CategoryRepository{db: db}
}

func scanCategory(row pgx.Row) (model.Category, error) {
	var c model.Category
	err := row.Scan(&c.ID, &c.UserID, &c.Name, &c.Type, &c.Color, &c.IsDelete, &c.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return model.Category{}, ErrCategoryNotFound
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" { // unique_violation on (user_id, type, name)
		return model.Category{}, ErrCategoryNameTaken
	}
	return c, err
}

// All queries filter by user_id, so a user only ever sees their own categories;
// someone else's category looks the same as a missing one.

// List returns the user's categories; typ filters by type when it is not empty.
func (r *CategoryRepository) List(ctx context.Context, userID uuid.UUID, typ string) ([]model.Category, error) {
	rows, err := r.db.Query(ctx,
		`SELECT `+categoryColumns+` FROM categories WHERE user_id = $1 AND ($2 = '' OR type = $2) AND is_delete = FALSE ORDER BY id`,
		userID, typ,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	categories := []model.Category{} // non-nil so an empty list encodes as []
	for rows.Next() {
		c, err := scanCategory(rows)
		if err != nil {
			return nil, err
		}
		categories = append(categories, c)
	}
	return categories, rows.Err()
}

func (r *CategoryRepository) GetByID(ctx context.Context, userID uuid.UUID, id uuid.UUID) (model.Category, error) {
	return scanCategory(r.db.QueryRow(ctx,
		`SELECT `+categoryColumns+` FROM categories WHERE id = $1 AND user_id = $2 AND is_delete = FALSE`, id, userID,
	))
}

func (r *CategoryRepository) Create(ctx context.Context, userID uuid.UUID, name, typ, color string) (model.Category, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return model.Category{}, err
	}
	return scanCategory(r.db.QueryRow(ctx,
		`INSERT INTO categories (id, user_id, name, type, color) VALUES ($1, $2, $3, $4, $5) RETURNING `+categoryColumns,
		id, userID, name, typ, color,
	))
}

// Update sets a category's name and color. The type can't change, because the category's
// transactions must keep the same type as it.
func (r *CategoryRepository) Update(ctx context.Context, userID uuid.UUID, id uuid.UUID, name, color string) (model.Category, error) {
	return scanCategory(r.db.QueryRow(ctx,
		`UPDATE categories SET name = $1, color = $2 WHERE id = $3 AND user_id = $4 AND is_delete = FALSE RETURNING `+categoryColumns,
		name, color, id, userID,
	))
}

// Delete soft-deletes a category (is_delete = TRUE) and, in the same DB transaction,
// clears it from the user's active transactions (category_id = NULL), so they become
// uncategorized instead of pointing at a category the app no longer lists. Both happen or
// neither does.
func (r *CategoryRepository) Delete(ctx context.Context, userID uuid.UUID, id uuid.UUID) error {
	return pgx.BeginFunc(ctx, r.db, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx,
			`UPDATE categories SET is_delete = TRUE WHERE id = $1 AND user_id = $2 AND is_delete = FALSE`, id, userID,
		)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 { // no such category for this user, or already deleted
			return ErrCategoryNotFound // BeginFunc rolls back
		}
		// ownership through notebooks, like every transaction query
		_, err = tx.Exec(ctx,
			`UPDATE transactions t SET category_id = NULL, updated_at = now()
			FROM notebooks n
			WHERE t.notebook_id = n.id AND n.user_id = $2 AND t.category_id = $1 AND t.is_delete = FALSE`,
			id, userID,
		)
		return err
	})
}
