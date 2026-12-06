'use client';

import { useEffect, useState } from 'react';
import type { Evidence, Finding, RepoReport } from '../worker/types.ts';
import { getTokenInfo } from './lib/api';
import { loadToken, saveToken, subscribeToken, TOKEN_URL } from './lib/token';

export function scoreColor(score: number | null): string {
  if (score === null) return 'text-neutral-400';
  if (score >= 60) return 'text-red-500';
  if (score >= 40) return 'text-orange-400';
  return 'text-emerald-400';
}

function scoreStroke(score: number | null): string {
  if (score === null) return '#525252';
  if (score >= 60) return '#ef4444';
  if (score >= 40) return '#fb923c';
  return '#34d399';
}

/** Circular gauge for a 0-100 score. */
export function Gauge({ score, size = 140 }: { score: number | null; size?: number }) {
  const r = 42;
  const circumference = 2 * Math.PI * r;
  const filled = ((score ?? 0) / 100) * circumference;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={score === null ? 'No score' : `${score}% estimated AI involvement`}>
      <circle cx="50" cy="50" r={r} fill="none" stroke="#262626" strokeWidth="8" />
      <circle
        cx="50"
        cy="50"
        r={r}
        fill="none"
        stroke={scoreStroke(score)}
        strokeWidth="8"
        strokeLinecap="round"
        strokeDasharray={`${filled} ${circumference}`}
        transform="rotate(-90 50 50)"
      />
      <text x="50" y="55" textAnchor="middle" fontSize="20" fontWeight="700" fill="currentColor">
        {score === null ? '—' : `${score}%`}
      </text>
    </svg>
  );
}

export function ScoreHero({ score, band, confidence, subtitle }: { score: number | null; band: string; confidence?: string; subtitle?: React.ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-6 p-6 sm:flex-row">
      <Gauge score={score} />
      <div className="text-center sm:text-left">
        <div className="text-sm uppercase tracking-wide text-neutral-500">Estimated AI involvement</div>
        <div className={`mt-1 text-2xl font-semibold ${scoreColor(score)}`}>{band}</div>
        {confidence && (
          <div className="mt-2 inline-block rounded-full border border-neutral-700 px-3 py-0.5 text-xs text-neutral-300">
            Confidence: {confidence}
          </div>
        )}
        {subtitle && <div className="mt-3 text-sm text-neutral-400">{subtitle}</div>}
      </div>
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs uppercase tracking-wide text-neutral-500">{label}</div>
      <div className="mt-1 text-lg font-semibold">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-neutral-500">{hint}</div>}
    </div>
  );
}

export function Bar({ value, className = 'bg-neutral-200' }: { value: number; className?: string }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-800">
      <div className={`h-full rounded-full ${className}`} style={{ width: `${Math.max(2, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Spinner({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-3 text-neutral-300" role="status">
      <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-neutral-200 border-t-transparent" />
      {text}
    </div>
  );
}

type TokenStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'ok'; login: string; limit: number | null; remaining: number | null }
  | { state: 'error'; message: string };

/** Lets the visitor use their own GitHub token; it stays in this browser and is never stored on the server. */
export function GitHubToken() {
  const [saved, setSaved] = useState('');
  const [input, setInput] = useState('');
  const [status, setStatus] = useState<TokenStatus>({ state: 'idle' });

  useEffect(() => {
    const sync = () => setSaved(loadToken());
    sync();
    return subscribeToken(sync);
  }, []);

  // Check the saved token once so the box can show whose it is and how much limit is left.
  useEffect(() => {
    if (!saved) return setStatus({ state: 'idle' });
    let active = true;
    setStatus({ state: 'checking' });
    getTokenInfo().then(
      (info) => {
        if (active) setStatus({ state: 'ok', login: info.login, limit: info.limit, remaining: info.remaining });
      },
      (err: Error) => {
        if (active) setStatus({ state: 'error', message: err.message });
      },
    );
    return () => {
      active = false;
    };
  }, [saved]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!input.trim()) return;
    saveToken(input);
    setInput('');
  }

  return (
    <div className="rounded-lg border border-neutral-800 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-serif text-base font-light">GitHub token</span>
        <a href={TOKEN_URL} target="_blank" rel="noreferrer" className="text-xs text-neutral-500 hover:text-neutral-200">
          Create one ↗
        </a>
      </div>

      {saved ? (
        <>
          <p className="mt-1 text-xs leading-relaxed text-neutral-400">Using the token saved in this browser.</p>
          {status.state === 'checking' && <p className="mt-2 text-xs text-neutral-500">Checking token…</p>}
          {status.state === 'ok' && (
            <p className="mt-2 text-xs text-neutral-400">
              Signed in as{' '}
              <a
                href={`https://github.com/${status.login}`}
                target="_blank"
                rel="noreferrer"
                className="hover:text-white hover:underline"
              >
                @{status.login}
              </a>
              {status.remaining !== null &&
                ` · ${status.remaining.toLocaleString()}${status.limit !== null ? ` of ${status.limit.toLocaleString()}` : ''} requests left this hour`}
            </p>
          )}
          {status.state === 'error' && <p className="mt-2 text-xs text-red-400">{status.message}</p>}
          <button onClick={() => saveToken('')} className="mt-3 rounded-md border border-neutral-700 px-2 py-1 text-xs hover:border-neutral-500">
            Remove
          </button>
        </>
      ) : (
        <>
          <p className="mt-1 text-xs leading-relaxed text-neutral-400">
            Optional. Raises the GitHub limit from 60 to 5,000 requests an hour for your scans. Kept in this browser only and
            never stored on the server.
          </p>
          <form onSubmit={submit}>
            <label htmlFor="github-token" className="sr-only">
              GitHub token
            </label>
            <input
              id="github-token"
              type="password"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="ghp_… or github_pat_…"
              autoComplete="off"
              spellCheck={false}
              className="mt-2 w-full rounded-md border border-neutral-800 bg-transparent px-2 py-1.5 font-mono text-xs outline-none focus:border-neutral-600"
            />
            <button disabled={!input.trim()} className="btn-primary mt-2 w-full py-1 text-xs disabled:opacity-40">
              Use this token
            </button>
          </form>
        </>
      )}
    </div>
  );
}

export function useElapsed(running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    setSeconds(0);
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [running]);
  return seconds;
}

const SCAN_STEPS = [
  ['Repository metadata', 'Default branch, last push, description via the GitHub API.'],
  ['Commit history', 'Latest 100 commits: how often and how tersely the code changed.'],
  ['File tree', 'Every path in the repo; skips node_modules, build output, lockfiles, minified and generated files.'],
  ['Source files', 'Up to 30 of the largest source files (JS, TS, Python, Go, Rust, C/C++, C#, Java, PHP, HTML, CSS).'],
  [
    'Indicator library',
    '25 heuristics: narrating comments, tag-heavy docstrings, non-English comments, long functions, debug leftovers, style drift…',
  ],
  ['NVIDIA model review', 'Code is chunked; each chunk is scored on five rubric dimensions and the chunks must agree.'],
  ['Scoring', 'Both sources are blended; disagreement lowers the model weight and the confidence level.'],
] as const;

/** Explains what the Worker is doing while a single analysis runs (it reports only when done). */
export function ScanSteps({ target }: { target: string }) {
  const elapsed = useElapsed(true);
  return (
    <div className="card p-6">
      <Spinner text={`Analyzing ${target}… ${elapsed}s`} />
      <p className="mt-2 text-sm text-neutral-500">Usually 5–30 seconds. The server runs these steps:</p>
      <ol className="mt-4 space-y-3">
        {SCAN_STEPS.map(([title, detail], i) => (
          <li key={title} className="flex gap-3">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-neutral-700 text-xs text-neutral-400">{i + 1}</span>
            <div>
              <div className="text-sm font-medium">{title}</div>
              <div className="text-xs text-neutral-500">{detail}</div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function githubLink(report: RepoReport, path: string, line?: number): string | null {
  if (!path || path === 'git history' || path === 'README' || path.includes(' ')) {
    return path === 'git history' ? `${report.repo.url}/commits/${report.repo.defaultBranch}` : null;
  }
  return `${report.repo.url}/blob/${report.repo.defaultBranch}/${path}${line ? `#L${line}` : ''}`;
}

function EvidenceBlock({ report, e }: { report: RepoReport; e: Evidence }) {
  const href = githubLink(report, e.path, e.line);
  const label = `${e.path}${e.line ? `:${e.line}` : ''}`;
  return (
    <div className="mt-3">
      <div className="font-mono text-xs text-neutral-500">
        {href ? (
          <a href={href} target="_blank" rel="noreferrer" className="hover:text-white hover:underline">
            {label} ↗
          </a>
        ) : (
          label
        )}
      </div>
      <pre className="mt-1 overflow-x-auto rounded-lg border border-neutral-800 bg-black/60 p-3 font-mono text-xs leading-relaxed text-neutral-200">
        {e.snippet}
      </pre>
    </div>
  );
}

const KIND_STYLE = {
  ai: { title: 'AI-associated signals', accent: 'text-red-400', bar: 'bg-red-500', dot: 'bg-red-500' },
  human: { title: 'Human-associated signals', accent: 'text-emerald-400', bar: 'bg-emerald-500', dot: 'bg-emerald-500' },
  uncertain: { title: 'Uncertain / weak signals', accent: 'text-neutral-300', bar: 'bg-neutral-500', dot: 'bg-neutral-500' },
} as const;

function FindingSection({ id, kind, findings, report }: { id: string; kind: keyof typeof KIND_STYLE; findings: Finding[]; report: RepoReport }) {
  const style = KIND_STYLE[kind];
  return (
    <section id={id} className="mt-10 scroll-mt-6">
      <h2 className={`flex items-center gap-2 text-xl font-semibold ${style.accent}`}>
        <span className={`h-2.5 w-2.5 rounded-full ${style.dot}`} />
        {style.title}
        <span className="text-sm font-normal text-neutral-500">({findings.length})</span>
      </h2>
      {findings.length === 0 && <p className="mt-3 text-sm text-neutral-500">None found.</p>}
      <div className="mt-3 space-y-3">
        {findings.map((f, i) => (
          <details key={`${f.id}-${i}`} className="card group p-4" open={i < 3}>
            <summary className="flex cursor-pointer list-none items-start justify-between gap-4">
              <div>
                <h3 className="font-semibold">{f.name}</h3>
                <p className="mt-0.5 text-sm text-neutral-400">{f.description}</p>
              </div>
              <div className="w-32 shrink-0 text-right">
                <span className="rounded-full border border-neutral-700 px-2 py-0.5 text-[11px] text-neutral-400">
                  {f.source === 'model' ? 'NVIDIA model' : 'heuristic'}
                </span>
                <div className="mt-2">
                  <Bar value={f.strength * 100} className={style.bar} />
                  <div className="mt-1 text-[11px] text-neutral-500">
                    strength {Math.round(f.strength * 100)}%{f.source === 'heuristic' ? ` · weight ${f.weight}` : ''}
                  </div>
                </div>
              </div>
            </summary>
            {f.evidence.map((e, j) => (
              <EvidenceBlock key={j} report={report} e={e} />
            ))}
          </details>
        ))}
      </div>
    </section>
  );
}

const LANGUAGE_COLORS = ['bg-neutral-200', 'bg-amber-300', 'bg-sky-300', 'bg-violet-300', 'bg-emerald-300', 'bg-rose-300', 'bg-neutral-500'];

function ScannedFiles({ report }: { report: RepoReport }) {
  const { stats, model } = report;
  const files = stats.files ?? [];
  const reviewed = new Set(model.filesReviewed ?? []);
  const languages = Object.entries(stats.languages).sort((a, b) => b[1] - a[1]);
  const total = languages.reduce((a, [, n]) => a + n, 0) || 1;

  return (
    <section id="scanned" className="mt-10 scroll-mt-6">
      <h2 className="text-xl font-semibold">What we looked at</h2>
      <p className="mt-1 text-sm text-neutral-400">
        {stats.filesAnalyzed} of {stats.filesDiscovered} source files in <span className="font-mono">{report.repo.defaultBranch}</span>,{' '}
        {stats.commitsSampled}
        {stats.commitsSampled === 100 ? '+' : ''} commits{model.chunksAnalyzed ? `, ${reviewed.size} files reviewed by the model` : ''}.
        {stats.treeTruncated && ' The repository tree was too large for GitHub to list completely.'}
      </p>

      {languages.length > 0 && (
        <div className="mt-4">
          <div className="flex h-2 overflow-hidden rounded-full">
            {languages.map(([lang, n], i) => (
              <div key={lang} className={LANGUAGE_COLORS[i % LANGUAGE_COLORS.length]} style={{ width: `${(n / total) * 100}%` }} title={lang} />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-400">
            {languages.map(([lang, n], i) => (
              <span key={lang} className="flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${LANGUAGE_COLORS[i % LANGUAGE_COLORS.length]}`} />
                {lang} {Math.round((n / total) * 100)}%
              </span>
            ))}
          </div>
        </div>
      )}

      {files.length > 0 && (
        <div className="card mt-4 max-h-96 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-neutral-900 text-left text-xs uppercase tracking-wide text-neutral-500">
              <tr>
                <th className="px-4 py-2 font-medium">File</th>
                <th className="px-4 py-2 font-medium">Language</th>
                <th className="px-4 py-2 text-right font-medium">Lines</th>
                <th className="px-4 py-2 font-medium">Checked by</th>
              </tr>
            </thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.path} className="border-t border-neutral-800/70">
                  <td className="px-4 py-2 font-mono text-xs">
                    <a href={githubLink(report, f.path) ?? '#'} target="_blank" rel="noreferrer" className="hover:text-white hover:underline">
                      {f.path}
                    </a>
                  </td>
                  <td className="px-4 py-2 text-neutral-400">{f.language}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-neutral-400">{f.lines.toLocaleString()}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-xs text-neutral-400">{reviewed.has(f.path) ? 'heuristics + model' : 'heuristics'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {files.length === 0 && <p className="mt-3 text-sm text-neutral-500">No source files matched the scan filters.</p>}
    </section>
  );
}

const DIMENSION_LABELS: Record<string, string> = {
  comment_style: 'Comment style',
  naming_and_structure: 'Naming & structure',
  error_handling: 'Error handling',
  specificity: 'Generic scaffolding',
  polish: 'Uniformity & boilerplate',
};

export function Report({ report }: { report: RepoReport }) {
  const { repo, stats, model } = report;
  const modelOk = model.status === 'ok' || model.status === 'partial';
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <a href={repo.url} target="_blank" rel="noreferrer" className="font-serif text-3xl font-light hover:text-white">
            {repo.fullName} ↗
          </a>
          {repo.description && <p className="mt-1 text-neutral-400">{repo.description}</p>}
        </div>
        <div className="text-xs text-neutral-500">
          ★ {repo.stars.toLocaleString()} · analyzed {new Date(report.analyzedAt).toLocaleString()}
        </div>
      </div>

      <nav className="mt-6 flex flex-wrap gap-2 text-sm">
        {[
          ['#scanned', 'Files scanned'],
          ['#ai', `AI signals (${report.aiFindings.length})`],
          ['#human', `Human signals (${report.humanFindings.length})`],
          ['#uncertain', `Uncertain (${report.uncertainFindings.length})`],
        ].map(([href, label]) => (
          <a key={href} href={href} className="rounded-full border border-neutral-800 px-3 py-1 text-neutral-300 hover:border-neutral-500">
            {label}
          </a>
        ))}
      </nav>

      <div className="mt-6">
        <ScoreHero
          score={report.score}
          band={report.band}
          confidence={report.confidence}
          subtitle={report.score === null ? 'Not enough source code was found to make an estimate.' : report.disclaimer}
        />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Files analyzed" value={`${stats.filesAnalyzed} / ${stats.filesDiscovered}`} />
        <Stat label="Lines analyzed" value={stats.linesAnalyzed.toLocaleString()} />
        <Stat
          label="Heuristic score"
          value={report.heuristicScore === null ? '—' : `${report.heuristicScore}%`}
          hint={report.blend ? `${Math.round(report.blend.heuristic * 100)}% of final` : 'used alone'}
        />
        <Stat
          label="Model score"
          value={model.score === null ? '—' : `${model.score}%`}
          hint={report.blend ? `${Math.round(report.blend.model * 100)}% of final` : model.status}
        />
      </div>

      <div className="card mt-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-medium">NVIDIA model review</span>
          <span className="font-mono text-xs text-neutral-500">
            {model.name} · {model.status}
            {modelOk ? ` · ${model.chunksAnalyzed} chunk${model.chunksAnalyzed === 1 ? '' : 's'}` : ''}
          </span>
        </div>
        {model.summary && <p className="mt-2 text-sm leading-relaxed text-neutral-300">{model.summary}</p>}
        {Object.keys(model.dimensions ?? {}).length > 0 && (
          <div className="mt-4">
            <div className="text-xs uppercase tracking-wide text-neutral-500">Dimension scores · higher means more AI-associated</div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {Object.entries(model.dimensions ?? {}).map(([key, value]) => (
                <div key={key}>
                  <div className="flex justify-between text-xs text-neutral-400">
                    <span>{DIMENSION_LABELS[key] ?? key}</span>
                    <span className="tabular-nums">{value}%</span>
                  </div>
                  <div className="mt-1">
                    <Bar value={value ?? 0} className="bg-red-500/80" />
                  </div>
                </div>
              ))}
            </div>
            {typeof model.spread === 'number' && (
              <p className="mt-2 text-xs text-neutral-500">
                {model.chunksAnalyzed > 1
                  ? `Chunk scores varied by ±${model.spread} points across ${model.chunksAnalyzed} reviews (${model.consistency}).`
                  : 'One chunk reviewed, so cross-chunk agreement is not available.'}
              </p>
            )}
          </div>
        )}
        {model.message && <p className="mt-2 text-sm text-orange-300">{model.message}</p>}
      </div>

      <ScannedFiles report={report} />
      <FindingSection id="ai" kind="ai" findings={report.aiFindings} report={report} />
      <FindingSection id="human" kind="human" findings={report.humanFindings} report={report} />
      <FindingSection id="uncertain" kind="uncertain" findings={report.uncertainFindings} report={report} />
    </div>
  );
}
