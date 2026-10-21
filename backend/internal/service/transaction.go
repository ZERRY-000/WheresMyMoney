package service

import (
	"context"
	"errors"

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

// List returns ErrNotebookNotFound if the notebook isn't the user's, rather than an empty list.
func (s *TransactionService) List(ctx context.Context, userID uuid.UUID, notebookID uuid.UUID) ([]model.Transaction, error) {
	if _, err := s.notebooks.GetByID(ctx, userID, notebookID); err != nil {
		return nil, err
	}
	return s.repo.List(ctx, userID, notebookID)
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
func (s *TransactionService) Update(ctx context.Context, userID uuid.UUID, id uuid.UUID, in model.TransactionInput) (model.Transaction, error) {
	if err := s.checkCategory(ctx, userID, in); err != nil {
		return model.Transaction{}, err
	}
	return s.repo.Update(ctx, userID, id, in)
}
func (s *TransactionService) Delete(ctx context.Context, userID uuid.UUID, id uuid.UUID) error {
	return s.repo.Delete(ctx, userID, id)
}
