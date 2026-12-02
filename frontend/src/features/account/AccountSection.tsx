import { useId, type InputHTMLAttributes, type ReactNode } from 'react'

import { PasswordInput, UnderlineInput } from '@/features/auth/AuthInputs'
import { cn } from '@/lib/utils'

// Not drafted. One bordered card per part of the account page; the title has the lime
// offset copy of the dialog titles, light red for the danger zone.
export function AccountSection({
  title,
  danger = false,
  children,
}: {
  title: string
  danger?: boolean
  children: ReactNode
}) {
  const id = useId()
  return (
    <section
      aria-labelledby={id}
      className={cn('flex flex-col gap-4 border-2 bg-white px-6 pb-8 pt-6', danger ? 'border-red-600' : 'border-black')}
    >
      <h2
        id={id}
        className={cn(
          'select-none text-[28px] font-bold leading-[36px] text-black',
          danger ? '[text-shadow:3px_3px_0_var(--color-red-200)]' : '[text-shadow:3px_3px_0_var(--color-lime)]',
        )}
      >
        {title}
      </h2>
      {children}
    </section>
  )
}

/**
 * An UnderlineInput with its label shown above it and its own error under it. The input's
 * accessible name is `label` (UnderlineInput sets aria-label from the placeholder), so the
 * caption above is aria-hidden to avoid reading it twice.
 */
export function AccountField({
  label,
  error,
  password = false,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'placeholder'> & { label: string; error?: string | null; password?: boolean }) {
  const errorId = useId()
  const inputProps = {
    ...props,
    placeholder: label,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? errorId : undefined,
  }
  return (
    <div className="flex w-full flex-col gap-1">
      <span aria-hidden className="select-none text-sm text-neutral-500">
        {label}
      </span>
      {password ? <PasswordInput {...inputProps} /> : <UnderlineInput {...inputProps} />}
      {error && (
        <p id={errorId} role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  )
}
