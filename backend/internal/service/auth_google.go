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
	// its email, and Google doesn't vouch for who owns that email (see googleOwnsEmail), so
	// Login can't take the account back. The owner logs in and links from Account.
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
	HostedDomain  string // claim "hd": the Google Workspace domain of the email; "" for others
}

// googleOwnsEmail reports whether Google vouches that whoever signed in owns the email:
// Google decides who gets a @gmail.com address and a Workspace domain's addresses (hd set).
// Other emails on a Google account were checked once, when added, so they may have changed
// hands since. Google's guidance: rely on the email only in these two cases.
func googleOwnsEmail(g GoogleClaims) bool {
	if !g.EmailVerified {
		return false
	}
	email := strings.ToLower(strings.TrimSpace(g.Email))
	return strings.HasSuffix(email, "@gmail.com") || g.HostedDomain != ""
}

// GoogleUserStore is the part of repository.UserRepository Google login uses (an interface
// so the rules can be tested without a database).
type GoogleUserStore interface {
	GetByGoogleSub(ctx context.Context, sub string) (model.User, error)
	GetByEmail(ctx context.Context, email string) (model.User, error)
	CreateGoogle(ctx context.Context, username, email, sub string) (model.User, error)
	SetGoogleSub(ctx context.Context, id uuid.UUID, sub string) error
	ReclaimForGoogle(ctx context.Context, id uuid.UUID, sub string) (model.User, error)
}

// GoogleLogin is the result of a Google login.
type GoogleLogin struct {
	Token string
	User  model.User
	// Reclaimed is true when the login took back a user that had the email but wasn't linked
	// to this Google account: its password is gone and its other sessions are logged out.
	Reclaimed bool
}

type GoogleAuthService struct {
	users GoogleUserStore
	auth  *AuthService // signs the login JWT and the device token
}

func NewGoogleAuthService(users GoogleUserStore, auth *AuthService) *GoogleAuthService {
	return &GoogleAuthService{users: users, auth: auth}
}

// Login returns a login JWT for the user linked to the Google account. With none linked, it
// signs one up, or takes back the user that has the email when Google vouches for it (see
// signUp).
func (s *GoogleAuthService) Login(ctx context.Context, g GoogleClaims) (GoogleLogin, error) {
	reclaimed := false
	u, err := s.users.GetByGoogleSub(ctx, g.Sub)
	if errors.Is(err, repository.ErrUserNotFound) {
		u, reclaimed, err = s.signUp(ctx, g)
	}
	if err != nil {
		return GoogleLogin{}, err
	}
	token, err := s.auth.issueToken(u)
	if err != nil {
		return GoogleLogin{}, err
	}
	return GoogleLogin{Token: token, User: u, Reclaimed: reclaimed}, nil
}

// signUp handles a Google account no user is linked to. A new email gets a new user. An email
// a user already has is taken back for whoever signed in, if Google vouches that they own it
// (googleOwnsEmail): the app doesn't verify emails at register, so that user may have been
// made by someone else to squat the email. Otherwise it is ErrGoogleEmailTaken.
func (s *GoogleAuthService) signUp(ctx context.Context, g GoogleClaims) (u model.User, reclaimed bool, err error) {
	if !g.EmailVerified {
		return model.User{}, false, ErrGoogleEmailNotVerified
	}
	email := strings.ToLower(strings.TrimSpace(g.Email)) // same as register
	// checked first for the clear error; the unique index still decides if two race
	existing, err := s.users.GetByEmail(ctx, email)
	switch {
	case err == nil && googleOwnsEmail(g):
		u, err = s.users.ReclaimForGoogle(ctx, existing.ID, g.Sub)
		if errors.Is(err, repository.ErrGoogleSubTaken) {
			// linked to a user in another request meanwhile (a double click): use that one
			u, err = s.users.GetByGoogleSub(ctx, g.Sub)
			return u, false, err
		}
		return u, err == nil, err
	case err == nil:
		return model.User{}, false, ErrGoogleEmailTaken
	case !errors.Is(err, repository.ErrUserNotFound):
		return model.User{}, false, err
	}

	u, err = s.users.CreateGoogle(ctx, googleUsername(g.Name, email), email, g.Sub)
	switch {
	case errors.Is(err, repository.ErrEmailTaken):
		// someone registered the email meanwhile; the next sign-in can take it back
		return model.User{}, false, ErrGoogleEmailTaken
	case errors.Is(err, repository.ErrGoogleSubTaken):
		// the same account signed up in another request meanwhile (a double click): use it
		u, err = s.users.GetByGoogleSub(ctx, g.Sub)
	}
	return u, false, err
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
