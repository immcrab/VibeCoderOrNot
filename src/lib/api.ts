import type { AccountSummary } from '../../worker/scoring/score.ts';
import type { RepoReport, RepoSummary } from '../../worker/types.ts';
import { loadToken } from './token';

export type { AccountSummary, RepoReport, RepoSummary };

// Set at build time: .env.development locally, the Pages workflow in production.
const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/$/, '');

async function request<T>(path: string, body?: unknown): Promise<T> {
  // A token the visitor saved in this browser raises the GitHub API limit for their scans.
  const token = loadToken();
  const res = await fetch(API_URL + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { 'X-GitHub-Token': token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ error: `Request failed (${res.status}).` }));
  if (!res.ok) throw Object.assign(new Error(data.error ?? `Request failed (${res.status}).`), { status: res.status });
  return data as T;
}

export const getUserRepos = (username: string) =>
  request<{ username: string; repos: RepoSummary[] }>(`/api/user/${encodeURIComponent(username)}`);

/** Analyzes one repository, waiting and retrying when the Worker rate limit is hit. */
export async function analyzeRepo(fullName: string): Promise<RepoReport> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await request<RepoReport>('/api/analyze', { repo: fullName });
    } catch (err) {
      if ((err as { status?: number }).status !== 429 || attempt >= 4) throw err;
      await new Promise((r) => setTimeout(r, 15_000));
    }
  }
}

export const getSummary = (username: string, repos: string[]) =>
  request<AccountSummary>('/api/summary', { username, repos });

export interface TokenInfo {
  login: string;
  name: string | null;
  limit: number | null;
  remaining: number | null;
}

/** Checks the saved token against GitHub and returns whose it is and what limit is left. */
export const getTokenInfo = () => request<TokenInfo>('/api/token');
