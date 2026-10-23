package config

import (
	"slices"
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
