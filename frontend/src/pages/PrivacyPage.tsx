import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { Navbar } from '@/components/Navbar'

// Not in the Figma draft. Google's OAuth consent screen needs a privacy policy link before
// the app can be published, and the page must say what the app really does with the data:
// keep it in step with the backend (what users rows hold, soft delete, the cookies).
const ISSUES_URL = 'https://github.com/ZERRY-000/WheresMyMoney/issues'
const UPDATED = '13 December 2026'

export function PrivacyPage() {
  return (
    <div className="flex min-h-svh flex-col bg-paper">
      <Navbar variant="guest" />

      <main className="mx-auto w-full max-w-[720px] px-4 pb-16 pt-8 text-black">
        <h1 className="text-[28px] font-bold">Privacy policy</h1>
        <p className="mt-1 text-sm text-neutral-500">Last updated {UPDATED}</p>

        <p className="mt-6">
          WheresMyMoney is a small personal expense tracker run as a hobby project. This page says what it stores
          about you and why.
        </p>

        <Section title="What we store">
          <ul className="list-disc space-y-1 pl-5">
            <li>Your email address and username.</li>
            <li>A hash of your password, if you set one (never the password itself).</li>
            <li>
              If you sign in with Google: your Google account ID, plus the email and name Google sends us. We ask Google
              only for your basic profile and email, nothing else from your Google account.
            </li>
            <li>The categories and transactions you enter.</li>
            <li>A count of failed logins per email, to slow down password guessing. It is deleted within a day.</li>
          </ul>
        </Section>

        <Section title="How we use it">
          <p>
            Only to let you sign in and to show you your own records. We don’t sell it, share it with anyone, show
            ads, or use analytics or tracking.
          </p>
        </Section>

        <Section title="Read with AI">
          <p>
            If you use Read with AI, the note, picture or PDF you give it, with the names of your categories, is sent
            to Google’s Gemini API to find the transactions in it. We use Gemini’s free tier, where Google may keep
            what is sent and use it to improve its products, and people at Google may read it. Leave out what you
            don’t want to share, such as account numbers. We don’t keep the file; only the rows you choose to save are
            stored. Nothing is sent to Google unless you use this feature.
          </p>
        </Section>

        <Section title="Cookies">
          <p>
            One cookie keeps you logged in. Signing in with Google also sets a few short-lived cookies that protect
            the sign-in and are removed when it finishes. None of them are used for tracking.
          </p>
        </Section>

        <Section title="Where it is kept">
          <p>
            The website is hosted on Vercel, the API runs on AWS in Singapore, and the database is on Neon (AWS,
            Singapore). These services hold the data only to run the app.
          </p>
        </Section>

        <Section title="Deleting your account">
          <p>
            On the Account page, choose Delete account. You are logged out and can no longer sign in with that
            account, and its records are no longer shown. The records are kept in the database after that; to have
            them erased completely, ask us below.
          </p>
        </Section>

        <Section title="Contact">
          <p>
            Questions or erasure requests:{' '}
            <a href={ISSUES_URL} className="font-medium underline underline-offset-4 hover:text-lime-text">
              open an issue on GitHub
            </a>
            .
          </p>
        </Section>

        <p className="mt-10 text-sm">
          <Link to="/" className="font-medium underline underline-offset-4 hover:text-lime-text">
            Back to WheresMyMoney
          </Link>
        </p>
      </main>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="mb-2 text-xl font-bold">{title}</h2>
      {children}
    </section>
  )
}
