package middleware

import (
	"net/http"
	"slices"

	"github.com/labstack/echo/v5"
)

// SameOriginWrites blocks CSRF: the browser sends the token cookie on its own, so a
// write (POST, PUT, DELETE) from a page on another origin is refused with 403.
// Browsers always send Origin on cross-origin writes; a request without it (curl, Bruno)
// isn't from another site's page, so it passes.
func SameOriginWrites(allowedOrigins []string) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			switch c.Request().Method {
			case http.MethodGet, http.MethodHead, http.MethodOptions:
				return next(c)
			}
			origin := c.Request().Header.Get(echo.HeaderOrigin)
			if origin != "" && !slices.Contains(allowedOrigins, origin) {
				return echo.NewHTTPError(http.StatusForbidden, "origin not allowed")
			}
			return next(c)
		}
	}
}
