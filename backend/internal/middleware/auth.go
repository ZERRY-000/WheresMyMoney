package middleware

import (
	"context"
	"net/http"
	"strings"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/labstack/echo/v5"
)

const userIDKey = "userID"

// TokenCookie is the name of the httpOnly cookie that login sets for the browser.
const TokenCookie = "token"

// tokenFrom returns the JWT of the request. An Authorization header wins and must be
// "Bearer <token>" (Bruno, curl); only without it is the cookie used (the browser).
func tokenFrom(c *echo.Context) (string, bool) {
	if header := c.Request().Header.Get("Authorization"); header != "" {
		tokenStr, ok := strings.CutPrefix(header, "Bearer ")
		return tokenStr, ok && tokenStr != ""
	}
	cookie, err := c.Cookie(TokenCookie)
	if err != nil || cookie.Value == "" {
		return "", false
	}
	return cookie.Value, true
}

// UserChecker tells JWT whether the token's user still exists (service.UserService).
type UserChecker interface {
	IsActive(ctx context.Context, id uuid.UUID) (bool, error)
}

// JWT verifies the token (Bearer header or cookie), checks that its user hasn't been
// deleted, and stores the user id in the context.
func JWT(secret string, users UserChecker) echo.MiddlewareFunc {
	key := []byte(secret)
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			tokenStr, ok := tokenFrom(c)
			if !ok {
				return echo.NewHTTPError(http.StatusUnauthorized, "missing or malformed token")
			}

			var claims jwt.RegisteredClaims
			_, err := jwt.ParseWithClaims(tokenStr, &claims,
				func(*jwt.Token) (any, error) { return key, nil },
				// only accept HS256, so a token can't pick another alg (e.g. "none")
				jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
				jwt.WithExpirationRequired(),
			)
			if err != nil {
				return echo.NewHTTPError(http.StatusUnauthorized, "invalid or expired token")
			}

			id, err := uuid.Parse(claims.Subject)
			if err != nil {
				return echo.NewHTTPError(http.StatusUnauthorized, "invalid token subject")
			}
			// a signed token outlives its user (24h), so ask the DB on every request
			active, err := users.IsActive(c.Request().Context(), id)
			if err != nil {
				return err // 500
			}
			if !active {
				return echo.NewHTTPError(http.StatusUnauthorized, "user no longer exists")
			}
			c.Set(userIDKey, id)
			return next(c)
		}
	}
}

// UserID returns the id stored by JWT. Only valid on routes behind JWT.
func UserID(c *echo.Context) uuid.UUID {
	id, _ := c.Get(userIDKey).(uuid.UUID)
	return id
}
