package config

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"

	"github.com/joho/godotenv"
)

const (
	defaultDatabaseURL = "postgres://postgres:postgres@localhost:5432/wheresmymoney"
	defaultPort        = "1323"
	// Vite's dev server; the frontend runs on another origin, so the browser needs CORS
	defaultCORSOrigins = "http://localhost:5173"
	// ORIGIN_SECRET is compared against a header anyone can send, so it must be too long to guess
	minOriginSecretLen = 32
	// the Google callback through Vite's /api proxy
	defaultGoogleRedirectURL = "http://localhost:5173/api/auth/google/callback"
	defaultGeminiModel       = "gemini-flash-lite-latest"
)

type Config struct {
	DatabaseURL string
	Port        string
	JWTSecret   string
	CORSOrigins []string // origins allowed to call the API from a browser
	// CookieSecure sets Secure on the token cookie. Chrome and Firefox accept Secure cookies
	// on http://localhost, so it stays true in dev; set COOKIE_SECURE=false only for Safari.
	CookieSecure bool
	// OriginSecret, when set, is the value the proxy in front (Vercel) sends in X-Origin-Secret.
	// Requests without it are refused (403), so nothing reaches the API around Vercel.
	// Empty (local, CI): no check.
	OriginSecret string
	// Sign in with Google: the OAuth client from Google Cloud Console. GoogleClientID empty
	// (CI, e2e) turns it off; set, the secret is required too. GoogleRedirectURL is the
	// callback as the browser reaches it (through the frontend's /api proxy), and must be one
	// of the client's "Authorized redirect URIs" exactly.
	GoogleClientID     string
	GoogleClientSecret string
	GoogleRedirectURL  string
	// Read with AI (POST /notebooks/:id/transactions/extract): a Gemini API key from Google AI
	// Studio. Empty (CI, e2e) turns it off: the route answers 503. GeminiModel is the model id;
	// the default alias follows Google's newest Flash-Lite, which reads pictures and PDFs and
	// has the largest free quota.
	GeminiAPIKey string
	GeminiModel  string
}

func Load() (*Config, error) {
	// load .env if present; variables already set in the environment win
	_ = godotenv.Load()

	origins, err := parseOrigins(getEnv("CORS_ORIGINS", defaultCORSOrigins))
	if err != nil {
		return nil, err
	}
	cookieSecure, err := parseBool("COOKIE_SECURE", getEnv("COOKIE_SECURE", "true"))
	if err != nil {
		return nil, err
	}
	originSecret, err := parseOriginSecret(os.Getenv("ORIGIN_SECRET"))
	if err != nil {
		return nil, err
	}
	cfg := &Config{
		DatabaseURL:  getEnv("DATABASE_URL", defaultDatabaseURL),
		Port:         getEnv("PORT", defaultPort),
		JWTSecret:    os.Getenv("JWT_SECRET"),
		CORSOrigins:  origins,
		CookieSecure: cookieSecure,
		OriginSecret: originSecret,

		GoogleClientID:     strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_ID")),
		GoogleClientSecret: strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_SECRET")),
		GoogleRedirectURL:  getEnv("GOOGLE_REDIRECT_URL", defaultGoogleRedirectURL),

		GeminiAPIKey: strings.TrimSpace(os.Getenv("GEMINI_API_KEY")),
		GeminiModel:  strings.TrimSpace(getEnv("GEMINI_MODEL", defaultGeminiModel)),
	}
	if cfg.JWTSecret == "" {
		return nil, errors.New("JWT_SECRET is required")
	}
	if cfg.GoogleClientID != "" && cfg.GoogleClientSecret == "" {
		return nil, errors.New("GOOGLE_CLIENT_SECRET is required when GOOGLE_CLIENT_ID is set")
	}
	return cfg, nil
}

// parseOrigins splits a comma-separated CORS_ORIGINS value. Each origin must be exactly
// scheme://host[:port] (what a browser sends in the Origin header), and "*" is refused,
// so a typo fails at startup instead of silently blocking or opening the API.
func parseOrigins(s string) ([]string, error) {
	var origins []string
	for _, o := range strings.Split(s, ",") {
		o = strings.TrimSpace(o)
		if o == "" {
			continue
		}
		if o == "*" {
			return nil, errors.New("CORS_ORIGINS must list origins, not *")
		}
		u, err := url.Parse(o)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" ||
			u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.User != nil {
			return nil, fmt.Errorf("CORS_ORIGINS: %q is not an origin like http://localhost:5173", o)
		}
		origins = append(origins, o)
	}
	if len(origins) == 0 {
		return nil, errors.New("CORS_ORIGINS must list at least one origin")
	}
	return origins, nil
}

// parseOriginSecret allows an empty value (check off) but refuses a short one, so a weak
// secret stops startup instead of guarding the API with something guessable. The length
// error never prints the value.
func parseOriginSecret(s string) (string, error) {
	s = strings.TrimSpace(s)
	if s != "" && len(s) < minOriginSecretLen {
		return "", fmt.Errorf("ORIGIN_SECRET must be at least %d characters (openssl rand -hex 32)", minOriginSecretLen)
	}
	return s, nil
}

// parseBool accepts what strconv.ParseBool does (true/false, 1/0, t/f …) and names the
// variable in the error, so a typo like "ture" stops startup instead of picking a default.
func parseBool(key, s string) (bool, error) {
	b, err := strconv.ParseBool(strings.TrimSpace(s))
	if err != nil {
		return false, fmt.Errorf("%s: %q is not true or false", key, s)
	}
	return b, nil
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
