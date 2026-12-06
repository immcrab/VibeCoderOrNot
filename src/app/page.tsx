'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { GitHubToken } from '../components';
import { parseTarget } from '../../worker/scanner/target.ts';

const EXAMPLES = [
  ['sindresorhus/is', 'Scan one repository', 'sindresorhus/is'],
  ['octocat/Spoon-Knife', 'A tiny demo repository', 'https://github.com/octocat/Spoon-Knife'],
  ['octocat', 'Scan a whole account', 'octocat'],
] as const;

const HOW_IT_WORKS = [
  ['Scan', 'Repo tree, up to 30 source files and the last 100 commits from GitHub. Dependencies, build output and generated files are skipped.'],
  ['Detect', '16 indicators for AI-style patterns (narrating comments, placeholder text, emoji logs) and human ones (hacks, debug leftovers, messy history).'],
  ['Review', 'An NVIDIA model reads the code and quotes the exact lines behind its judgment. Quotes not found in the file are discarded.'],
  ['Score', 'Both sources combine into a 0–100% estimate with a confidence level, every piece of evidence linked to GitHub.'],
] as const;

export default function Home() {
  const router = useRouter();
  const [input, setInput] = useState('');
  const [error, setError] = useState('');

  function go(value: string) {
    const target = parseTarget(value);
    if (!target) return setError('Enter a GitHub username or a repository URL like github.com/owner/repo.');
    router.push(
      target.type === 'repo'
        ? `/repo/?r=${encodeURIComponent(`${target.owner}/${target.repo}`)}`
        : `/results/?u=${encodeURIComponent(target.username)}`,
    );
  }

  return (
    <div className="mx-auto max-w-2xl pt-16">
      <h1 className="text-center text-5xl">Vibe coded, or not?</h1>
      <p className="mt-4 text-center text-neutral-400">
        Paste a GitHub repository or username. See how much of the code looks AI-written, and exactly why.
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          go(input);
        }}
        className="mt-10 rounded-xl border border-neutral-800 bg-neutral-900 focus-within:border-neutral-600"
      >
        <label htmlFor="target" className="sr-only">
          GitHub username or repository URL
        </label>
        <input
          id="target"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setError('');
          }}
          placeholder="username or https://github.com/owner/repo"
          className="w-full bg-transparent px-4 pt-4 pb-6 outline-none placeholder:text-neutral-500"
          autoFocus
        />
        <div className="flex items-center justify-between border-t border-neutral-800 px-3 py-2 text-sm text-neutral-400">
          <span>GitHub · NVIDIA model</span>
          <button className="btn-primary px-4 py-1.5 text-sm">Analyze</button>
        </div>
      </form>
      {error && <p className="mt-3 text-sm text-red-400">{error}</p>}

      <ul className="mt-4">
        {EXAMPLES.map(([label, hint, value]) => (
          <li key={label} className="border-b border-neutral-800">
            <button onClick={() => go(value)} className="flex w-full items-baseline gap-3 px-2 py-3 text-left hover:bg-neutral-900/60">
              <span className="font-medium text-neutral-100">{label}</span>
              <span className="text-sm text-neutral-400">{hint}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-6 md:hidden">
        <GitHubToken />
      </div>

      <h2 className="mt-20 text-3xl">How it works</h2>
      <ol className="mt-4">
        {HOW_IT_WORKS.map(([title, text], i) => (
          <li key={title} className="flex gap-4 border-b border-neutral-800 py-4">
            <span className="w-6 shrink-0 font-serif text-xl font-light text-neutral-500">{i + 1}</span>
            <div>
              <div className="font-medium">{title}</div>
              <p className="mt-1 text-sm leading-relaxed text-neutral-400">{text}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-8 grid grid-cols-5 overflow-hidden rounded-lg border border-neutral-800 text-center text-xs">
        {[
          ['0–20%', 'Mostly human', 'text-emerald-400'],
          ['20–40%', 'Some AI signals', 'text-emerald-300'],
          ['40–60%', 'Mixed', 'text-orange-300'],
          ['60–80%', 'Strong AI signals', 'text-red-400'],
          ['80–100%', 'Very strong', 'text-red-500'],
        ].map(([range, label, color]) => (
          <div key={range} className="border-r border-neutral-800 p-3 last:border-r-0">
            <div className={`font-medium ${color}`}>{range}</div>
            <div className="mt-0.5 text-neutral-500">{label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
