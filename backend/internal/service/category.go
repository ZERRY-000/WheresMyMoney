package service

import (
	"context"

	"github.com/google/uuid"

	"wheresmymoney/internal/model"
)

// CategoryService passes each call to the repository, as an interface so tests need no database.
type CategoryService struct {
	repo CategoryStore
}

func NewCategoryService(repo CategoryStore) *CategoryService {
	return &CategoryService{repo: repo}
}

func (s *CategoryService) List(ctx context.Context, userID uuid.UUID, typ string) ([]model.Category, error) {
	return s.repo.List(ctx, userID, typ)
}
func (s *CategoryService) GetByID(ctx context.Context, userID uuid.UUID, id uuid.UUID) (model.Category, error) {
	return s.repo.GetByID(ctx, userID, id)
}
func (s *CategoryService) Create(ctx context.Context, userID uuid.UUID, name, typ, color string) (model.Category, error) {
	return s.repo.Create(ctx, userID, name, typ, color)
}
func (s *CategoryService) Update(ctx context.Context, userID uuid.UUID, id uuid.UUID, name, color string) (model.Category, error) {
	return s.repo.Update(ctx, userID, id, name, color)
}
func (s *CategoryService) Delete(ctx context.Context, userID uuid.UUID, id uuid.UUID) error {
	return s.repo.Delete(ctx, userID, id)
}
