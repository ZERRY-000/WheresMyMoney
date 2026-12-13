package service

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"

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

var alice = model.User{ID: uuid.New(), Username: "alice", Email: "alice@example.com", HasPassword: true}

func newGoogleService(store *fakeGoogleUsers) *GoogleAuthService {
	return NewGoogleAuthService(store, NewAuthService(nil, nil, "secret"))
}

func TestGoogleLogin(t *testing.T) {
	t.Run("linked account logs in to its user", func(t *testing.T) {
		store := newFakeGoogleUsers(alice)
		store.subs[alice.ID] = "sub-alice"
		token, u, err := newGoogleService(store).Login(context.Background(), GoogleClaims{Sub: "sub-alice", Email: "other@gmail.com"})
		if err != nil {
			t.Fatal(err)
		}
		if u.ID != alice.ID || token == "" {
			t.Errorf("got user %v token %q, want alice and a token", u.ID, token)
		}
	})

	t.Run("new account signs up without a password", func(t *testing.T) {
		store := newFakeGoogleUsers(alice)
		s := newGoogleService(store)
		g := GoogleClaims{Sub: "sub-new", Email: " New@Gmail.com ", EmailVerified: true, Name: "New Person"}
		_, u, err := s.Login(context.Background(), g)
		if err != nil {
			t.Fatal(err)
		}
		if u.Email != "new@gmail.com" || u.Username != "New Person" || u.HasPassword {
			t.Errorf("user = %+v, want new@gmail.com, New Person, no password", u)
		}
		// the next login finds the same user instead of signing up again
		_, again, err := s.Login(context.Background(), g)
		if err != nil || again.ID != u.ID || len(store.users) != 2 {
			t.Errorf("second login: user %v err %v, %d users; want the same user and 2 users", again.ID, err, len(store.users))
		}
	})

	t.Run("no name: username from the email", func(t *testing.T) {
		_, u, err := newGoogleService(newFakeGoogleUsers()).Login(context.Background(),
			GoogleClaims{Sub: "sub-x", Email: "noname@gmail.com", EmailVerified: true})
		if err != nil || u.Username != "noname" {
			t.Errorf("username %q err %v, want noname", u.Username, err)
		}
	})

	t.Run("email of an existing user is not linked by itself", func(t *testing.T) {
		store := newFakeGoogleUsers(alice)
		_, _, err := newGoogleService(store).Login(context.Background(),
			GoogleClaims{Sub: "sub-attacker", Email: "Alice@Example.com", EmailVerified: true})
		if !errors.Is(err, ErrGoogleEmailTaken) {
			t.Errorf("err = %v, want ErrGoogleEmailTaken", err)
		}
		if len(store.subs) != 0 {
			t.Error("alice got linked")
		}
	})

	t.Run("unverified email can't sign up", func(t *testing.T) {
		_, _, err := newGoogleService(newFakeGoogleUsers()).Login(context.Background(),
			GoogleClaims{Sub: "sub-x", Email: "x@example.com", EmailVerified: false})
		if !errors.Is(err, ErrGoogleEmailNotVerified) {
			t.Errorf("err = %v, want ErrGoogleEmailNotVerified", err)
		}
	})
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
