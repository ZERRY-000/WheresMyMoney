// The W from public/favicon.svg without its black tile. Takes the text colour; keep both paths the same.
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="96 96 320 320" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M96 256h80v80h40V176h80v160h40V96h80v320H96z" />
    </svg>
  )
}
