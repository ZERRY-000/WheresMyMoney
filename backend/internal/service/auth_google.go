package service

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"

	"wheresmymoney/internal/model"
	"wheresmymoney/internal/repository"
)

var (
	// ErrGoogleEmailNotVerified: Google hasn't confirmed the account owns its email, so it
	// can't sign up (the email would go on the new user).
	ErrGoogleEmailNotVerified = errors.New("google email is not verified")
	// ErrGoogleEmailTaken: no user is linked to this Google account, but a user already has
	// its email. Login doesn't link them by itself (the app doesn't verify emails at register,
	// so the existing user may not own the email); the owner logs in and links from Account.
	ErrGoogleEmailTaken = errors.New("email already has an account: log in with the password, then connect Google in Account")
	// ErrGoogleAlreadyLinked: the Google account is already linked to another user.
	ErrGoogleAlreadyLinked = errors.New("this google account is already linked to another user")
)

// GoogleClaims is who Google says the person is, read from a verified ID token.
type GoogleClaims struct {
	Sub           string // permanent id of the Google account; the user is found by it
	Email         string
	EmailVerified bool
	Name          string
}

// GoogleUserStore is the part of repository.UserRepository Google login uses (an interface
// so the rules can be tested without a database).
type GoogleUserStore interface {
	GetByGoogleSub(ctx context.Context, sub string) (model.User, error)
	GetByEmail(ctx context.Context, email string) (model.User, error)
	CreateGoogle(ctx context.Context, username, email, sub string) (model.User, error)
	SetGoogleSub(ctx context.Context, id uuid.UUID, sub string) error
}

type GoogleAuthService struct {
	users GoogleUserStore
	auth  *AuthService // signs the login JWT and the device token
}

func NewGoogleAuthService(users GoogleUserStore, auth *AuthService) *GoogleAuthService {
	return &GoogleAuthService{users: users, auth: auth}
}

// Login returns a login JWT for the user linked to the Google account, signing one up first
// if there is none, and the user (the handler sets the device cookie for its email).
func (s *GoogleAuthService) Login(ctx context.Context, g GoogleClaims) (string, model.User, error) {
	u, err := s.users.GetByGoogleSub(ctx, g.Sub)
	if errors.Is(err, repository.ErrUserNotFound) {
		u, err = s.signUp(ctx, g)
	}
	if err != nil {
		return "", model.User{}, err
	}
	token, err := s.auth.issueToken(u.ID)
	if err != nil {
		return "", model.User{}, err
	}
	return token, u, nil
}

// signUp creates a user for a Google account no user is linked to.
func (s *GoogleAuthService) signUp(ctx context.Context, g GoogleClaims) (model.User, error) {
	if !g.EmailVerified {
		return model.User{}, ErrGoogleEmailNotVerified
	}
	email := strings.ToLower(strings.TrimSpace(g.Email)) // same as register
	// checked first for the clear error; the unique index still decides if two race
	_, err := s.users.GetByEmail(ctx, email)
	if err == nil {
		return model.User{}, ErrGoogleEmailTaken
	}
	if !errors.Is(err, repository.ErrUserNotFound) {
		return model.User{}, err
	}

	u, err := s.users.CreateGoogle(ctx, googleUsername(g.Name, email), email, g.Sub)
	switch {
	case errors.Is(err, repository.ErrEmailTaken):
		return model.User{}, ErrGoogleEmailTaken
	case errors.Is(err, repository.ErrGoogleSubTaken):
		// the same account signed up in another request meanwhile (a double click): use it
		return s.users.GetByGoogleSub(ctx, g.Sub)
	}
	return u, err
}

// googleUsername is the Google profile name, or the part of the email before @ if it has none.
func googleUsername(name, email string) string {
	if name = strings.TrimSpace(name); name != "" {
		return name
	}
	local, _, _ := strings.Cut(email, "@")
	return local
}

// Link lets a logged-in user also log in with the Google account. Linking an account already
// linked to this user does nothing; one linked to another user is ErrGoogleAlreadyLinked.
// The Google email doesn't have to match the user's.
func (s *GoogleAuthService) Link(ctx context.Context, userID uuid.UUID, g GoogleClaims) error {
	owner, err := s.users.GetByGoogleSub(ctx, g.Sub)
	switch {
	case err == nil && owner.ID == userID:
		return nil
	case err == nil:
		return ErrGoogleAlreadyLinked
	case !errors.Is(err, repository.ErrUserNotFound):
		return err
	}
	err = s.users.SetGoogleSub(ctx, userID, g.Sub)
	if errors.Is(err, repository.ErrGoogleSubTaken) { // linked to someone else meanwhile
		return ErrGoogleAlreadyLinked
	}
	return err
}

// DeviceToken is AuthService.DeviceToken, so the handler can set the device cookie.
func (s *GoogleAuthService) DeviceToken(email string) string {
	return s.auth.DeviceToken(email)
}
