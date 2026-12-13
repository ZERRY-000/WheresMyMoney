package service

import (
	"context"
	"errors"
	"testing"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"

	"wheresmymoney/internal/middleware"
	"wheresmymoney/internal/model"
	"wheresmymoney/internal/repository"
)

// fakeGoogleUsers is an in-memory GoogleUserStore with the same unique rules as the DB:
// one user per email and one per Google sub.
type fakeGoogleUsers struct {
	users []model.User
	subs  map[uuid.UUID]string
}

func newFakeGoogleUsers(users ...model.User) *fakeGoogleUsers {
	return &fakeGoogleUsers{users: users, subs: map[uuid.UUID]string{}}
}

func (f *fakeGoogleUsers) GetByGoogleSub(_ context.Context, sub string) (model.User, error) {
	for _, u := range f.users {
		if f.subs[u.ID] == sub {
			return u, nil
		}
	}
	return model.User{}, repository.ErrUserNotFound
}

func (f *fakeGoogleUsers) GetByEmail(_ context.Context, email string) (model.User, error) {
	for _, u := range f.users {
		if u.Email == email {
			return u, nil
		}
	}
	return model.User{}, repository.ErrUserNotFound
}

func (f *fakeGoogleUsers) CreateGoogle(ctx context.Context, username, email, sub string) (model.User, error) {
	if _, err := f.GetByEmail(ctx, email); err == nil {
		return model.User{}, repository.ErrEmailTaken
	}
	if _, err := f.GetByGoogleSub(ctx, sub); err == nil {
		return model.User{}, repository.ErrGoogleSubTaken
	}
	u := model.User{ID: uuid.New(), Username: username, Email: email, GoogleLinked: true}
	f.users = append(f.users, u)
	f.subs[u.ID] = sub
	return u, nil
}

func (f *fakeGoogleUsers) SetGoogleSub(ctx context.Context, id uuid.UUID, sub string) error {
	if owner, err := f.GetByGoogleSub(ctx, sub); err == nil && owner.ID != id {
		return repository.ErrGoogleSubTaken
	}
	for _, u := range f.users {
		if u.ID == id {
			f.subs[id] = sub
			return nil
		}
	}
	return repository.ErrUserNotFound
}

func (f *fakeGoogleUsers) ReclaimForGoogle(ctx context.Context, id uuid.UUID, sub string) (model.User, error) {
	if owner, err := f.GetByGoogleSub(ctx, sub); err == nil && owner.ID != id {
		return model.User{}, repository.ErrGoogleSubTaken
	}
	for i, u := range f.users {
		if u.ID == id {
			u.GoogleLinked, u.HasPassword = true, false
			u.TokenVersion++
			f.users[i] = u
			f.subs[id] = sub
			return u, nil
		}
	}
	return model.User{}, repository.ErrUserNotFound
}

var alice = model.User{ID: uuid.New(), Username: "alice", Email: "alice@example.com", HasPassword: true}

func newGoogleService(store *fakeGoogleUsers) *GoogleAuthService {
	return NewGoogleAuthService(store, NewAuthService(nil, nil, "secret"))
}

// tokenVersion reads the "ver" claim of a token newGoogleService's AuthService signed.
func tokenVersion(t *testing.T, token string) int {
	t.Helper()
	var claims middleware.TokenClaims
	if _, err := jwt.ParseWithClaims(token, &claims, func(*jwt.Token) (any, error) { return []byte("secret"), nil }); err != nil {
		t.Fatal(err)
	}
	return claims.Version
}

func TestGoogleLogin(t *testing.T) {
	ctx := context.Background()

	t.Run("linked account logs in to its user", func(t *testing.T) {
		store := newFakeGoogleUsers(alice)
		store.subs[alice.ID] = "sub-alice"
		login, err := newGoogleService(store).Login(ctx, GoogleClaims{Sub: "sub-alice", Email: "other@gmail.com"})
		if err != nil {
			t.Fatal(err)
		}
		if login.User.ID != alice.ID || login.Token == "" || login.Reclaimed {
			t.Errorf("got %+v, want alice, a token, not reclaimed", login)
		}
	})

	t.Run("new account signs up without a password", func(t *testing.T) {
		store := newFakeGoogleUsers(alice)
		s := newGoogleService(store)
		g := GoogleClaims{Sub: "sub-new", Email: " New@Gmail.com ", EmailVerified: true, Name: "New Person"}
		login, err := s.Login(ctx, g)
		if err != nil {
			t.Fatal(err)
		}
		u := login.User
		if u.Email != "new@gmail.com" || u.Username != "New Person" || u.HasPassword || login.Reclaimed {
			t.Errorf("got %+v, want new@gmail.com, New Person, no password, not reclaimed", login)
		}
		// the next login finds the same user instead of signing up again
		again, err := s.Login(ctx, g)
		if err != nil || again.User.ID != u.ID || len(store.users) != 2 {
			t.Errorf("second login: user %v err %v, %d users; want the same user and 2 users", again.User.ID, err, len(store.users))
		}
	})

	t.Run("no name: username from the email", func(t *testing.T) {
		login, err := newGoogleService(newFakeGoogleUsers()).Login(ctx,
			GoogleClaims{Sub: "sub-x", Email: "noname@gmail.com", EmailVerified: true})
		if err != nil || login.User.Username != "noname" {
			t.Errorf("username %q err %v, want noname", login.User.Username, err)
		}
	})

	// someone registered with the owner's email; the owner signs in with Google
	squatted := model.User{ID: uuid.New(), Username: "squatter", Email: "owner@gmail.com", HasPassword: true, TokenVersion: 4}

	reclaimCases := []struct {
		name string
		g    GoogleClaims
	}{
		{"gmail address", GoogleClaims{Sub: "sub-owner", Email: "Owner@Gmail.com", EmailVerified: true}},
		// Google is authoritative for a Workspace domain's addresses too (hd is set)
		{"workspace address", GoogleClaims{Sub: "sub-owner", Email: "owner@gmail.com", EmailVerified: true, HostedDomain: "example.com"}},
	}
	for _, testCase := range reclaimCases {
		t.Run("takes back the email's user: "+testCase.name, func(t *testing.T) {
			store := newFakeGoogleUsers(squatted)
			store.subs[squatted.ID] = "sub-squatter" // even linked to another Google account
			login, err := newGoogleService(store).Login(ctx, testCase.g)
			if err != nil {
				t.Fatal(err)
			}
			if !login.Reclaimed || login.User.ID != squatted.ID || login.User.HasPassword {
				t.Errorf("got %+v, want the same user, reclaimed, no password", login)
			}
			if store.subs[squatted.ID] != "sub-owner" {
				t.Errorf("sub = %q, want sub-owner", store.subs[squatted.ID])
			}
			// the token has the raised version, so the old tokens (version 4) no longer pass
			if v := tokenVersion(t, login.Token); v != 5 {
				t.Errorf("token version = %d, want 5", v)
			}
		})
	}

	notOwnedCases := []struct {
		name string
		g    GoogleClaims
	}{
		// a non-Gmail email on a plain Google account was checked once, when it was added
		{"email Google doesn't own", GoogleClaims{Sub: "sub-attacker", Email: "Alice@Example.com", EmailVerified: true}},
		{"unverified email, even on a Workspace domain", GoogleClaims{Sub: "sub-attacker", Email: "alice@example.com", EmailVerified: false, HostedDomain: "example.com"}},
	}
	for _, testCase := range notOwnedCases {
		t.Run("not taken back: "+testCase.name, func(t *testing.T) {
			store := newFakeGoogleUsers(alice)
			_, err := newGoogleService(store).Login(ctx, testCase.g)
			if !errors.Is(err, ErrGoogleEmailTaken) && !errors.Is(err, ErrGoogleEmailNotVerified) {
				t.Errorf("err = %v, want ErrGoogleEmailTaken or ErrGoogleEmailNotVerified", err)
			}
			if len(store.subs) != 0 || !store.users[0].HasPassword {
				t.Error("alice changed")
			}
		})
	}

	t.Run("unverified email can't sign up", func(t *testing.T) {
		_, err := newGoogleService(newFakeGoogleUsers()).Login(ctx,
			GoogleClaims{Sub: "sub-x", Email: "x@example.com", EmailVerified: false})
		if !errors.Is(err, ErrGoogleEmailNotVerified) {
			t.Errorf("err = %v, want ErrGoogleEmailNotVerified", err)
		}
	})
}

func TestGoogleOwnsEmail(t *testing.T) {
	testCases := []struct {
		g    GoogleClaims
		want bool
	}{
		{GoogleClaims{Email: "a@gmail.com", EmailVerified: true}, true},
		{GoogleClaims{Email: " A@GMAIL.COM ", EmailVerified: true}, true},
		{GoogleClaims{Email: "a@company.com", EmailVerified: true, HostedDomain: "company.com"}, true},
		{GoogleClaims{Email: "a@gmail.com", EmailVerified: false}, false},
		{GoogleClaims{Email: "a@outlook.com", EmailVerified: true}, false},
		{GoogleClaims{Email: "a@gmail.com.evil.com", EmailVerified: true}, false},
	}
	for _, testCase := range testCases {
		if got := googleOwnsEmail(testCase.g); got != testCase.want {
			t.Errorf("googleOwnsEmail(%+v) = %v, want %v", testCase.g, got, testCase.want)
		}
	}
}

func TestGoogleLink(t *testing.T) {
	bob := model.User{ID: uuid.New(), Username: "bob", Email: "bob@example.com"}

	t.Run("links the account to the user", func(t *testing.T) {
		store := newFakeGoogleUsers(alice)
		// a Google email that isn't the user's is fine: the user is logged in
		if err := newGoogleService(store).Link(context.Background(), alice.ID, GoogleClaims{Sub: "sub-a", Email: "alice.other@gmail.com"}); err != nil {
			t.Fatal(err)
		}
		if store.subs[alice.ID] != "sub-a" {
			t.Errorf("alice's sub = %q, want sub-a", store.subs[alice.ID])
		}
	})

	t.Run("linking again does nothing", func(t *testing.T) {
		store := newFakeGoogleUsers(alice)
		store.subs[alice.ID] = "sub-a"
		if err := newGoogleService(store).Link(context.Background(), alice.ID, GoogleClaims{Sub: "sub-a"}); err != nil {
			t.Errorf("err = %v, want nil", err)
		}
	})

	t.Run("account linked to another user", func(t *testing.T) {
		store := newFakeGoogleUsers(alice, bob)
		store.subs[bob.ID] = "sub-b"
		err := newGoogleService(store).Link(context.Background(), alice.ID, GoogleClaims{Sub: "sub-b"})
		if !errors.Is(err, ErrGoogleAlreadyLinked) {
			t.Errorf("err = %v, want ErrGoogleAlreadyLinked", err)
		}
		if store.subs[alice.ID] != "" {
			t.Error("alice got linked")
		}
	})

	t.Run("user deleted since the link started", func(t *testing.T) {
		err := newGoogleService(newFakeGoogleUsers()).Link(context.Background(), alice.ID, GoogleClaims{Sub: "sub-a"})
		if !errors.Is(err, repository.ErrUserNotFound) {
			t.Errorf("err = %v, want ErrUserNotFound", err)
		}
	})
}
