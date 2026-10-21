package middleware

import (
	"net/http"
	"strings"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/labstack/echo/v5"
)

const userIDKey = "userID"

// JWT verifies the Bearer token and stores the user id in the context.
func JWT(secret string) echo.MiddlewareFunc {
	key := []byte(secret)
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			tokenStr, ok := strings.CutPrefix(c.Request().Header.Get("Authorization"), "Bearer ")
			if !ok || tokenStr == "" {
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
