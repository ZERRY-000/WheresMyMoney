import { Eye, EyeOff } from 'lucide-react'
import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'

import inputDot from '@/assets/figma/input-dot.svg'
import { Navbar } from '@/components/Navbar'

// Figma: Desktop - 2 (1:81) = navbar-no-reg + left-landing-page + right-landing-page.
export function LandingPage() {
  const navigate = useNavigate()

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    // Mockup: no backend call yet (POST /auth/register later).
    navigate('/management')
  }

  return (
    <div className="flex min-h-svh flex-col bg-white">
      <Navbar variant="guest" />

      <main className="grid flex-1 lg:grid-cols-2">
        {/* left-landing-page */}
        <section className="flex select-none flex-col">
          <div className="relative z-10 flex flex-col items-center justify-center gap-[15px] bg-mint px-4 pb-10 pt-10 drop-shadow-[0_4px_2px_rgba(0,0,0,0.5)] lg:h-[512px] lg:pb-0 lg:pt-8">
            <h1 className="w-full max-w-[600px] text-5xl font-black leading-[1.1] text-black lg:text-[64px] lg:leading-[72px]">
              Wheres
              <br />
              MyMoney
            </h1>
            <p className="w-full max-w-[600px] text-lg text-black lg:text-2xl">
              “text description the objective of this application Lorem ipsum dolor sit amet, consectetur adipiscing
              elit. Morbi a congue ipsum. Donec commodo egestas rutrum. ”
            </p>
          </div>
          <div className="hidden flex-1 lg:flex">
            <div className="w-1/2 bg-leaf-1 shadow-[4px_0_4px_rgba(0,0,0,0.25)]" />
            <div className="flex w-1/2 flex-col">
              <div className="flex-1 bg-leaf-2" />
              <div className="flex-1 bg-leaf-3 shadow-[0_-4px_4px_rgba(0,0,0,0.25)]" />
            </div>
          </div>
        </section>

        {/* right-landing-page */}
        <section id="auth" className="flex items-center justify-center bg-paper px-4 py-16">
          <form onSubmit={onSubmit} className="flex w-full max-w-[480px] flex-col items-center gap-2.5">
            <h2 className="w-full select-none text-[28px] font-bold text-black">Register</h2>
            <UnderlineInput type="email" name="email" placeholder="Email" autoComplete="email" required />
            <UnderlineInput name="username" placeholder="Username" autoComplete="username" required />
            <PasswordInput name="password" placeholder="Password" autoComplete="new-password" required />
            {/* Black button with the lime block offset behind it. The draft says "Sign-in"; this form signs up. */}
            <button
              type="submit"
              className="mt-1 h-[54px] w-[140px] select-none bg-[#101010] text-2xl text-white shadow-[6px_6px_0_0_var(--color-lime)] transition-transform active:translate-x-[3px] active:translate-y-[3px] active:shadow-[3px_3px_0_0_var(--color-lime)]"
            >
              Sign up
            </button>
          </form>
        </section>
      </main>
    </div>
  )
}

// Figma: input-box = label text + grey dot, with a 1px black line under it.
function UnderlineInput({ trailing, ...props }: InputHTMLAttributes<HTMLInputElement> & { trailing?: ReactNode }) {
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
function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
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
