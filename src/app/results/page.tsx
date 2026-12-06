'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Bar, ScoreHero, scoreColor, Spinner, Stat, useElapsed } from '../../components';
import { analyzeRepo, getSummary, getUserRepos, type AccountSummary, type RepoSummary } from '../../lib/api';

// Matches the Worker's /api/summary limit, so "select all" always produces a summary.
const MAX_SELECTED = 500;
const DEFAULT_SELECTED = 10;

const repoLink = (fullName: string) => `/repo/?r=${encodeURIComponent(fullName)}`;

type RepoStatus =
  | { state: 'queued' }
  | { state: 'running' }
  | { state: 'done'; score: number | null; files: number; lines: number }
  | { state: 'failed'; error: string };

function StatusRow({ name, status }: { name: string; status: RepoStatus }) {
  return (
    <li className="flex items-center justify-between gap-4 border-t border-neutral-800/70 px-4 py-2.5 text-sm first:border-t-0">
      <span className="font-mono text-xs">{name}</span>
      {status.state === 'queued' && <span className="text-neutral-600">queued</span>}
      {status.state === 'running' && <Spinner text="scanning files…" />}
      {status.state === 'failed' && <span className="text-red-400">{status.error}</span>}
      {status.state === 'done' && (
        <span className="flex items-center gap-3 text-neutral-400">
          {status.files} files · {status.lines.toLocaleString()} lines
          <span className={`w-12 text-right font-semibold ${scoreColor(status.score)}`}>{status.score === null ? '—' : `${status.score}%`}</span>
        </span>
      )}
    </li>
  );
}

function AccountPage() {
  const username = useSearchParams().get('u') ?? '';
  const [repos, setRepos] = useState<RepoSummary[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [statuses, setStatuses] = useState<[string, RepoStatus][] | null>(null);
  const [summary, setSummary] = useState<AccountSummary | null>(null);
  const [error, setError] = useState('');
  const elapsed = useElapsed(statuses !== null && summary === null);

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

  function selectAll() {
    setSelected(new Set(repos?.slice(0, MAX_SELECTED).map((r) => r.fullName) ?? []));
  }

  async function analyzeSelected() {
    const list = [...selected];
    const current: [string, RepoStatus][] = list.map((name) => [name, { state: 'queued' }]);
    const update = (i: number, status: RepoStatus) => {
      current[i] = [list[i], status];
      setStatuses([...current]);
    };
    setSummary(null);
    setStatuses([...current]);
    for (let i = 0; i < list.length; i++) {
      update(i, { state: 'running' });
      try {
        const report = await analyzeRepo(list[i]);
        update(i, { state: 'done', score: report.score, files: report.stats.filesAnalyzed, lines: report.stats.linesAnalyzed });
      } catch (err) {
        update(i, { state: 'failed', error: (err as Error).message });
      }
    }
    try {
      setSummary(await getSummary(username, list));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (error) return <div className="card border-red-900/60 p-6 text-red-400">Error: {error}</div>;
  if (!repos) return <Spinner text={`Loading public repositories of ${username}…`} />;

  const allSelected = repos.length > 0 && repos.every((r) => selected.has(r.fullName));

  const header = (
    <div className="flex items-center gap-4">
      <img src={`https://github.com/${username}.png?size=96`} alt="" className="h-14 w-14 rounded-full border border-neutral-800" />
      <div>
        <a href={`https://github.com/${username}`} target="_blank" rel="noreferrer" className="font-serif text-3xl font-light hover:text-white">
          {username} ↗
        </a>
        <div className="text-sm text-neutral-400">{repos.length} public repositories</div>
      </div>
    </div>
  );

  if (statuses && !summary) {
    const done = statuses.filter(([, s]) => s.state === 'done' || s.state === 'failed').length;
    return (
      <div>
        {header}
        <div className="card mt-6 p-5">
          <div className="flex items-center justify-between text-sm">
            <span>
              Analyzed {done} of {statuses.length} repositories
            </span>
            <span className="text-neutral-500">{elapsed}s</span>
          </div>
          <div className="mt-3">
            <Bar value={(done / statuses.length) * 100} />
          </div>
        </div>
        <ul className="card mt-4">
          {statuses.map(([name, status]) => (
            <StatusRow key={name} name={name} status={status} />
          ))}
        </ul>
      </div>
    );
  }

  if (summary && statuses) {
    const failures = statuses.filter(([, s]) => s.state === 'failed') as [string, { state: 'failed'; error: string }][];
    return (
      <div>
        {header}
        <div className="mt-6">
          <ScoreHero score={summary.score} band={summary.band} subtitle="Weighted by lines of code analyzed in each repository." />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Repos discovered" value={repos.length} />
          <Stat label="Repos analyzed" value={summary.reposAnalyzed} />
          <Stat
            label="Most AI-like"
            value={summary.highest ? <Link href={repoLink(summary.highest.fullName)} className="hover:text-white">{summary.highest.fullName.split('/')[1]} · {summary.highest.score}%</Link> : '—'}
          />
          <Stat
            label="Least AI-like"
            value={summary.lowest ? <Link href={repoLink(summary.lowest.fullName)} className="hover:text-white">{summary.lowest.fullName.split('/')[1]} · {summary.lowest.score}%</Link> : '—'}
          />
        </div>

        <h2 className="mt-10 text-xl font-semibold">Repositories</h2>
        <div className="mt-3 space-y-2">
          {[...summary.repos].sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).map((r) => (
            <Link key={r.fullName} href={repoLink(r.fullName)} className="card flex items-center gap-4 p-4 transition-colors hover:border-neutral-500">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{r.fullName.split('/')[1]}</div>
                <div className="text-xs text-neutral-500">
                  {r.lines.toLocaleString()} lines · confidence {r.confidence}
                </div>
              </div>
              <div className="w-40">
                <Bar value={r.score ?? 0} className={r.score === null ? 'bg-neutral-600' : r.score >= 60 ? 'bg-red-500' : r.score >= 40 ? 'bg-orange-400' : 'bg-emerald-400'} />
              </div>
              <div className={`w-12 text-right font-semibold ${scoreColor(r.score)}`}>{r.score === null ? '—' : `${r.score}%`}</div>
            </Link>
          ))}
        </div>
        {failures.map(([name, f]) => (
          <p key={name} className="mt-2 text-sm text-red-400">
            {name}: {f.error}
          </p>
        ))}

        <h2 className="mt-10 text-xl font-semibold">Patterns across the account</h2>
        {summary.findings.length === 0 && <p className="mt-2 text-sm text-neutral-500">No recurring indicators.</p>}
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {summary.findings.map((f) => (
            <div key={f.id} className="card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{f.name}</span>
                <span className={`text-xs ${f.kind === 'ai' ? 'text-red-400' : 'text-emerald-400'}`}>{f.kind === 'ai' ? 'AI signal' : 'Human signal'}</span>
              </div>
              <div className="mt-1 text-xs text-neutral-500">
                In {f.repos} of {summary.reposAnalyzed} repos · avg strength {Math.round(f.avgStrength * 100)}%
              </div>
              <div className="mt-2">
                <Bar value={(f.repos / summary.reposAnalyzed) * 100} className={f.kind === 'ai' ? 'bg-red-500' : 'bg-emerald-500'} />
              </div>
            </div>
          ))}
        </div>
        <button onClick={() => setStatuses(null)} className="mt-8 rounded-lg border border-neutral-700 px-4 py-2 text-sm hover:border-neutral-500">
          Change selection
        </button>
        <p className="mt-6 text-xs text-neutral-500">{summary.disclaimer}</p>
      </div>
    );
  }

  return (
    <div>
      {header}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-neutral-400">
          {selected.size} of {repos.length} selected. Recent original repos are preselected
          {repos.length > MAX_SELECTED ? `; up to ${MAX_SELECTED} per scan` : ''}.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={allSelected ? () => setSelected(new Set()) : selectAll}
            disabled={repos.length === 0}
            className="rounded-lg border border-neutral-700 px-4 py-2 text-sm hover:border-neutral-500 disabled:opacity-40"
          >
            {allSelected ? 'Clear selection' : repos.length > MAX_SELECTED ? `Select first ${MAX_SELECTED}` : `Select all ${repos.length}`}
          </button>
          <button
            onClick={analyzeSelected}
            disabled={selected.size === 0}
            className="btn-primary px-5 py-2 disabled:opacity-40"
          >
            Analyze {selected.size} selected
          </button>
        </div>
      </div>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        {repos.map((r) => (
          <li key={r.fullName}>
            <label
              className={`card flex h-full cursor-pointer items-start gap-3 p-4 transition-colors ${selected.has(r.fullName) ? 'border-neutral-300' : 'hover:border-neutral-600'}`}
            >
              <input type="checkbox" checked={selected.has(r.fullName)} onChange={() => toggle(r.fullName)} className="mt-1 accent-neutral-200" />
              <span className="min-w-0">
                <span className="block truncate font-semibold">{r.name}</span>
                {r.description && <span className="mt-0.5 line-clamp-2 block text-sm text-neutral-400">{r.description}</span>}
                <span className="mt-1 block text-xs text-neutral-500">
                  {[r.language, `★ ${r.stars}`, r.fork && 'fork', r.archived && 'archived', `pushed ${r.pushedAt?.slice(0, 10)}`].filter(Boolean).join(' · ')}
                </span>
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
