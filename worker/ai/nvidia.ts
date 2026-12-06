import type { Env } from '../env.ts';
import type { Evidence, Finding, ModelResult, SourceFile } from '../types.ts';

const ENDPOINT = 'https://integrate.api.nvidia.com/v1/chat/completions';
export const DEFAULT_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';

const CHUNK_CHARS = 20_000;
const MAX_CHUNKS = 3;
const MAX_FILE_CHARS = 6_000;
const TIMEOUT_MS = 60_000;

const SYSTEM_PROMPT = `You are a code forensics reviewer. Estimate how likely the given source code was written with heavy AI assistance (LLM-generated) versus by a human. Your output is an indicator, not proof.

AI-associated signals: comments narrating obvious code, generic/tutorial phrasing, uniform docstrings on trivial functions, repetitive boilerplate, overly defensive or over-engineered code, unusually consistent style, emoji in logs, placeholder text.
Human-associated signals: project-specific decisions, quirky or inconsistent style, terse or informal comments, hacks/TODOs with context, commented-out experiments, pragmatic shortcuts.

Respond with ONLY a JSON object, no markdown:
{"ai_score": <integer 0-100>, "confidence": "low"|"medium"|"high", "summary": "<one or two sentences>",
 "ai_indicators": [{"file": "<path>", "snippet": "<exact code copied from the input, max 3 lines>", "reason": "<short>"}],
 "human_indicators": [same shape], "uncertain": [same shape]}
At most 4 items per list. Copy snippets verbatim from the input.`;

interface ModelItem {
  file?: string;
  snippet?: string;
  reason?: string;
}

interface ModelResponse {
  ai_score: number;
  confidence?: string;
  summary?: string;
  ai_indicators?: ModelItem[];
  human_indicators?: ModelItem[];
  uncertain?: ModelItem[];
}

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

/** Extracts the JSON object from a model reply (tolerates think blocks and code fences). */
export function parseModelJson(text: string): ModelResponse {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/g, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Model reply contained no JSON object.');
  const parsed = JSON.parse(escapeControlCharsInStrings(cleaned.slice(start, end + 1)));
  const score = Number(parsed.ai_score);
  if (!Number.isFinite(score)) throw new Error('Model reply had no numeric ai_score.');
  return { ...parsed, ai_score: Math.max(0, Math.min(100, Math.round(score))) };
}

async function callModel(env: Env, model: string, chunk: string): Promise<ModelResponse> {
  const body = JSON.stringify({
    model,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: chunk },
    ],
    temperature: 0.1,
    max_tokens: 1200,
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
  const file = files.find((f) => f.path === item.file) ?? files.find((f) => item.file && f.path.endsWith(item.file));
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
  if (!env.NVIDIA_API_KEY) {
    return { name: model, status: 'skipped', message: 'NVIDIA_API_KEY is not configured; model analysis was not run.', score: null, chunksAnalyzed: 0, filesReviewed: [], findings: [] };
  }
  const chunks = buildChunks(files);
  if (chunks.length === 0) {
    return { name: model, status: 'skipped', message: 'No source code to send to the model.', score: null, chunksAnalyzed: 0, filesReviewed: [], findings: [] };
  }

  const results = await Promise.allSettled(chunks.map((c) => callModel(env, model, c)));
  const ok: { r: ModelResponse; size: number; chunk: string }[] = [];
  const errors: string[] = [];
  results.forEach((res, i) => {
    if (res.status === 'fulfilled') ok.push({ r: res.value, size: chunks[i].length, chunk: chunks[i] });
    else errors.push(res.reason instanceof Error ? res.reason.message : String(res.reason));
  });

  if (ok.length === 0) {
    return { name: model, status: 'failed', message: errors[0] ?? 'Model analysis failed.', score: null, chunksAnalyzed: 0, filesReviewed: [], findings: [] };
  }

  const totalSize = ok.reduce((a, o) => a + o.size, 0);
  const score = Math.round(ok.reduce((a, o) => a + o.r.ai_score * o.size, 0) / totalSize);

  const findings: Finding[] = [];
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
        findings.push({
          id: `model-${kind}`,
          name: String(item.reason).slice(0, 160),
          kind,
          description: 'Flagged by the NVIDIA model.',
          strength: 0.5,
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
    score,
    summary: ok.map((o) => o.r.summary).filter(Boolean).join(' '),
    chunksAnalyzed: ok.length,
    filesReviewed: ok.flatMap((o) => [...o.chunk.matchAll(/^=== FILE: (.+) \(/gm)].map((m) => m[1])),
    findings,
  };
}
