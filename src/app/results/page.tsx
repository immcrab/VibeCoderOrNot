'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Score, scoreColor, Spinner, Stat } from '../../components';
import { analyzeRepo, getSummary, getUserRepos, type AccountSummary, type RepoSummary } from '../../lib/api';

const MAX_SELECTED = 25;
const DEFAULT_SELECTED = 10;

const repoLink = (fullName: string) => `/repo/?r=${encodeURIComponent(fullName)}`;

function AccountPage() {
  const username = useSearchParams().get('u') ?? '';
  const [repos, setRepos] = useState<RepoSummary[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number; current: string } | null>(null);
  const [failures, setFailures] = useState<{ repo: string; error: string }[]>([]);
  const [summary, setSummary] = useState<AccountSummary | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!username) return setError('No username given.');
    getUserRepos(username).then((data) => {
      setRepos(data.repos);
      // Default: most recently pushed original repositories.
      setSelected(new Set(data.repos.filter((r) => !r.fork && !r.archived).slice(0, DEFAULT_SELECTED).map((r) => r.fullName)));
    }, (err: Error) => setError(err.message));
  }, [username]);

  function toggle(fullName: string) {
    const next = new Set(selected);
    if (next.has(fullName)) next.delete(fullName);
    else if (next.size < MAX_SELECTED) next.add(fullName);
    setSelected(next);
  }

  async function analyzeSelected() {
    const list = [...selected];
    const failed: { repo: string; error: string }[] = [];
    setSummary(null);
    for (let i = 0; i < list.length; i++) {
      setProgress({ done: i, total: list.length, current: list[i] });
      try {
        await analyzeRepo(list[i]);
      } catch (err) {
        failed.push({ repo: list[i], error: (err as Error).message });
      }
    }
    setFailures(failed);
    setProgress(null);
    try {
      setSummary(await getSummary(username, list));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (error) return <p className="text-red-400">Error: {error}</p>;
  if (!repos) return <Spinner text={`Loading public repositories of ${username}…`} />;

  if (progress) {
    return (
      <div>
        <Spinner text={`Analyzing ${progress.current} (${progress.done + 1} of ${progress.total})…`} />
        <div className="mt-4 h-2 rounded bg-neutral-800">
          <div className="h-2 rounded bg-red-600" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
        </div>
      </div>
    );
  }

  if (summary) {
    return (
      <div>
        <h1 className="text-2xl font-bold">{username}</h1>
        <div className="mt-6">
          <Score score={summary.score} band={summary.band} />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Repos discovered" value={repos.length} />
          <Stat label="Repos analyzed" value={summary.reposAnalyzed} />
          <Stat
            label="Highest"
            value={summary.highest ? <Link href={repoLink(summary.highest.fullName)}>{summary.highest.fullName.split('/')[1]} ({summary.highest.score}%)</Link> : '—'}
          />
          <Stat
            label="Lowest"
            value={summary.lowest ? <Link href={repoLink(summary.lowest.fullName)}>{summary.lowest.fullName.split('/')[1]} ({summary.lowest.score}%)</Link> : '—'}
          />
        </div>

        <h2 className="mt-8 text-xl font-semibold">Repositories</h2>
        <table className="mt-2 w-full text-sm">
          <thead className="text-left text-neutral-500">
            <tr>
              <th className="py-1">Repository</th>
              <th>AI estimate</th>
              <th>Confidence</th>
              <th>Lines</th>
            </tr>
          </thead>
          <tbody>
            {[...summary.repos].sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).map((r) => (
              <tr key={r.fullName} className="border-t border-neutral-800">
                <td className="py-2">
                  <Link href={repoLink(r.fullName)} className="hover:text-red-400 underline">
                    {r.fullName}
                  </Link>
                </td>
                <td className={scoreColor(r.score)}>{r.score === null ? '—' : `${r.score}%`}</td>
                <td>{r.confidence}</td>
                <td>{r.lines.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {failures.map((f) => (
          <p key={f.repo} className="mt-2 text-sm text-red-400">
            {f.repo}: {f.error}
          </p>
        ))}

        <h2 className="mt-8 text-xl font-semibold">Account-wide findings</h2>
        {summary.findings.length === 0 && <p className="mt-2 text-sm text-neutral-500">No recurring indicators.</p>}
        <ul className="mt-2 space-y-1 text-sm">
          {summary.findings.map((f) => (
            <li key={f.id}>
              <span className={f.kind === 'ai' ? 'text-red-400' : 'text-green-400'}>{f.kind === 'ai' ? 'AI' : 'Human'}</span> · {f.name} — in{' '}
              {f.repos} of {summary.reposAnalyzed} repos (avg strength {Math.round(f.avgStrength * 100)}%)
            </li>
          ))}
        </ul>
        <button onClick={() => setSummary(null)} className="mt-8 rounded border border-neutral-700 px-4 py-2 text-sm hover:border-red-500">
          Change selection
        </button>
        <p className="mt-10 text-xs text-neutral-500">{summary.disclaimer}</p>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-bold">{username}</h1>
      <p className="mt-1 text-neutral-400">
        {repos.length} public repositories. Select up to {MAX_SELECTED} to analyze.
      </p>
      <button
        onClick={analyzeSelected}
        disabled={selected.size === 0}
        className="mt-4 rounded bg-red-600 px-5 py-2 font-semibold hover:bg-red-500 disabled:opacity-40"
      >
        Analyze {selected.size} selected
      </button>
      <ul className="mt-6 divide-y divide-neutral-800">
        {repos.map((r) => (
          <li key={r.fullName} className="py-2">
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" checked={selected.has(r.fullName)} onChange={() => toggle(r.fullName)} className="mt-1 accent-red-600" />
              <span>
                <span className="font-semibold">{r.name}</span>
                <span className="ml-2 text-xs text-neutral-500">
                  {[r.language, `★ ${r.stars}`, r.fork && 'fork', r.archived && 'archived', `pushed ${r.pushedAt?.slice(0, 10)}`].filter(Boolean).join(' · ')}
                </span>
                {r.description && <span className="block text-sm text-neutral-400">{r.description}</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <AccountPage />
    </Suspense>
  );
}
