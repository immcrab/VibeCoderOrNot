import type { Finding, RepoReport } from '../worker/types.ts';

export function scoreColor(score: number | null): string {
  if (score === null) return 'text-neutral-400';
  if (score >= 60) return 'text-red-500';
  if (score >= 40) return 'text-orange-400';
  return 'text-green-400';
}

export function Score({ score, band, confidence }: { score: number | null; band: string; confidence?: string }) {
  return (
    <div className="rounded border border-neutral-800 bg-neutral-900 p-5">
      <div className={`text-5xl font-bold ${scoreColor(score)}`}>{score === null ? '—' : `${score}%`}</div>
      <div className="mt-1 text-neutral-300">estimated AI involvement · {band}</div>
      {confidence && <div className="mt-1 text-sm text-neutral-500">Confidence: {confidence}</div>}
    </div>
  );
}

export function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded border border-neutral-800 p-3">
      <div className="text-xs uppercase text-neutral-500">{label}</div>
      <div className="mt-1 font-semibold">{value}</div>
    </div>
  );
}

export function Spinner({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-3 text-neutral-300" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-red-500 border-t-transparent" />
      {text}
    </div>
  );
}

function FindingList({ title, findings, accent }: { title: string; findings: Finding[]; accent: string }) {
  return (
    <section className="mt-8">
      <h2 className={`text-xl font-semibold ${accent}`}>
        {title} ({findings.length})
      </h2>
      {findings.length === 0 && <p className="mt-2 text-sm text-neutral-500">None found.</p>}
      {findings.map((f, i) => (
        <div key={`${f.id}-${i}`} className="mt-3 rounded border border-neutral-800 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold">{f.name}</h3>
            <span className="text-xs text-neutral-500">
              {f.source === 'model' ? 'AI model' : `heuristic · strength ${Math.round(f.strength * 100)}% · weight ${f.weight}`}
            </span>
          </div>
          <p className="mt-1 text-sm text-neutral-400">{f.description}</p>
          {f.evidence.map((e, j) => (
            <div key={j} className="mt-2">
              <div className="text-xs text-neutral-500">
                {e.path}
                {e.line ? `:${e.line}` : ''}
              </div>
              <pre className="mt-1 overflow-x-auto rounded bg-black/60 p-2 text-xs text-neutral-200">{e.snippet}</pre>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

export function Report({ report }: { report: RepoReport }) {
  const { repo, stats, model } = report;
  const languages = Object.entries(stats.languages).sort((a, b) => b[1] - a[1]);
  return (
    <div>
      <h1 className="text-2xl font-bold">
        <a href={repo.url} target="_blank" rel="noreferrer" className="hover:text-red-400">
          {repo.fullName}
        </a>
      </h1>
      {repo.description && <p className="mt-1 text-neutral-400">{repo.description}</p>}

      <div className="mt-6">
        <Score score={report.score} band={report.band} confidence={report.confidence} />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Files analyzed" value={`${stats.filesAnalyzed} / ${stats.filesDiscovered}`} />
        <Stat label="Lines analyzed" value={stats.linesAnalyzed.toLocaleString()} />
        <Stat label="Heuristic score" value={report.heuristicScore === null ? '—' : `${report.heuristicScore}%`} />
        <Stat label="Model score" value={model.score === null ? '—' : `${model.score}%`} />
      </div>
      <p className="mt-3 text-sm text-neutral-400">
        Languages: {languages.length ? languages.map(([l, n]) => `${l} (${n} lines)`).join(', ') : 'none'}
      </p>
      <p className="mt-1 text-sm text-neutral-400">
        Model: {model.name} — {model.status}
        {model.status === 'ok' || model.status === 'partial' ? ` (${model.chunksAnalyzed} chunks)` : ''}
        {model.message ? `. ${model.message}` : ''}
      </p>
      {model.summary && <p className="mt-2 rounded border border-neutral-800 p-3 text-sm">{model.summary}</p>}
      {report.score === null && (
        <p className="mt-3 text-sm text-orange-300">Not enough source code was found to make an estimate.</p>
      )}

      <FindingList title="AI-associated indicators" findings={report.aiFindings} accent="text-red-400" />
      <FindingList title="Human-associated indicators" findings={report.humanFindings} accent="text-green-400" />
      <FindingList title="Uncertain findings" findings={report.uncertainFindings} accent="text-neutral-300" />

      <p className="mt-10 text-xs text-neutral-500">
        {report.disclaimer} Analyzed {new Date(report.analyzedAt).toLocaleString()}.
      </p>
    </div>
  );
}
