import { analyzeWithModel } from '../ai/nvidia.ts';
import { runDetection } from '../detection/indicators.ts';
import { fetchRepoContents, getRepoMeta, GitHubError, listUserRepos } from '../scanner/github.ts';
import { isValidRepo, isValidUser } from '../scanner/target.ts';
import { band, combine, DISCLAIMER, heuristicScore, modelWeight, summarizeAccount } from '../scoring/score.ts';
import type { Env } from '../env.ts';
import type { RepoReport } from '../types.ts';

const REPORT_TTL = 60 * 60 * 24 * 7;
const USER_TTL = 60 * 10;
const MAX_SUMMARY_REPOS = 500;
const REPORT_VERSION = 'v3';

const reportKey = (fullName: string) => `report:${REPORT_VERSION}:${fullName.toLowerCase()}`;

export class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function getUserRepos(env: Env, username: string, token?: string) {
  if (!isValidUser(username)) throw new HttpError('Invalid GitHub username.', 400);
  const key = `user:${username.toLowerCase()}`;
  const cached = await env.CACHE.get(key, 'json');
  if (cached) return cached;
  const repos = await listUserRepos(env, username, token);
  const result = { username, repos };
  await env.CACHE.put(key, JSON.stringify(result), { expirationTtl: USER_TTL });
  return result;
}

export async function analyzeRepo(env: Env, owner: string, name: string, refresh: boolean, token?: string): Promise<RepoReport> {
  if (!isValidUser(owner) || !isValidRepo(name)) throw new HttpError('Invalid repository name.', 400);

  const meta = await getRepoMeta(env, owner, name, token);
  const key = reportKey(meta.fullName);
  if (!refresh) {
    const cached = await env.CACHE.get<RepoReport>(key, 'json');
    // Reuse the cached report only if the repo has not been pushed since and the model step did not fail.
    if (cached && cached.repo.pushedAt === meta.pushedAt && cached.model.status !== 'failed') return cached;
  }

  const contents = await fetchRepoContents(env, meta.owner, meta.name, meta.defaultBranch, token);
  const linesAnalyzed = contents.files.reduce((a, f) => a + f.lines, 0);
  const languages: Record<string, number> = {};
  for (const f of contents.files) languages[f.language] = (languages[f.language] ?? 0) + f.lines;

  const heuristicFindings = runDetection({
    files: contents.files,
    readme: contents.readme,
    commits: contents.commits,
    totalLines: linesAnalyzed,
  });
  const model = await analyzeWithModel(env, contents.files);
  const findings = [...heuristicFindings, ...model.findings];
  const heuristic = heuristicScore(heuristicFindings);
  const { score, confidence } = combine(
    heuristic,
    model.score,
    heuristicFindings,
    linesAnalyzed,
    contents.files.length,
    model.consistency,
  );
  const modelShare = modelWeight(model.score, heuristic, model.consistency);
  const blend = model.score === null ? null : { heuristic: Math.round((1 - modelShare) * 100) / 100, model: Math.round(modelShare * 100) / 100 };

  const report: RepoReport = {
    repo: meta,
    score,
    band: band(score),
    confidence,
    heuristicScore: linesAnalyzed ? heuristic : null,
    model,
    blend,
    stats: {
      filesDiscovered: contents.filesDiscovered,
      filesAnalyzed: contents.files.length,
      linesAnalyzed,
      languages,
      commitsSampled: contents.commits.length,
      treeTruncated: contents.treeTruncated,
      files: contents.files.map(({ path, language, lines }) => ({ path, language, lines })),
    },
    aiFindings: findings.filter((f) => f.kind === 'ai'),
    humanFindings: findings.filter((f) => f.kind === 'human'),
    uncertainFindings: findings.filter((f) => f.kind === 'uncertain'),
    disclaimer: DISCLAIMER,
    analyzedAt: new Date().toISOString(),
  };
  await env.CACHE.put(key, JSON.stringify(report), { expirationTtl: REPORT_TTL });
  return report;
}

export async function accountSummary(env: Env, username: string, repos: unknown) {
  if (!isValidUser(username)) throw new HttpError('Invalid GitHub username.', 400);
  if (!Array.isArray(repos) || repos.length === 0 || repos.length > MAX_SUMMARY_REPOS) {
    throw new HttpError(`Provide 1-${MAX_SUMMARY_REPOS} repository names.`, 400);
  }
  const names = repos.filter((r): r is string => typeof r === 'string' && /^[\w.-]+\/[\w.-]+$/.test(r));
  const loaded = await Promise.all(names.map((n) => env.CACHE.get<RepoReport>(reportKey(n), 'json')));
  const reports = loaded.filter((r): r is RepoReport => r !== null);
  const missing = names.filter((_, i) => loaded[i] === null);
  return summarizeAccount(username, reports, missing);
}

export function errorStatus(err: unknown): { status: number; message: string } {
  if (err instanceof HttpError || err instanceof GitHubError) return { status: err.status, message: err.message };
  console.error(err);
  return { status: 500, message: 'Internal error while analyzing.' };
}
