package service

import (
	"context"

	"github.com/google/uuid"

	"wheresmymoney/internal/model"
)

// NotebookService passes each call to the repository, as an interface so tests need no database.
type NotebookService struct {
	repo NotebookStore
}

func NewNotebookService(repo NotebookStore) *NotebookService {
	return &NotebookService{repo: repo}
}

func (s *NotebookService) List(ctx context.Context, userID uuid.UUID) ([]model.Notebook, error) {
	return s.repo.List(ctx, userID)
}
func (s *NotebookService) GetByID(ctx context.Context, userID uuid.UUID, id uuid.UUID) (model.Notebook, error) {
	return s.repo.GetByID(ctx, userID, id)
}
func (s *NotebookService) Create(ctx context.Context, userID uuid.UUID, name string) (model.Notebook, error) {
	return s.repo.Create(ctx, userID, name)
}
func (s *NotebookService) Update(ctx context.Context, userID uuid.UUID, id uuid.UUID, name string) (model.Notebook, error) {
	return s.repo.Update(ctx, userID, id, name)
}
func (s *NotebookService) Delete(ctx context.Context, userID uuid.UUID, id uuid.UUID) error {
	return s.repo.Delete(ctx, userID, id)
}
