package middleware

import (
	"crypto/subtle"
	"net/http"

	"github.com/labstack/echo/v5"
)

// HeaderOriginSecret is the header the proxy in front (Vercel, see frontend/vercel.json)
// sets on every request it forwards. The value is ORIGIN_SECRET, kept in Vercel and Lambda.
const HeaderOriginSecret = "X-Origin-Secret"

// RequireOriginSecret refuses (403) any request that didn't come through the proxy, e.g. one
// sent straight to the Lambda Function URL. Only then can the API trust the client IP the
// proxy puts in X-Real-IP: a direct caller could write anything there.
// An empty secret turns the check off (local, CI). /healthz is always let through: the
// Lambda Web Adapter calls it from inside the sandbox, without the header.
func RequireOriginSecret(secret string) echo.MiddlewareFunc {
	want := []byte(secret)
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			if secret == "" || c.Request().URL.Path == "/healthz" {
				return next(c)
			}
			got := []byte(c.Request().Header.Get(HeaderOriginSecret))
			// takes as long for a wrong first byte as for a wrong last one, so response
			// times don't reveal how much of a guess was right
			if subtle.ConstantTimeCompare(got, want) != 1 {
				return echo.NewHTTPError(http.StatusForbidden, "forbidden")
			}
			return next(c)
		}
	}
}
