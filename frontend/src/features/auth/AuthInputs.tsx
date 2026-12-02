import { Eye, EyeOff } from 'lucide-react'
import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

import inputDot from '@/assets/figma/input-dot.svg'
import { cn } from '@/lib/utils'

// Figma: input-box = label text + grey dot, with a 1px black line under it.
export function UnderlineInput({ trailing, ...props }: InputHTMLAttributes<HTMLInputElement> & { trailing?: ReactNode }) {
  return (
    <label className="flex w-full items-center justify-between gap-2 border-b border-black">
      <input
        {...props}
        aria-label={props.placeholder}
        className="w-full bg-transparent text-xl text-black outline-none placeholder:text-placeholder"
      />
      {trailing ?? <img src={inputDot} width={20} height={20} alt="" className="shrink-0" />}
    </label>
  )
}

// The password box swaps the dot for an eye that shows / hides what was typed.
export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [visible, setVisible] = useState(false)
  const Icon = visible ? EyeOff : Eye
  return (
    <UnderlineInput
      {...props}
      type={visible ? 'text' : 'password'}
      trailing={
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          className="shrink-0 text-placeholder transition-colors hover:text-black"
        >
          <Icon className="size-5" />
        </button>
      }
    />
  )
}

/** Black button with the lime block offset behind it. */
export function AuthButton({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={cn(
        'mt-1 h-[54px] w-[140px] select-none bg-[#101010] text-2xl text-white shadow-[6px_6px_0_0_var(--color-lime)] transition-transform active:translate-x-[3px] active:translate-y-[3px] active:shadow-[3px_3px_0_0_var(--color-lime)] disabled:cursor-wait disabled:opacity-60',
        className,
      )}
    />
  )
}

/** The backend's error under the form ("invalid email or password", ...). Not in the draft. */
export function FormError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p role="alert" className="w-full text-sm text-red-600">
      {message}
    </p>
  )
}

/** "No account yet? Register" under the form. Not in the draft. */
export function SwitchLink({ text, to, label }: { text: string; to: string; label: string }) {
  return (
    <p className="mt-4 select-none text-sm text-neutral-500">
      {text}{' '}
      <Link to={to} className="font-medium text-black underline underline-offset-4 hover:text-lime-text">
        {label}
      </Link>
    </p>
  )
}
