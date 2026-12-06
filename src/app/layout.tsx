import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: 'VibeCoderOrNot',
  description: 'Estimate how much AI was used to write a GitHub repository.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">
        <header className="border-b border-neutral-800 px-6 py-4">
          <Link href="/" className="text-lg font-bold">
            VibeCoder<span className="text-red-500">OrNot</span>
          </Link>
        </header>
        <main className="mx-auto max-w-4xl px-6 py-10">{children}</main>
      </body>
    </html>
  );
}
