package service

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"

	"wheresmymoney/internal/model"
	"wheresmymoney/internal/repository"
)

// ErrWrongPassword means the current password given to ChangePassword doesn't match.
var ErrWrongPassword = errors.New("current password is wrong")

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

// ChangePassword checks the current password, then stores a hash of the next one.
// JWTs are stateless, so a token issued before the change (on this or another device)
// stays valid until it expires; only a future login needs the new password.
func (s *UserService) ChangePassword(ctx context.Context, id uuid.UUID, current, next string) error {
	hash, err := s.repo.PasswordHash(ctx, id)
	if err != nil {
		return err
	}
	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(current)); err != nil {
		return ErrWrongPassword
	}
	newHash, err := bcrypt.GenerateFromPassword([]byte(next), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	return s.repo.SetPassword(ctx, id, string(newHash))
}
