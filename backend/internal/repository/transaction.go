package repository

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"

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

// transactionWhere builds the WHERE conditions (joined with AND) and their arguments
// for the user's active transactions matching f. f.Limit is not used.
func transactionWhere(userID uuid.UUID, f model.TransactionFilter) (string, []any) {
	where := []string{"n.user_id = $1", "n.is_delete = FALSE", "t.is_delete = FALSE"}
	args := []any{userID}
	// add appends a condition whose %d placeholders get the next argument numbers
	add := func(cond string, values ...any) {
		nums := make([]any, len(values))
		for i, v := range values {
			args = append(args, v)
			nums[i] = len(args)
		}
		where = append(where, fmt.Sprintf(cond, nums...))
	}
	if len(f.NotebookIDs) > 0 {
		add("t.notebook_id = ANY($%d)", f.NotebookIDs)
	}
	if f.Type != "" {
		add("t.type = $%d", f.Type)
	}
	if len(f.CategoryIDs) > 0 {
		add("t.category_id = ANY($%d)", f.CategoryIDs)
	}
	if f.From != nil {
		add("t.occurred_at >= $%d", *f.From)
	}
	if f.To != nil {
		add("t.occurred_at < $%d", *f.To)
	}
	if f.After != nil {
		add("(t.occurred_at, t.id) < ($%d, $%d)", f.After.OccurredAt, f.After.ID)
	}
	return strings.Join(where, " AND "), args
}

// Search returns up to f.Limit of the user's transactions matching f, newest first
// (occurred_at DESC, id DESC, so rows with the same time keep a fixed order and
// keyset paging with f.After never skips or repeats one).
func (r *TransactionRepository) Search(ctx context.Context, userID uuid.UUID, f model.TransactionFilter) ([]model.Transaction, error) {
	where, args := transactionWhere(userID, f)
	args = append(args, f.Limit)

	rows, err := r.db.Query(ctx,
		`SELECT `+transactionColumns+` FROM transactions t JOIN notebooks n ON n.id = t.notebook_id
		WHERE `+where+`
		ORDER BY t.occurred_at DESC, t.id DESC
		LIMIT $`+strconv.Itoa(len(args)),
		args...,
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

// Export returns every one of the user's transactions matching f (f.Limit is not used),
// in the same order as Search, with notebook and category names. A deleted category
// still shows its name, since the transaction still points to it.
func (r *TransactionRepository) Export(ctx context.Context, userID uuid.UUID, f model.TransactionFilter) ([]model.TransactionExportRow, error) {
	where, args := transactionWhere(userID, f)
	rows, err := r.db.Query(ctx,
		`SELECT `+transactionColumns+`, n.name, c.name
		FROM transactions t JOIN notebooks n ON n.id = t.notebook_id
		LEFT JOIN categories c ON c.id = t.category_id
		WHERE `+where+`
		ORDER BY t.occurred_at DESC, t.id DESC`,
		args...,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.TransactionExportRow{}
	for rows.Next() {
		var r model.TransactionExportRow
		t := &r.Transaction
		if err := rows.Scan(&t.ID, &t.NotebookID, &t.CategoryID, &t.Type, &t.Topic, &t.Detail, &t.Amount,
			&t.OccurredAt, &t.Source, &t.IsDelete, &t.CreatedAt, &t.UpdatedAt, &r.NotebookName, &r.CategoryName); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// Summary totals the user's transactions matching f (f.After and f.Limit are not used).
// SUM of a BIGINT is NUMERIC in Postgres, so it is cast back to BIGINT for int64.
func (r *TransactionRepository) Summary(ctx context.Context, userID uuid.UUID, f model.TransactionFilter) (model.TransactionSummary, error) {
	where, args := transactionWhere(userID, f)
	var s model.TransactionSummary
	err := r.db.QueryRow(ctx,
		`SELECT
			COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'income'), 0)::bigint,
			COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'expense'), 0)::bigint,
			count(*)
		FROM transactions t JOIN notebooks n ON n.id = t.notebook_id
		WHERE `+where,
		args...,
	).Scan(&s.Income, &s.Expense, &s.Count)
	s.Balance = s.Income - s.Expense
	return s, err
}

// ByCategory totals the user's transactions matching f per category and type, largest
// amount first (then by name, so equal amounts keep a fixed order).
func (r *TransactionRepository) ByCategory(ctx context.Context, userID uuid.UUID, f model.TransactionFilter) ([]model.CategoryTotal, error) {
	where, args := transactionWhere(userID, f)
	rows, err := r.db.Query(ctx,
		`SELECT t.category_id, c.name, c.color, t.type, SUM(t.amount)::bigint, count(*)
		FROM transactions t JOIN notebooks n ON n.id = t.notebook_id
		LEFT JOIN categories c ON c.id = t.category_id
		WHERE `+where+`
		GROUP BY t.category_id, c.name, c.color, t.type
		ORDER BY 5 DESC, c.name NULLS LAST, t.type`,
		args...,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.CategoryTotal{}
	for rows.Next() {
		var ct model.CategoryTotal
		if err := rows.Scan(&ct.CategoryID, &ct.Name, &ct.Color, &ct.Type, &ct.Amount, &ct.Count); err != nil {
			return nil, err
		}
		out = append(out, ct)
	}
	return out, rows.Err()
}

// periodZone is the zone days and months are cut in. Thai time, like the export
// (handler/transaction_export.go); Postgres has the zone data, so Go needs none.
const periodZone = "Asia/Bangkok"

// ByPeriod totals the user's transactions matching f per day or month (unit is
// model.PeriodDay or model.PeriodMonth), oldest first. Periods with no transaction are left out.
func (r *TransactionRepository) ByPeriod(ctx context.Context, userID uuid.UUID, f model.TransactionFilter, unit string) ([]model.PeriodTotal, error) {
	where, args := transactionWhere(userID, f)
	args = append(args, unit, periodZone)
	u, z := strconv.Itoa(len(args)-1), strconv.Itoa(len(args))
	rows, err := r.db.Query(ctx,
		`SELECT to_char(date_trunc($`+u+`, t.occurred_at AT TIME ZONE $`+z+`), 'YYYY-MM-DD') AS period,
			COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'income'), 0)::bigint,
			COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'expense'), 0)::bigint,
			count(*)
		FROM transactions t JOIN notebooks n ON n.id = t.notebook_id
		WHERE `+where+`
		GROUP BY period
		ORDER BY period`,
		args...,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.PeriodTotal{}
	for rows.Next() {
		var p model.PeriodTotal
		if err := rows.Scan(&p.Period, &p.Income, &p.Expense, &p.Count); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (r *TransactionRepository) GetByID(ctx context.Context, userID uuid.UUID, id uuid.UUID) (model.Transaction, error) {
	return scanTransaction(r.db.QueryRow(ctx,
		`SELECT `+transactionColumns+` FROM transactions t JOIN notebooks n ON n.id = t.notebook_id
		WHERE t.id = $1 AND n.user_id = $2 AND n.is_delete = FALSE AND t.is_delete = FALSE`,
		id, userID,
	))
}

// insertTransaction is the INSERT of Create and CreateBatch. Arguments: id, notebook_id,
// category_id, type, topic, detail, amount, occurred_at, source.
const insertTransaction = `INSERT INTO transactions AS t (id, notebook_id, category_id, type, topic, detail, amount, occurred_at, source)
	VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ` + transactionColumns

// Create inserts a transaction. The caller must have checked that the notebook
// (and category, if any) belong to the user.
func (r *TransactionRepository) Create(ctx context.Context, notebookID uuid.UUID, source string, in model.TransactionInput) (model.Transaction, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return model.Transaction{}, err
	}
	return scanTransaction(r.db.QueryRow(ctx, insertTransaction,
		id, notebookID, in.CategoryID, in.Type, in.Topic, in.Detail, in.Amount, in.OccurredAt, source,
	))
}

// CreateBatch inserts every input in one DB transaction and returns the rows in the
// same order: either all of them are saved or, if any insert fails, none. The inserts go
// to Postgres together in one pgx.Batch. The caller must have checked the notebook and
// the categories, as for Create.
func (r *TransactionRepository) CreateBatch(ctx context.Context, notebookID uuid.UUID, source string, ins []model.TransactionInput) ([]model.Transaction, error) {
	batch := &pgx.Batch{}
	for _, in := range ins {
		id, err := uuid.NewV7()
		if err != nil {
			return nil, err
		}
		batch.Queue(insertTransaction, id, notebookID, in.CategoryID, in.Type, in.Topic, in.Detail, in.Amount, in.OccurredAt, source)
	}
	created := make([]model.Transaction, 0, len(ins))
	err := pgx.BeginFunc(ctx, r.db, func(tx pgx.Tx) error {
		results := tx.SendBatch(ctx, batch)
		for range ins {
			t, err := scanTransaction(results.QueryRow())
			if err != nil {
				results.Close()
				return err // BeginFunc rolls back
			}
			created = append(created, t)
		}
		return results.Close()
	})
	if err != nil {
		return nil, err
	}
	return created, nil
}

// updateTransaction is the UPDATE of Update and ApplyChanges. Arguments: category_id,
// type, topic, detail, amount, occurred_at, id, user id. No row: not the user's, or deleted.
const updateTransaction = `UPDATE transactions t
	SET category_id = $1, type = $2, topic = $3, detail = $4, amount = $5, occurred_at = $6, updated_at = now()
	FROM notebooks n
	WHERE n.id = t.notebook_id AND t.id = $7 AND n.user_id = $8 AND n.is_delete = FALSE AND t.is_delete = FALSE
	RETURNING ` + transactionColumns

// deleteTransaction is the soft delete of Delete and ApplyChanges. Arguments: id, user id.
const deleteTransaction = `UPDATE transactions t SET is_delete = TRUE, updated_at = now()
	FROM notebooks n
	WHERE n.id = t.notebook_id AND t.id = $1 AND n.user_id = $2 AND n.is_delete = FALSE AND t.is_delete = FALSE`

// Update replaces the user-set fields. The caller must have checked the category, if any.
func (r *TransactionRepository) Update(ctx context.Context, userID uuid.UUID, id uuid.UUID, in model.TransactionInput) (model.Transaction, error) {
	return scanTransaction(r.db.QueryRow(ctx, updateTransaction,
		in.CategoryID, in.Type, in.Topic, in.Detail, in.Amount, in.OccurredAt, id, userID,
	))
}

// ActiveIDs returns which of ids are the user's active transactions (in an active notebook).
func (r *TransactionRepository) ActiveIDs(ctx context.Context, userID uuid.UUID, ids []uuid.UUID) (map[uuid.UUID]bool, error) {
	found := make(map[uuid.UUID]bool, len(ids))
	if len(ids) == 0 {
		return found, nil
	}
	rows, err := r.db.Query(ctx,
		`SELECT t.id FROM transactions t JOIN notebooks n ON n.id = t.notebook_id
		WHERE t.id = ANY($1) AND n.user_id = $2 AND n.is_delete = FALSE AND t.is_delete = FALSE`,
		ids, userID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		found[id] = true
	}
	return found, rows.Err()
}

// ApplyChanges inserts, updates and soft-deletes in one DB transaction, sent to Postgres
// together in one pgx.Batch: either everything is saved or nothing is. An update or
// delete that finds no row (deleted since the caller checked) returns
// ErrTransactionNotFound and rolls everything back. The caller must have checked the
// notebooks, categories and ids, as for Create and Update.
func (r *TransactionRepository) ApplyChanges(ctx context.Context, userID uuid.UUID, ch model.TransactionChanges) (model.TransactionChangesResult, error) {
	batch := &pgx.Batch{}
	for _, c := range ch.Create {
		id, err := uuid.NewV7()
		if err != nil {
			return model.TransactionChangesResult{}, err
		}
		in := c.Input
		batch.Queue(insertTransaction, id, c.NotebookID, in.CategoryID, in.Type, in.Topic, in.Detail, in.Amount, in.OccurredAt, model.SourceManual)
	}
	for _, u := range ch.Update {
		in := u.Input
		batch.Queue(updateTransaction, in.CategoryID, in.Type, in.Topic, in.Detail, in.Amount, in.OccurredAt, u.ID, userID)
	}
	for _, id := range ch.Delete {
		batch.Queue(deleteTransaction, id, userID)
	}

	res := model.TransactionChangesResult{
		Created: make([]model.Transaction, 0, len(ch.Create)),
		Updated: make([]model.Transaction, 0, len(ch.Update)),
		Deleted: make([]uuid.UUID, 0, len(ch.Delete)),
	}
	err := pgx.BeginFunc(ctx, r.db, func(tx pgx.Tx) error {
		results := tx.SendBatch(ctx, batch)
		defer results.Close()
		for range ch.Create {
			t, err := scanTransaction(results.QueryRow())
			if err != nil {
				return err // BeginFunc rolls back
			}
			res.Created = append(res.Created, t)
		}
		for range ch.Update {
			t, err := scanTransaction(results.QueryRow()) // no row: ErrTransactionNotFound
			if err != nil {
				return err
			}
			res.Updated = append(res.Updated, t)
		}
		for _, id := range ch.Delete {
			tag, err := results.Exec()
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				return ErrTransactionNotFound
			}
			res.Deleted = append(res.Deleted, id)
		}
		return results.Close()
	})
	if err != nil {
		return model.TransactionChangesResult{}, err
	}
	return res, nil
}

// Delete soft-deletes a transaction by setting is_delete = TRUE.
func (r *TransactionRepository) Delete(ctx context.Context, userID uuid.UUID, id uuid.UUID) error {
	tag, err := r.db.Exec(ctx, deleteTransaction, id, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 { // no such transaction for this user, or already deleted
		return ErrTransactionNotFound
	}
	return nil
}
