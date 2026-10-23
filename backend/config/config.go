package config

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"

	"github.com/joho/godotenv"
)

const (
	defaultDatabaseURL = "postgres://postgres:postgres@localhost:5432/wheresmymoney"
	defaultPort        = "1323"
	// Vite's dev server; the frontend runs on another origin, so the browser needs CORS
	defaultCORSOrigins = "http://localhost:5173"
)

type Config struct {
	DatabaseURL string
	Port        string
	JWTSecret   string
	CORSOrigins []string // origins allowed to call the API from a browser
}

func Load() (*Config, error) {
	// load .env if present; variables already set in the environment win
	_ = godotenv.Load()

	origins, err := parseOrigins(getEnv("CORS_ORIGINS", defaultCORSOrigins))
	if err != nil {
		return nil, err
	}
	cfg := &Config{
		DatabaseURL: getEnv("DATABASE_URL", defaultDatabaseURL),
		Port:        getEnv("PORT", defaultPort),
		JWTSecret:   os.Getenv("JWT_SECRET"),
		CORSOrigins: origins,
	}
	if cfg.JWTSecret == "" {
		return nil, errors.New("JWT_SECRET is required")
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

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
