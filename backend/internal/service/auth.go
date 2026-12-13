package service

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"

	"wheresmymoney/internal/middleware"
	"wheresmymoney/internal/model"
	"wheresmymoney/internal/repository"
)

// ErrInvalidCredentials covers both unknown email and wrong password, so
// callers can't tell which emails are registered.
var ErrInvalidCredentials = errors.New("invalid email or password")

// TokenTTL is how long a login lasts; the handler also uses it as the cookie's Max-Age.
const TokenTTL = 24 * time.Hour

// Per-email limit on logins from devices that haven't logged in to that email before:
// past loginAttemptLimit attempts in loginAttemptWindow, every attempt (even with the right
// password) gets TooManyAttemptsError until the window ends. This stops guessing one account's
// password from many IPs, which the per-IP limits can't see.
const (
	loginAttemptLimit  = 10
	loginAttemptWindow = 15 * time.Minute
)

// TooManyAttemptsError is Login's error when the email is past its limit.
type TooManyAttemptsError struct {
	RetryAfter time.Duration // until the window ends
}

func (e *TooManyAttemptsError) Error() string {
	m := minutesUp(e.RetryAfter)
	if m == 1 {
		return "too many failed logins for this account, try again in 1 minute"
	}
	return fmt.Sprintf("too many failed logins for this account, try again in %d minutes", m)
}

// minutesUp is d in whole minutes, rounded up, at least 1.
func minutesUp(d time.Duration) int {
	m := int((d + time.Minute - 1) / time.Minute)
	return max(m, 1)
}

type AuthService struct {
	users     *UserService
	throttle  *repository.LoginThrottleRepository
	jwtSecret []byte
}

func NewAuthService(users *UserService, throttle *repository.LoginThrottleRepository, jwtSecret string) *AuthService {
	return &AuthService{users: users, throttle: throttle, jwtSecret: []byte(jwtSecret)}
}

func (s *AuthService) Register(ctx context.Context, username, email, password string) (model.User, error) {
	return s.users.Create(ctx, username, email, password)
}

// DeviceToken is the value of the device cookie a browser gets when it logs in to email: an
// HMAC of the email under the JWT secret, so only the server can make one and it's good for
// that email only. A device that shows it skips the per-email limit, so someone guessing
// passwords can't lock the owner out of their own account (OWASP "device cookies").
func (s *AuthService) DeviceToken(email string) string {
	mac := hmac.New(sha256.New, s.jwtSecret)
	mac.Write([]byte("device:" + email))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// knownDevice reports whether token is email's device token.
func (s *AuthService) knownDevice(email, token string) bool {
	return token != "" && hmac.Equal([]byte(token), []byte(s.DeviceToken(email)))
}

// Login checks the password and returns a signed JWT for the user. deviceToken is the
// browser's device cookie ("" if none); without a valid one the attempt counts toward the
// email's limit, and past it Login returns *TooManyAttemptsError without checking the password.
func (s *AuthService) Login(ctx context.Context, email, password, deviceToken string) (string, error) {
	known := s.knownDevice(email, deviceToken)
	if !known {
		// counted before the password check, so a correct guess past the limit looks the same
		count, retryAfter, err := s.throttle.Attempt(ctx, email, loginAttemptWindow)
		if err != nil {
			return "", err
		}
		if count > loginAttemptLimit {
			return "", &TooManyAttemptsError{RetryAfter: retryAfter}
		}
	}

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
	// the owner's own typos before this login shouldn't count later. Not after a known
	// device's login: that would hand someone mid-guessing a fresh set of attempts.
	if !known {
		if err := s.throttle.Clear(ctx, email); err != nil {
			return "", err
		}
	}

	return s.issueToken(u)
}

// ChangePassword changes (or, for a user without one, sets) the password and returns a new
// token for the device that asked: the change logs out every token issued before, this
// device's included.
func (s *AuthService) ChangePassword(ctx context.Context, userID uuid.UUID, current, next string) (string, error) {
	u, err := s.users.ChangePassword(ctx, userID, current, next)
	if err != nil {
		return "", err
	}
	return s.issueToken(u)
}

// issueToken signs the login JWT for a user, with its current token_version; password and
// Google login both end here, so the middleware sees the same token either way.
func (s *AuthService) issueToken(u model.User) (string, error) {
	now := time.Now()
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, middleware.TokenClaims{
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   u.ID.String(),
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(TokenTTL)),
		},
		Version: u.TokenVersion,
	})
	return token.SignedString(s.jwtSecret)
}
