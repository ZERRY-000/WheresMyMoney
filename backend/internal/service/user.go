package service

import (
	"context"

	"expense-tracker/internal/model"
	"expense-tracker/internal/repository"
)

type UserService struct {
	repo *repository.UserRepository
}

func NewUserService(repo *repository.UserRepository) *UserService {
	return &UserService{repo: repo}
}

func (s *UserService) GetUser(ctx context.Context, id int) (model.User, error) {
	return s.repo.GetByID(ctx, id)
}
