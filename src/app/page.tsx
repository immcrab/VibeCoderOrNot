'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { parseTarget } from '../../worker/scanner/target.ts';

export default function Home() {
  const router = useRouter();
  const [input, setInput] = useState('');
  const [error, setError] = useState('');

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const target = parseTarget(input);
    if (!target) return setError('Enter a GitHub username or a repository URL like github.com/owner/repo.');
    router.push(
      target.type === 'repo'
        ? `/repo/?r=${encodeURIComponent(`${target.owner}/${target.repo}`)}`
        : `/results/?u=${encodeURIComponent(target.username)}`,
    );
  }

  return (
    <div className="pt-16 text-center">
      <h1 className="text-4xl font-bold">
        VibeCoder<span className="text-red-500">OrNot</span>
      </h1>
      <p className="mt-3 text-neutral-400">Estimate how much AI was used to write a GitHub account or repository.</p>
      <form onSubmit={submit} className="mx-auto mt-8 flex max-w-xl gap-2">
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
          className="flex-1 rounded border border-neutral-700 bg-neutral-900 px-3 py-2 outline-none focus:border-red-500"
        />
        <button className="rounded bg-red-600 px-5 py-2 font-semibold hover:bg-red-500">Analyze</button>
      </form>
      {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
      <p className="mx-auto mt-10 max-w-xl text-xs text-neutral-500">
        Results are estimates from code indicators and an AI model. They are not proof of how code was written.
      </p>
    </div>
  );
}
