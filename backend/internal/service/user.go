package service

import (
	"context"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"

	"wheresmymoney/internal/model"
	"wheresmymoney/internal/repository"
)

type UserService struct {
	repo *repository.UserRepository
}

func NewUserService(repo *repository.UserRepository) *UserService {
	return &UserService{repo: repo}
}

func (s *UserService) GetByID(ctx context.Context, id uuid.UUID) (model.User, error) {
	return s.repo.GetByID(ctx, id)
}

func (s *UserService) IsActive(ctx context.Context, id uuid.UUID) (bool, error) {
	return s.repo.IsActive(ctx, id)
}

func (s *UserService) GetByEmail(ctx context.Context, email string) (model.User, error) {
	return s.repo.GetByEmail(ctx, email)
}

func (s *UserService) Create(ctx context.Context, username, email, password string) (model.User, error) {
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return model.User{}, err
	}
	return s.repo.Create(ctx, username, email, string(hash))
}
func (s *UserService) Update(ctx context.Context, id uuid.UUID, username, email *string) (model.User, error) {
	return s.repo.Update(ctx, id, username, email)
}
func (s *UserService) Delete(ctx context.Context, id uuid.UUID) error {
	return s.repo.Delete(ctx, id)
}
