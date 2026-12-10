package service

import (
	"errors"
	"fmt"
	"testing"
	"time"
)

func TestDeviceToken(t *testing.T) {
	// no repositories needed: the device token is only the secret and the email
	s := NewAuthService(nil, nil, "secret-a")
	token := s.DeviceToken("alice@example.com")

	if token == "" {
		t.Fatal("empty token")
	}
	if again := s.DeviceToken("alice@example.com"); again != token {
		t.Errorf("same email gave %q then %q, want the same token", token, again)
	}
	if other := s.DeviceToken("bob@example.com"); other == token {
		t.Error("another email gave the same token")
	}
	if otherSecret := NewAuthService(nil, nil, "secret-b").DeviceToken("alice@example.com"); otherSecret == token {
		t.Error("another secret gave the same token")
	}
}

func TestKnownDevice(t *testing.T) {
	s := NewAuthService(nil, nil, "secret-a")
	alice := s.DeviceToken("alice@example.com")

	tests := []struct {
		name  string
		email string
		token string
		want  bool
	}{
		{"the email's token", "alice@example.com", alice, true},
		{"no cookie", "alice@example.com", "", false},
		{"another email's token", "bob@example.com", alice, false},
		{"made-up token", "alice@example.com", "not-a-token", false},
		{"token from another secret", "alice@example.com", NewAuthService(nil, nil, "secret-b").DeviceToken("alice@example.com"), false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := s.knownDevice(tt.email, tt.token); got != tt.want {
				t.Errorf("knownDevice = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestTooManyAttemptsError(t *testing.T) {
	// the handler finds it with errors.As, also when wrapped
	var err error = fmt.Errorf("login: %w", &TooManyAttemptsError{RetryAfter: 14*time.Minute + time.Second})
	var tooMany *TooManyAttemptsError
	if !errors.As(err, &tooMany) {
		t.Fatal("errors.As didn't find *TooManyAttemptsError")
	}
	if tooMany.RetryAfter != 14*time.Minute+time.Second {
		t.Errorf("RetryAfter = %v", tooMany.RetryAfter)
	}

	// the message rounds up to whole minutes, at least 1
	tests := []struct {
		retryAfter time.Duration
		want       string
	}{
		{14*time.Minute + time.Second, "too many failed logins for this account, try again in 15 minutes"},
		{15 * time.Minute, "too many failed logins for this account, try again in 15 minutes"},
		{10 * time.Second, "too many failed logins for this account, try again in 1 minute"},
		{0, "too many failed logins for this account, try again in 1 minute"},
	}
	for _, tt := range tests {
		if got := (&TooManyAttemptsError{RetryAfter: tt.retryAfter}).Error(); got != tt.want {
			t.Errorf("RetryAfter %v: %q, want %q", tt.retryAfter, got, tt.want)
		}
	}
}
