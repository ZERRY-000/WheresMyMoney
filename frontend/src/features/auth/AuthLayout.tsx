import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { Navbar } from '@/components/Navbar'

// Figma: Desktop - 2 (1:81) = navbar-no-reg + left-landing-page + right-landing-page.
// Register and Login share it; only the form on the right changes.
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col bg-white">
      <Navbar variant="guest" />

      <main className="grid flex-1 max-md:grid-rows-[auto_1fr] lg:grid-cols-2">
        {/* left-landing-page */}
        <section className="flex select-none flex-col">
          <div className="relative z-10 flex flex-col items-center justify-center gap-[15px] bg-mint px-4 pb-10 pt-10 drop-shadow-[0_4px_2px_rgba(0,0,0,0.5)] lg:h-[512px] lg:pb-0 lg:pt-8">
            <h1 className="w-full max-w-[600px] text-5xl font-black leading-[1.1] text-black lg:text-[64px] lg:leading-[72px]">
              Wheres
              <br />
              MyMoney
            </h1>
            <p className="w-full max-w-[600px] text-lg text-black lg:text-2xl">
              “Track your money so it cannot walk away from you.”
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
        <section
          id="auth"
          className="flex flex-col items-center justify-start bg-paper px-4 pb-16 pt-8 md:justify-center md:pt-16"
        >
          {children}
          {/* Google's consent screen checks that the home page links to the privacy policy */}
          <Link to="/privacy" className="mt-6 select-none text-xs text-neutral-500 underline underline-offset-4 hover:text-black">
            Privacy policy
          </Link>
        </section>
      </main>
    </div>
  )
}
