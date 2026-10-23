package service

import (
	"context"
	"errors"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"

	"wheresmymoney/internal/model"
	"wheresmymoney/internal/repository"
)

// ErrInvalidCredentials covers both unknown email and wrong password, so
// callers can't tell which emails are registered.
var ErrInvalidCredentials = errors.New("invalid email or password")

// TokenTTL is how long a login lasts; the handler also uses it as the cookie's Max-Age.
const TokenTTL = 24 * time.Hour

type AuthService struct {
	users     *UserService
	jwtSecret []byte
}

func NewAuthService(users *UserService, jwtSecret string) *AuthService {
	return &AuthService{users: users, jwtSecret: []byte(jwtSecret)}
}

func (s *AuthService) Register(ctx context.Context, username, email, password string) (model.User, error) {
	return s.users.Create(ctx, username, email, password)
}

// Login checks the password and returns a signed JWT for the user.
func (s *AuthService) Login(ctx context.Context, email, password string) (string, error) {
	u, err := s.users.GetByEmail(ctx, email)
	if errors.Is(err, repository.ErrUserNotFound) {
		return "", ErrInvalidCredentials
	}
	if err != nil {
		return "", err
	}
	if err := bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(password)); err != nil {
		return "", ErrInvalidCredentials
	}

	now := time.Now()
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{
		Subject:   u.ID.String(),
		IssuedAt:  jwt.NewNumericDate(now),
		ExpiresAt: jwt.NewNumericDate(now.Add(TokenTTL)),
	})
	return token.SignedString(s.jwtSecret)
}
