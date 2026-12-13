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

// TokenVersion is the user's current token_version; active is false for a deleted user.
func (s *UserService) TokenVersion(ctx context.Context, id uuid.UUID) (int, bool, error) {
	return s.repo.TokenVersion(ctx, id)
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

// ChangePassword stores a hash of the next password. A user who has one must give it as
// current; a user without one (signed up with Google, or whose account Google took back) sets
// one and current is ignored. The change raises token_version, so every token issued before
// stops working; it returns the user with the new version.
func (s *UserService) ChangePassword(ctx context.Context, id uuid.UUID, current, next string) (model.User, error) {
	hash, err := s.repo.PasswordHash(ctx, id)
	if err != nil {
		return model.User{}, err
	}
	if hash != "" {
		if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(current)); err != nil {
			return model.User{}, ErrWrongPassword
		}
	}
	newHash, err := bcrypt.GenerateFromPassword([]byte(next), bcrypt.DefaultCost)
	if err != nil {
		return model.User{}, err
	}
	return s.repo.SetPassword(ctx, id, string(newHash))
}
