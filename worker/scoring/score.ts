import type { Confidence, Finding, ModelConsistency, RepoReport } from '../types.ts';

/** Pseudo-evidence on each side so a handful of weak signals cannot swing the score to an extreme. */
const PRIOR = 2;
/** How much the model counts when it and the heuristics broadly agree. */
export const MODEL_WEIGHT = 0.55;
/** The model is pulled back when it disagrees with the heuristics… */
const DISAGREEING_MODEL_WEIGHT = 0.45;
/** …and pulled back further when its own chunks contradict each other. */
const CONFLICTING_MODEL_WEIGHT = 0.35;
const DISAGREE_POINTS = 30;
const MIN_LINES = 40;

export const DISCLAIMER =
  'This is a statistical estimate based on code indicators, not proof of authorship. AI-assisted and human-written code can look alike; treat the result as a conversation starter, not a verdict.';

export function band(score: number | null): string {
  if (score === null) return 'Insufficient evidence';
  if (score < 20) return 'Mostly human-associated indicators';
  if (score < 40) return 'Some AI-associated indicators';
  if (score < 60) return 'Mixed or uncertain';
  if (score < 80) return 'Strong AI-associated indicators';
  return 'Very strong AI-associated indicators';
}

/** Weighted evidence ratio from heuristic findings, 0..100 (50 = no signal either way). */
export function heuristicScore(findings: Finding[]): number {
  let ai = 0;
  let human = 0;
  for (const f of findings) {
    if (f.source !== 'heuristic') continue;
    if (f.kind === 'ai') ai += f.weight * f.strength;
    if (f.kind === 'human') human += f.weight * f.strength;
  }
  return Math.round((100 * (ai + PRIOR)) / (ai + human + 2 * PRIOR));
}

/**
 * Weight given to the model score. Agreement between the two sources is treated as evidence and
 * disagreement as uncertainty, so a single confident-but-odd model review cannot dominate a report.
 */
export function modelWeight(model: number | null, heuristic: number, consistency?: ModelConsistency): number {
  if (model === null) return 0;
  if (consistency === 'conflicting') return CONFLICTING_MODEL_WEIGHT;
  if (Math.abs(model - heuristic) >= DISAGREE_POINTS) return DISAGREEING_MODEL_WEIGHT;
  return MODEL_WEIGHT;
}

export function combine(
  heuristic: number,
  model: number | null,
  findings: Finding[],
  lines: number,
  files: number,
  consistency?: ModelConsistency,
): { score: number | null; confidence: Confidence } {
  if (lines < MIN_LINES || files === 0) return { score: null, confidence: 'insufficient' };

  const weight = modelWeight(model, heuristic, consistency);
  const score = model === null ? heuristic : Math.round(weight * model + (1 - weight) * heuristic);

  const signals = findings.filter((f) => f.source === 'heuristic' && f.kind !== 'uncertain').length;
  let points = 0;
  if (lines >= 300) points++;
  if (lines >= 1500) points++;
  if (files >= 5) points++;
  if (signals >= 3) points++;
  if (model !== null) points++;
  if (model !== null && consistency !== 'conflicting' && Math.abs(model - heuristic) < 20) points++;
  let confidence: Confidence = points >= 5 ? 'high' : points >= 3 ? 'medium' : 'low';
  // Contradictory chunks mean the estimate should not claim high confidence, however much code was read.
  if (consistency === 'conflicting' && confidence === 'high') confidence = 'medium';
  return { score, confidence };
}

export interface AccountSummary {
  username: string;
  score: number | null;
  band: string;
  reposAnalyzed: number;
  repos: { fullName: string; score: number | null; confidence: Confidence; lines: number }[];
  highest: { fullName: string; score: number } | null;
  lowest: { fullName: string; score: number } | null;
  findings: { id: string; name: string; kind: string; repos: number; avgStrength: number }[];
  missing: string[];
  disclaimer: string;
}

/** Aggregates repo reports; larger repositories count proportionally more. */
export function summarizeAccount(username: string, reports: RepoReport[], missing: string[]): AccountSummary {
  const scored = reports.filter((r) => r.score !== null);
  const totalLines = scored.reduce((a, r) => a + r.stats.linesAnalyzed, 0);
  const score = totalLines ? Math.round(scored.reduce((a, r) => a + r.score! * r.stats.linesAnalyzed, 0) / totalLines) : null;
  const sorted = [...scored].sort((a, b) => b.score! - a.score!);

  const byId = new Map<string, { id: string; name: string; kind: string; repos: number; total: number }>();
  for (const r of reports) {
    for (const f of [...r.aiFindings, ...r.humanFindings]) {
      if (f.source !== 'heuristic') continue;
      const entry = byId.get(f.id) ?? { id: f.id, name: f.name, kind: f.kind, repos: 0, total: 0 };
      entry.repos++;
      entry.total += f.strength;
      byId.set(f.id, entry);
    }
  }

  return {
    username,
    score,
    band: band(score),
    reposAnalyzed: reports.length,
    repos: reports.map((r) => ({ fullName: r.repo.fullName, score: r.score, confidence: r.confidence, lines: r.stats.linesAnalyzed })),
    highest: sorted.length ? { fullName: sorted[0].repo.fullName, score: sorted[0].score! } : null,
    lowest: sorted.length ? { fullName: sorted.at(-1)!.repo.fullName, score: sorted.at(-1)!.score! } : null,
    findings: [...byId.values()]
      .map(({ total, ...e }) => ({ ...e, avgStrength: Math.round((total / e.repos) * 100) / 100 }))
      .sort((a, b) => b.repos - a.repos),
    missing,
    disclaimer: DISCLAIMER,
  };
}
