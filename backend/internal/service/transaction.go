package service

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"

	"wheresmymoney/internal/model"
	"wheresmymoney/internal/repository"
)

var (
	// ErrInvalidCategory: category_id is not one of the user's active categories.
	ErrInvalidCategory = errors.New("invalid category")
	// ErrCategoryTypeMismatch: the transaction's type differs from its category's type.
	ErrCategoryTypeMismatch = errors.New("category type does not match transaction type")
)

// ItemError is a problem with one item of a batch; Index is its position in the input.
// Op names the list for ApplyChanges ("create", "update", "delete"); CreateBatch leaves it "".
type ItemError struct {
	Op    string
	Index int
	Err   error // ErrInvalidCategory, ErrCategoryTypeMismatch, or a repository not-found error
}

// BatchError lists every item of a batch that failed a check. Nothing was saved.
type BatchError struct {
	Items []ItemError
}

func (e *BatchError) Error() string {
	return fmt.Sprintf("%d invalid items, first at index %d: %v", len(e.Items), e.Items[0].Index, e.Items[0].Err)
}

type TransactionService struct {
	repo       *repository.TransactionRepository
	notebooks  *repository.NotebookRepository
	categories *repository.CategoryRepository
}

func NewTransactionService(repo *repository.TransactionRepository, notebooks *repository.NotebookRepository, categories *repository.CategoryRepository) *TransactionService {
	return &TransactionService{repo: repo, notebooks: notebooks, categories: categories}
}

// checkCategory makes sure the category (if set) is the user's and has the same type.
// The DB foreign key only checks that the category exists, not who owns it.
func (s *TransactionService) checkCategory(ctx context.Context, userID uuid.UUID, in model.TransactionInput) error {
	if in.CategoryID == nil {
		return nil
	}
	c, err := s.categories.GetByID(ctx, userID, *in.CategoryID)
	if errors.Is(err, repository.ErrCategoryNotFound) {
		return ErrInvalidCategory
	}
	if err != nil {
		return err
	}
	if c.Type != in.Type {
		return ErrCategoryTypeMismatch
	}
	return nil
}

// checkNotebooks returns ErrNotebookNotFound if any selected notebook isn't the user's,
// rather than letting the query silently leave it out.
func (s *TransactionService) checkNotebooks(ctx context.Context, userID uuid.UUID, ids []uuid.UUID) error {
	for _, id := range ids {
		if _, err := s.notebooks.GetByID(ctx, userID, id); err != nil {
			return err
		}
	}
	return nil
}

// Search returns one page of transactions and the cursor of the next page (nil on the
// last page).
func (s *TransactionService) Search(ctx context.Context, userID uuid.UUID, f model.TransactionFilter) ([]model.Transaction, *model.TransactionCursor, error) {
	if err := s.checkNotebooks(ctx, userID, f.NotebookIDs); err != nil {
		return nil, nil, err
	}
	// fetch one extra row: if it comes back, there is a next page
	limit := f.Limit
	f.Limit = limit + 1
	items, err := s.repo.Search(ctx, userID, f)
	if err != nil {
		return nil, nil, err
	}
	if len(items) <= limit {
		return items, nil, nil
	}
	items = items[:limit]
	last := items[limit-1]
	return items, &model.TransactionCursor{OccurredAt: last.OccurredAt, ID: last.ID}, nil
}

// Summary totals the transactions matching the same filter as Search.
func (s *TransactionService) Summary(ctx context.Context, userID uuid.UUID, f model.TransactionFilter) (model.TransactionSummary, error) {
	if err := s.checkNotebooks(ctx, userID, f.NotebookIDs); err != nil {
		return model.TransactionSummary{}, err
	}
	return s.repo.Summary(ctx, userID, f)
}

// ByCategory totals the transactions matching the same filter as Search, per category.
func (s *TransactionService) ByCategory(ctx context.Context, userID uuid.UUID, f model.TransactionFilter) ([]model.CategoryTotal, error) {
	if err := s.checkNotebooks(ctx, userID, f.NotebookIDs); err != nil {
		return nil, err
	}
	return s.repo.ByCategory(ctx, userID, f)
}

// ByPeriod totals the transactions matching the same filter as Search, per day or month.
func (s *TransactionService) ByPeriod(ctx context.Context, userID uuid.UUID, f model.TransactionFilter, unit string) ([]model.PeriodTotal, error) {
	if err := s.checkNotebooks(ctx, userID, f.NotebookIDs); err != nil {
		return nil, err
	}
	return s.repo.ByPeriod(ctx, userID, f, unit)
}

// Export returns every transaction matching the same filter as Search, for a file download.
func (s *TransactionService) Export(ctx context.Context, userID uuid.UUID, f model.TransactionFilter) ([]model.TransactionExportRow, error) {
	if err := s.checkNotebooks(ctx, userID, f.NotebookIDs); err != nil {
		return nil, err
	}
	return s.repo.Export(ctx, userID, f)
}

// ImportCategories is what POST /notebooks/:id/transactions/import needs from the DB: it
// checks that the notebook is the user's (ErrNotebookNotFound otherwise) and returns all
// of the user's categories, to match the file's category names against.
func (s *TransactionService) ImportCategories(ctx context.Context, userID uuid.UUID, notebookID uuid.UUID) ([]model.Category, error) {
	if err := s.checkNotebooks(ctx, userID, []uuid.UUID{notebookID}); err != nil {
		return nil, err
	}
	return s.categories.List(ctx, userID, "")
}
func (s *TransactionService) GetByID(ctx context.Context, userID uuid.UUID, id uuid.UUID) (model.Transaction, error) {
	return s.repo.GetByID(ctx, userID, id)
}
func (s *TransactionService) Create(ctx context.Context, userID uuid.UUID, notebookID uuid.UUID, in model.TransactionInput) (model.Transaction, error) {
	if _, err := s.notebooks.GetByID(ctx, userID, notebookID); err != nil {
		return model.Transaction{}, err
	}
	if err := s.checkCategory(ctx, userID, in); err != nil {
		return model.Transaction{}, err
	}
	return s.repo.Create(ctx, notebookID, model.SourceManual, in)
}

// categoryTypes looks up each category used by ins once, however many items use it:
// category id -> its type, or "" when it isn't one of the user's active categories.
func (s *TransactionService) categoryTypes(ctx context.Context, userID uuid.UUID, ins []model.TransactionInput) (map[uuid.UUID]string, error) {
	types := map[uuid.UUID]string{}
	for _, in := range ins {
		if in.CategoryID == nil {
			continue
		}
		if _, seen := types[*in.CategoryID]; seen {
			continue
		}
		c, err := s.categories.GetByID(ctx, userID, *in.CategoryID)
		if err != nil && !errors.Is(err, repository.ErrCategoryNotFound) {
			return nil, err
		}
		types[*in.CategoryID] = c.Type // zero Category when not found, so ""
	}
	return types, nil
}

// categoryErr is the problem with in's category given the looked-up types, or nil.
func categoryErr(types map[uuid.UUID]string, in model.TransactionInput) error {
	if in.CategoryID == nil {
		return nil
	}
	switch typ := types[*in.CategoryID]; {
	case typ == "":
		return ErrInvalidCategory
	case typ != in.Type:
		return ErrCategoryTypeMismatch
	}
	return nil
}

// CreateBatch creates every input in the notebook, all or nothing. If any item has a
// category that isn't the user's, or of another type, it returns a *BatchError listing
// them and saves nothing.
func (s *TransactionService) CreateBatch(ctx context.Context, userID uuid.UUID, notebookID uuid.UUID, ins []model.TransactionInput) ([]model.Transaction, error) {
	if _, err := s.notebooks.GetByID(ctx, userID, notebookID); err != nil {
		return nil, err
	}
	types, err := s.categoryTypes(ctx, userID, ins)
	if err != nil {
		return nil, err
	}
	var bad []ItemError
	for i, in := range ins {
		if err := categoryErr(types, in); err != nil {
			bad = append(bad, ItemError{Index: i, Err: err})
		}
	}
	if len(bad) > 0 {
		return nil, &BatchError{Items: bad}
	}
	return s.repo.CreateBatch(ctx, notebookID, model.SourceManual, ins)
}

// ApplyChanges saves creates, updates and deletes together, all or nothing. It checks
// everything first: each create's notebook is the user's, each category is the user's and
// of the same type, and each updated or deleted id is one of the user's active
// transactions. Any problem returns a *BatchError listing every bad item (with its Op and
// Index) and saves nothing.
func (s *TransactionService) ApplyChanges(ctx context.Context, userID uuid.UUID, ch model.TransactionChanges) (model.TransactionChangesResult, error) {
	var bad []ItemError

	notebookOK := map[uuid.UUID]bool{}
	for _, c := range ch.Create {
		if _, seen := notebookOK[c.NotebookID]; seen {
			continue
		}
		_, err := s.notebooks.GetByID(ctx, userID, c.NotebookID)
		if err != nil && !errors.Is(err, repository.ErrNotebookNotFound) {
			return model.TransactionChangesResult{}, err
		}
		notebookOK[c.NotebookID] = err == nil
	}

	ins := make([]model.TransactionInput, 0, len(ch.Create)+len(ch.Update))
	for _, c := range ch.Create {
		ins = append(ins, c.Input)
	}
	ids := make([]uuid.UUID, 0, len(ch.Update)+len(ch.Delete))
	for _, u := range ch.Update {
		ins = append(ins, u.Input)
		ids = append(ids, u.ID)
	}
	ids = append(ids, ch.Delete...)
	types, err := s.categoryTypes(ctx, userID, ins)
	if err != nil {
		return model.TransactionChangesResult{}, err
	}
	active, err := s.repo.ActiveIDs(ctx, userID, ids)
	if err != nil {
		return model.TransactionChangesResult{}, err
	}

	for i, c := range ch.Create {
		if !notebookOK[c.NotebookID] {
			bad = append(bad, ItemError{Op: "create", Index: i, Err: repository.ErrNotebookNotFound})
		} else if err := categoryErr(types, c.Input); err != nil {
			bad = append(bad, ItemError{Op: "create", Index: i, Err: err})
		}
	}
	for i, u := range ch.Update {
		if !active[u.ID] {
			bad = append(bad, ItemError{Op: "update", Index: i, Err: repository.ErrTransactionNotFound})
		} else if err := categoryErr(types, u.Input); err != nil {
			bad = append(bad, ItemError{Op: "update", Index: i, Err: err})
		}
	}
	for i, id := range ch.Delete {
		if !active[id] {
			bad = append(bad, ItemError{Op: "delete", Index: i, Err: repository.ErrTransactionNotFound})
		}
	}
	if len(bad) > 0 {
		return model.TransactionChangesResult{}, &BatchError{Items: bad}
	}
	return s.repo.ApplyChanges(ctx, userID, ch)
}
func (s *TransactionService) Update(ctx context.Context, userID uuid.UUID, id uuid.UUID, in model.TransactionInput) (model.Transaction, error) {
	if err := s.checkCategory(ctx, userID, in); err != nil {
		return model.Transaction{}, err
	}
	return s.repo.Update(ctx, userID, id, in)
}
func (s *TransactionService) Delete(ctx context.Context, userID uuid.UUID, id uuid.UUID) error {
	return s.repo.Delete(ctx, userID, id)
}
