import type { Env } from '../env.ts';
import type {
  DimensionKey,
  Evidence,
  Finding,
  ModelConsistency,
  ModelDimensions,
  ModelResult,
  SourceFile,
} from '../types.ts';

const ENDPOINT = 'https://integrate.api.nvidia.com/v1/chat/completions';
export const DEFAULT_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';

const CHUNK_CHARS = 20_000;
const MAX_CHUNKS = 3;
const MAX_FILE_CHARS = 6_000;
const TIMEOUT_MS = 60_000;

/** Rubric dimensions, all oriented so 100 means "looks AI-generated". */
export const DIMENSIONS: { key: DimensionKey; label: string; weight: number }[] = [
  { key: 'comment_style', label: 'Comment style', weight: 0.25 },
  { key: 'naming_and_structure', label: 'Naming & structure', weight: 0.2 },
  { key: 'error_handling', label: 'Error handling', weight: 0.15 },
  { key: 'specificity', label: 'Generic scaffolding', weight: 0.25 },
  { key: 'polish', label: 'Uniformity & boilerplate', weight: 0.15 },
];

const SEVERITY: Record<string, number> = { low: 0.35, medium: 0.6, high: 0.85 };

const SYSTEM_PROMPT = `You are a code forensics reviewer. Given a sample of source files, estimate how much of this sample looks AI-generated rather than hand-written. The result feeds a statistical estimate, so it must be based only on visible lines, not on guesses about the repository.

Score five dimensions from 0 (clearly hand-written) to 100 (clearly AI-generated). Judge each one independently:
- comment_style: comments that narrate the next line, tutorial phrasing ("In a real application…", "Note:", "This ensures…"), formal docstrings on trivial functions.
- naming_and_structure: over-descriptive identifiers, perfectly parallel file or function structure, blanket boilerplate, hyper-consistent formatting.
- error_handling: catch-all handlers with generic messages, defensive checks for impossible states, placeholder TODOs.
- specificity: 0 = project-specific logic, domain constants, ad-hoc workarounds; 100 = generic scaffolding with no domain detail.
- polish: 0 = organic drift, commented-out code, debug leftovers, mixed formatting; 100 = uniformly polished and complete.

Anchors: 0-15 hand-written with an idiosyncratic style · 20-35 mostly human with some assistance · 40-60 ambiguous or mixed · 65-80 strong AI patterns · 85-100 unmistakable generated boilerplate.
Rules:
- Use only the lines shown. Do not infer authorship from repository size, topic or file names.
- A short file that is unmistakably generated can score 90; a long, project-specific file can score 15. Do not reward or punish length.
- If the sample mixes human and generated code, score near 50 and say so.
- Every flagged snippet must be copied verbatim from the input, at most 3 lines.

Respond with ONLY a JSON object, no markdown:
{"dimensions":{"comment_style":<0-100>,"naming_and_structure":<0-100>,"error_handling":<0-100>,"specificity":<0-100>,"polish":<0-100>},"confidence":"low"|"medium"|"high","summary":"<one or two sentences>","ai_indicators":[{"file":"<path>","snippet":"<verbatim>","reason":"<short>","severity":"low"|"medium"|"high"}],"human_indicators":[same shape],"uncertain":[same shape]}
At most 4 items per list.`;

interface ModelItem {
  file?: string;
  snippet?: string;
  reason?: string;
  severity?: string;
}

interface ModelResponse {
  ai_score?: number;
  dimensions?: Record<string, unknown>;
  confidence?: string;
  summary?: string;
  ai_indicators?: ModelItem[];
  human_indicators?: ModelItem[];
  uncertain?: ModelItem[];
}

const clampScore = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** Packs files into prompt-sized chunks. Files beyond MAX_CHUNKS are left to heuristics. */
export function buildChunks(files: SourceFile[]): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const f of files) {
    const body = f.content.length > MAX_FILE_CHARS ? f.content.slice(0, MAX_FILE_CHARS) + '\n/* ...truncated... */' : f.content;
    const block = `=== FILE: ${f.path} (${f.language}) ===\n${body}\n\n`;
    if (current && current.length + block.length > CHUNK_CHARS) {
      chunks.push(current);
      if (chunks.length === MAX_CHUNKS) return chunks;
      current = '';
    }
    current += block;
  }
  if (current) chunks.push(current);
  return chunks.slice(0, MAX_CHUNKS);
}

/** Escapes raw control characters (newlines, tabs) that models put inside JSON string values. */
function escapeControlCharsInStrings(json: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (const ch of json) {
    if (inString && !escaped && ch < ' ') {
      out += ch === '\n' ? '\\n' : ch === '\t' ? '\\t' : ch === '\r' ? '\\r' : '';
      continue;
    }
    if (ch === '"' && !escaped) inString = !inString;
    escaped = inString && ch === '\\' && !escaped;
    out += ch;
  }
  return out;
}

/**
 * Extracts the JSON reply from model chatter (think blocks, code fences, prose).
 * Tries every opening brace so an example object printed before the real reply cannot break the review.
 */
export function parseModelJson(text: string): ModelResponse {
  const cleaned = text
    .replace(/<think(?:ing)?[\s\S]*?<\/think(?:ing)?>/gi, '')
    .replace(/[\u201c\u201d]/g, '"');
  const end = cleaned.lastIndexOf('}');
  for (let start = cleaned.indexOf('{'); start >= 0 && end > start; start = cleaned.indexOf('{', start + 1)) {
    let parsed: ModelResponse;
    try {
      parsed = JSON.parse(escapeControlCharsInStrings(cleaned.slice(start, end + 1))) as ModelResponse;
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object') continue;
    const dimensions = parsed.dimensions && typeof parsed.dimensions === 'object' ? parsed.dimensions : undefined;
    const score = Number(parsed.ai_score);
    if (!dimensions && !Number.isFinite(score)) continue;
    return { ...parsed, dimensions, ai_score: Number.isFinite(score) ? clampScore(score) : undefined };
  }
  throw new Error('Model reply contained no usable JSON object with a score.');
}

/** Weighted mean of the dimension scores, or null when the model did not return enough of them. */
export function scoreFromDimensions(dims: unknown): number | null {
  if (!dims || typeof dims !== 'object') return null;
  const record = dims as Record<string, unknown>;
  let total = 0;
  let weight = 0;
  for (const d of DIMENSIONS) {
    const value = Number(record[d.key]);
    if (!Number.isFinite(value)) continue;
    total += clampScore(value) * d.weight;
    weight += d.weight;
  }
  return weight >= 0.5 ? Math.round(total / weight) : null;
}

/** One chunk's 0-100 score: mostly the dimension rubric, lightly anchored by the overall guess. */
export function chunkScore(response: ModelResponse): number | null {
  const dimensional = scoreFromDimensions(response.dimensions);
  const overall = typeof response.ai_score === 'number' ? clampScore(response.ai_score) : null;
  if (dimensional === null) return overall;
  if (overall === null) return dimensional;
  return Math.round(dimensional * 0.75 + overall * 0.25);
}

/** Combines chunk scores, weighting larger chunks more, and reports how far apart they landed. */
export function aggregateChunkScores(entries: { score: number; size: number }[]): {
  score: number;
  spread: number;
  consistency: ModelConsistency;
} {
  const total = entries.reduce((a, e) => a + e.size, 0) || 1;
  const mean = entries.reduce((a, e) => a + e.score * e.size, 0) / total;
  const variance = entries.reduce((a, e) => a + e.size * (e.score - mean) ** 2, 0) / total;
  const spread = Math.round(Math.sqrt(variance));
  return {
    score: Math.round(mean),
    spread,
    consistency: spread <= 15 ? 'aligned' : spread <= 30 ? 'mixed' : 'conflicting',
  };
}

/** Averaged dimension scores across reviewed chunks, for the report. */
export function averageDimensions(entries: { r: ModelResponse; size: number }[]): ModelDimensions {
  const out: ModelDimensions = {};
  for (const d of DIMENSIONS) {
    let sum = 0;
    let weight = 0;
    for (const e of entries) {
      const value = Number(e.r.dimensions?.[d.key]);
      if (!Number.isFinite(value)) continue;
      sum += clampScore(value) * e.size;
      weight += e.size;
    }
    if (weight) out[d.key] = Math.round(sum / weight);
  }
  return out;
}

async function callModel(env: Env, model: string, chunk: string): Promise<ModelResponse> {
  const body = JSON.stringify({
    model,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: chunk },
    ],
    // A fixed rubric at temperature 0 keeps repeated reviews of the same code close together.
    temperature: 0,
    max_tokens: 1400,
    // Reasoning models otherwise spend the whole token budget thinking and return no content.
    chat_template_kwargs: { enable_thinking: false },
    response_format: { type: 'json_object' },
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.NVIDIA_API_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) {
      const data = (await res.json()) as any;
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) {
        throw new Error(`Model returned no content (finish reason: ${data.choices?.[0]?.finish_reason ?? 'unknown'}).`);
      }
      return parseModelJson(content);
    }
    if ((res.status === 429 || res.status >= 500) && attempt === 0) {
      await new Promise((r) => setTimeout(r, 2000));
      continue;
    }
    if (res.status === 401 || res.status === 403) throw new Error('NVIDIA API rejected the API key.');
    if (res.status === 404) throw new Error(`NVIDIA model "${model}" not found.`);
    if (res.status === 429) throw new Error('NVIDIA API rate limit reached.');
    throw new Error(`NVIDIA API error ${res.status}.`);
  }
  throw new Error('NVIDIA API unavailable.');
}

const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Keeps only snippets that really occur in the scanned file, so the report never shows invented code. */
function toEvidence(item: ModelItem, files: SourceFile[]): Evidence | null {
  const file = files.find((f) => f.path === item.file) ?? files.find((f) => item.file && f.path.endsWith(item.file!));
  if (!file) return null;
  const snippet = (item.snippet ?? '').trim();
  if (!snippet) return null;
  const firstLine = normalize(snippet.split('\n')[0]);
  const lineIndex = file.content.split('\n').findIndex((l) => firstLine && normalize(l).includes(firstLine));
  if (lineIndex < 0) return null;
  return { path: file.path, line: lineIndex + 1, snippet: snippet.slice(0, 400) };
}

export async function analyzeWithModel(env: Env, files: SourceFile[]): Promise<ModelResult> {
  const model = env.NVIDIA_MODEL || DEFAULT_MODEL;
  const unavailable = { spread: null, consistency: 'unavailable' as const, dimensions: {} };
  if (!env.NVIDIA_API_KEY) {
    return {
      name: model,
      status: 'skipped',
      message: 'NVIDIA_API_KEY is not configured; model analysis was not run.',
      score: null,
      chunksAnalyzed: 0,
      filesReviewed: [],
      findings: [],
      ...unavailable,
    };
  }
  const chunks = buildChunks(files);
  if (chunks.length === 0) {
    return {
      name: model,
      status: 'skipped',
      message: 'No source code to send to the model.',
      score: null,
      chunksAnalyzed: 0,
      filesReviewed: [],
      findings: [],
      ...unavailable,
    };
  }

  const results = await Promise.allSettled(chunks.map((c) => callModel(env, model, c)));
  const ok: { r: ModelResponse; size: number; chunk: string; score: number }[] = [];
  const errors: string[] = [];
  results.forEach((res, i) => {
    if (res.status === 'rejected') {
      errors.push(res.reason instanceof Error ? res.reason.message : String(res.reason));
      return;
    }
    const score = chunkScore(res.value);
    if (score === null) {
      errors.push('Model reply had no usable score.');
      return;
    }
    ok.push({ r: res.value, size: chunks[i].length, chunk: chunks[i], score });
  });

  if (ok.length === 0) {
    return {
      name: model,
      status: 'failed',
      message: errors[0] ?? 'Model analysis failed.',
      score: null,
      chunksAnalyzed: 0,
      filesReviewed: [],
      findings: [],
      ...unavailable,
    };
  }

  const aggregate = aggregateChunkScores(ok.map((o) => ({ score: o.score, size: o.size })));

  const findings: Finding[] = [];
  const seen = new Set<string>();
  const lists = [
    ['ai_indicators', 'ai'],
    ['human_indicators', 'human'],
    ['uncertain', 'uncertain'],
  ] as const;
  for (const { r } of ok) {
    for (const [key, kind] of lists) {
      for (const item of (r[key] ?? []).slice(0, 4)) {
        const evidence = toEvidence(item, files);
        if (!evidence || !item.reason) continue;
        // The same quoted line can be flagged by several chunks; show it once.
        const dedupe = `${evidence.path}|${normalize(evidence.snippet).slice(0, 120)}`;
        if (seen.has(dedupe)) continue;
        seen.add(dedupe);
        findings.push({
          id: `model-${kind}`,
          name: String(item.reason).slice(0, 160),
          kind,
          description: 'Flagged by the NVIDIA model with a quoted line.',
          strength: SEVERITY[String(item.severity ?? 'medium').toLowerCase()] ?? 0.6,
          weight: 1,
          source: 'model',
          evidence: [evidence],
        });
      }
    }
  }

  return {
    name: model,
    status: errors.length ? 'partial' : 'ok',
    message: errors.length ? `${errors.length} of ${chunks.length} chunks failed: ${errors[0]}` : undefined,
    score: aggregate.score,
    summary: ok.map((o) => o.r.summary).filter(Boolean).join(' '),
    chunksAnalyzed: ok.length,
    spread: aggregate.spread,
    consistency: aggregate.consistency,
    dimensions: averageDimensions(ok),
    filesReviewed: ok.flatMap((o) => [...o.chunk.matchAll(/^=== FILE: (.+) \(/gm)].map((m) => m[1])),
    findings,
  };
}
