package config

import (
	"slices"
	"strings"
	"testing"
)

func TestParseOrigins(t *testing.T) {
	testCases := []struct {
		name    string
		input   string
		want    []string
		wantErr bool
	}{
		{"default", defaultCORSOrigins, []string{"http://localhost:5173"}, false},
		{"list with spaces", " http://localhost:5173 , https://app.example.com:8443 ", []string{"http://localhost:5173", "https://app.example.com:8443"}, false},
		{"empty items skipped", "http://localhost:5173,,", []string{"http://localhost:5173"}, false},
		{"wildcard", "*", nil, true},
		{"wildcard in list", "http://localhost:5173,*", nil, true},
		{"trailing slash", "http://localhost:5173/", nil, true},
		{"path", "https://example.com/app", nil, true},
		{"no scheme", "localhost:5173", nil, true},
		{"other scheme", "ftp://example.com", nil, true},
		{"query", "http://localhost:5173?x=1", nil, true},
		{"empty", "", nil, true},
		{"only commas", " , ", nil, true},
	}

	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			got, err := parseOrigins(testCase.input)
			if (err != nil) != testCase.wantErr {
				t.Fatalf("err = %v, want error = %v", err, testCase.wantErr)
			}
			if !slices.Equal(got, testCase.want) {
				t.Errorf("origins = %q, want %q", got, testCase.want)
			}
		})
	}
}

func TestParseBool(t *testing.T) {
	testCases := []struct {
		input   string
		want    bool
		wantErr bool
	}{
		{"true", true, false},
		{"false", false, false},
		{" FALSE ", false, false},
		{"1", true, false},
		{"0", false, false},
		{"ture", false, true},
		{"yes", false, true},
		{"", false, true},
	}

	for _, testCase := range testCases {
		t.Run(testCase.input, func(t *testing.T) {
			got, err := parseBool("COOKIE_SECURE", testCase.input)
			if (err != nil) != testCase.wantErr {
				t.Fatalf("err = %v, want error = %v", err, testCase.wantErr)
			}
			if got != testCase.want {
				t.Errorf("got %v, want %v", got, testCase.want)
			}
		})
	}
}

func TestParseOriginSecret(t *testing.T) {
	long := strings.Repeat("a", minOriginSecretLen)
	testCases := []struct {
		name    string
		input   string
		want    string
		wantErr bool
	}{
		{"empty turns the check off", "", "", false},
		{"only spaces is empty", "   ", "", false},
		{"long enough", long, long, false},
		{"spaces around are trimmed", " " + long + " ", long, false},
		{"one short", long[1:], "", true},
	}

	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			got, err := parseOriginSecret(testCase.input)
			if (err != nil) != testCase.wantErr {
				t.Fatalf("err = %v, want error = %v", err, testCase.wantErr)
			}
			if got != testCase.want {
				t.Errorf("got %q, want %q", got, testCase.want)
			}
		})
	}
}

func TestLoadGoogle(t *testing.T) {
	t.Setenv("JWT_SECRET", "test-secret")
	t.Setenv("GOOGLE_CLIENT_ID", "id.apps.googleusercontent.com")
	t.Setenv("GOOGLE_CLIENT_SECRET", "")
	if _, err := Load(); err == nil {
		t.Error("client ID without a secret: want an error")
	}

	t.Setenv("GOOGLE_CLIENT_SECRET", "the-secret")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.GoogleRedirectURL != defaultGoogleRedirectURL {
		t.Errorf("GoogleRedirectURL = %q, want the default %q", cfg.GoogleRedirectURL, defaultGoogleRedirectURL)
	}
}
