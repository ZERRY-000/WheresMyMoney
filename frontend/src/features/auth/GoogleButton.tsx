// Sign in with Google: a link, not a fetch, because the browser itself goes to Google and
// back (api GOOGLE_LOGIN_URL). Styled after Google's branding guidelines: white, the
// four-colour "G", the words "Sign in with Google" / "Sign up with Google", and the
// rectangular shape with square corners, like the app's other buttons.

/** Google's "G" logo, as the branding guidelines give it. */
function GoogleLogo() {
  return (
    <svg aria-hidden viewBox="0 0 48 48" className="size-5 shrink-0">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  )
}

export function GoogleButton({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      className="flex h-11 w-full max-w-[320px] select-none items-center justify-center gap-3 border border-[#747775] bg-white px-4 text-base font-medium text-[#1f1f1f] transition-colors hover:bg-neutral-50"
    >
      <GoogleLogo />
      {label}
    </a>
  )
}

/** "or" between the password form and the Google button. */
export function OrDivider() {
  return (
    <div aria-hidden className="mt-4 flex w-full select-none items-center gap-3 text-sm text-neutral-500">
      <span className="h-px flex-1 bg-neutral-300" />
      or
      <span className="h-px flex-1 bg-neutral-300" />
    </div>
  )
}
