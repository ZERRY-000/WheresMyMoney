package service

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"
)

// Google's OpenID Connect endpoints, from https://accounts.google.com/.well-known/openid-configuration.
// Set here instead of fetched at startup, so a cold start makes no call to Google and the API
// still starts if Google can't be reached. The signing keys (JWKS) are fetched when the first
// ID token is checked, and again when Google rotates them.
var googleEndpoints = oidc.ProviderConfig{
	IssuerURL: "https://accounts.google.com",
	AuthURL:   "https://accounts.google.com/o/oauth2/v2/auth",
	TokenURL:  "https://oauth2.googleapis.com/token",
	JWKSURL:   "https://www.googleapis.com/oauth2/v3/certs",
}

// googleTimeout bounds each call to Google (the code exchange, a key fetch).
const googleTimeout = 10 * time.Second

// GoogleOIDC talks to Google for "Sign in with Google": it builds the URL that sends the
// browser to Google, and turns the code Google sends back into verified GoogleClaims.
// It uses the authorization code flow with PKCE, and asks only for openid, email and profile.
type GoogleOIDC struct {
	oauth    *oauth2.Config
	verifier *oidc.IDTokenVerifier
	client   *http.Client
}

// NewGoogleOIDC makes no network call. redirectURL must be one of the client's "Authorized
// redirect URIs" in Google Cloud Console, exactly.
func NewGoogleOIDC(clientID, clientSecret, redirectURL string) *GoogleOIDC {
	client := &http.Client{Timeout: googleTimeout}
	provider := googleEndpoints.NewProvider(oidc.ClientContext(context.Background(), client))
	return &GoogleOIDC{
		oauth: &oauth2.Config{
			ClientID:     clientID,
			ClientSecret: clientSecret,
			RedirectURL:  redirectURL,
			Endpoint:     provider.Endpoint(),
			Scopes:       []string{oidc.ScopeOpenID, "email", "profile"},
		},
		// checks the signature, that the token is for our client ID (aud), the issuer and expiry
		verifier: provider.Verifier(&oidc.Config{ClientID: clientID}),
		client:   client,
	}
}

// AuthCodeURL is where to send the browser. state comes back on the redirect, nonce inside the
// ID token, and only the S256 hash of verifier is sent (PKCE).
func (g *GoogleOIDC) AuthCodeURL(state, nonce, verifier string) string {
	return g.oauth.AuthCodeURL(state,
		oidc.Nonce(nonce),
		oauth2.S256ChallengeOption(verifier),
		oauth2.SetAuthURLParam("prompt", "select_account"), // let the person pick which Google account
	)
}

// Exchange trades the code for tokens (server to server, with the client secret and the PKCE
// verifier), verifies the ID token and its nonce, and returns who it names.
func (g *GoogleOIDC) Exchange(ctx context.Context, code, verifier, nonce string) (GoogleClaims, error) {
	ctx = oidc.ClientContext(ctx, g.client)
	tok, err := g.oauth.Exchange(ctx, code, oauth2.VerifierOption(verifier))
	if err != nil {
		return GoogleClaims{}, err
	}
	raw, ok := tok.Extra("id_token").(string)
	if !ok || raw == "" {
		return GoogleClaims{}, errors.New("google sent no id_token")
	}
	idToken, err := g.verifier.Verify(ctx, raw)
	if err != nil {
		return GoogleClaims{}, err
	}
	// the nonce ties the ID token to the login this browser started
	if idToken.Nonce != nonce {
		return GoogleClaims{}, errors.New("id_token nonce doesn't match")
	}
	var c struct {
		Email         string `json:"email"`
		EmailVerified bool   `json:"email_verified"`
		Name          string `json:"name"`
		HostedDomain  string `json:"hd"`
	}
	if err := idToken.Claims(&c); err != nil {
		return GoogleClaims{}, err
	}
	return GoogleClaims{
		Sub:           idToken.Subject,
		Email:         c.Email,
		EmailVerified: c.EmailVerified,
		Name:          c.Name,
		HostedDomain:  c.HostedDomain,
	}, nil
}
