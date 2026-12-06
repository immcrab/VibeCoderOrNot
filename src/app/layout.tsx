import type { Metadata } from 'next';
import Link from 'next/link';
import { GitHubToken } from '../components';
import './globals.css';

export const metadata: Metadata = {
  title: 'VibeCoderOrNot',
  description: 'Estimate how much AI was used to write a GitHub repository.',
};

const EXAMPLES = [
  ['sindresorhus/is', '/repo/?r=sindresorhus%2Fis'],
  ['octocat/Spoon-Knife', '/repo/?r=octocat%2FSpoon-Knife'],
  ['octocat (account)', '/results/?u=octocat'],
] as const;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="font-sans antialiased md:flex md:min-h-screen">
        <aside className="flex items-center justify-between border-b border-neutral-800 px-4 py-3 md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0 md:flex-col md:items-stretch md:justify-start md:border-r md:border-b-0 md:py-4">
          <Link href="/" className="font-serif text-2xl font-light tracking-tight">
            VibeCoderOrNot
          </Link>
          <nav className="flex gap-4 text-sm md:mt-6 md:flex-col md:gap-1">
            <Link href="/" className="rounded-md px-2 py-1.5 text-neutral-200 hover:bg-neutral-800">
              + New scan
            </Link>
            <div className="hidden md:block">
              <div className="mt-4 px-2 text-xs uppercase tracking-wide text-neutral-500">Examples</div>
              {EXAMPLES.map(([label, href]) => (
                <Link key={href} href={href} className="block rounded-md px-2 py-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100">
                  {label}
                </Link>
              ))}
            </div>
          </nav>
          <div className="mt-4 hidden md:block">
            <GitHubToken />
          </div>
          <div className="mt-auto hidden rounded-lg border border-neutral-800 p-3 md:block">
            <div className="font-serif text-base font-light">How sure is this?</div>
            <p className="mt-1 text-xs leading-relaxed text-neutral-400">
              Scores come from code indicators and an NVIDIA model. They are estimates, not proof of authorship.
            </p>
            <a
              href="https://github.com/immcrab/VibeCoderOrNot"
              target="_blank"
              rel="noreferrer"
              className="btn-primary mt-3 block py-1.5 text-center text-sm"
            >
              Source on GitHub
            </a>
          </div>
        </aside>
        <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-10">{children}</main>
      </body>
    </html>
  );
}
