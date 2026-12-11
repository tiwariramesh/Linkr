import type { ReactNode } from 'react';
import { Link } from 'react-router';

// Terms of Service and Privacy Policy. Linkr is self-hosted, so "the operator" is whoever runs the
// server you signed up on; these pages say what the software does with your data.

const UPDATED = '1 December 2026';

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="bg-background min-h-svh px-4 py-10 sm:px-8">
      <article className="mx-auto grid max-w-2xl gap-5 text-[15px] leading-relaxed [&_h2]:mt-4 [&_h2]:text-lg [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_ul]:grid [&_ul]:gap-1.5">
        <Link to="/login" className="flex items-center gap-2 font-semibold">
          <img src="/logo.svg" alt="" className="size-7" /> Linkr
        </Link>
        <header>
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="text-muted-foreground mt-1 text-sm">Last updated {UPDATED}</p>
        </header>
        {children}
        <footer className="text-muted-foreground border-t pt-4 text-sm">
          <Link to="/terms" className="hover:text-foreground underline underline-offset-4">
            Terms of Service
          </Link>
          {' · '}
          <Link to="/privacy" className="hover:text-foreground underline underline-offset-4">
            Privacy Policy
          </Link>
          {' · '}
          <Link to="/login" className="hover:text-foreground underline underline-offset-4">
            Sign in
          </Link>
        </footer>
      </article>
    </div>
  );
}

export function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <p>
        Linkr is open-source software for keeping links, notes and files in spaces. Each Linkr server is run by its own
        operator (often the person who installed it). By creating an account or signing in, you agree to these terms.
      </p>
      <h2>Your account</h2>
      <ul>
        <li>Keep your password private. You are responsible for what happens under your account.</li>
        <li>You can delete your account at any time in Settings. Deleting it removes your spaces and content.</li>
      </ul>
      <h2>Your content</h2>
      <ul>
        <li>What you save stays yours. The operator only stores it so the app can show and sync it.</li>
        <li>
          Only save content you have the right to keep and share. Do not use Linkr for anything illegal, harmful or
          abusive.
        </li>
        <li>
          When you share a space or publish a folder link, the people you share with can see that content, and editors
          can change it.
        </li>
      </ul>
      <h2>Optional services</h2>
      <p>
        AI features and Google sign-in only work when you or the operator turn them on. They are provided by those
        companies under their own terms.
      </p>
      <h2>No warranty</h2>
      <p>
        Linkr is provided &quot;as is&quot;, without warranty of any kind, as set out in its MIT licence. Keep your own
        backups of anything important. The operator may change or stop the service and may suspend accounts that break
        these terms.
      </p>
      <h2>Changes</h2>
      <p>These terms may be updated. The date above shows the latest version.</p>
    </LegalPage>
  );
}

export function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        Linkr runs on its operator&apos;s own computer or server. Your data is stored there, not with the authors of
        Linkr, and it is not sold or used for advertising.
      </p>
      <h2>What is stored</h2>
      <ul>
        <li>Your account: username, email and a salted, hashed password (never the password itself).</li>
        <li>What you add: links, notes, files, highlights, spaces and folders, and their change history.</li>
        <li>Sign-in sessions: a session cookie, your IP address and browser name, so you can see and end sessions.</li>
        <li>AI keys you enter are encrypted before they are stored and are never sent back to the browser.</li>
      </ul>
      <h2>What leaves the server</h2>
      <ul>
        <li>When you save a link, the server fetches that page to read its title, picture and text.</li>
        <li>If you turn on AI, the text you ask about is sent to the AI provider you chose.</li>
        <li>If you use Google sign-in, Google tells Linkr your name and email.</li>
        <li>Linkr checks GitHub for new versions. It uses no analytics or tracking scripts.</li>
      </ul>
      <h2>Cookies</h2>
      <p>Linkr uses only the cookies it needs to keep you signed in.</p>
      <h2>Your choices</h2>
      <ul>
        <li>Export your notes at any time, and delete items, spaces or your whole account in Settings.</li>
        <li>For questions about a particular server, contact the person who runs it.</li>
      </ul>
    </LegalPage>
  );
}
