/** What each ?error= the API redirects to after Google means (internal/handler/auth_google.go). */
const GOOGLE_ERRORS: Record<string, string> = {
  google: "Couldn't sign in with Google. Please try again.",
  google_cancelled: 'Google sign-in was cancelled.',
  google_email_taken:
    'This email already has an account. Log in with your password, then connect Google on the Account page.',
  google_email_unverified: "Your Google account's email isn't verified, so it can't sign up.",
  google_already_linked: 'That Google account is already connected to another account.',
}

/** The message for an ?error= code, or null if it isn't one of Google's. */
export function googleErrorMessage(code: string | null): string | null {
  return (code && GOOGLE_ERRORS[code]) || null
}
