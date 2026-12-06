import { accountSummary, analyzeRepo, errorStatus, getUserRepos } from './routes/api.ts';
import { describeToken, isValidGitHubToken } from './scanner/github.ts';
import type { Env } from './env.ts';

function cors(env: Env): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-GitHub-Token',
  };
}

function json(env: Env, data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...cors(env) } });
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors(env) });
    const { pathname } = new URL(request.url);

    try {
      // A visitor can paste their own token on the site. It is used for this request only, never stored.
      const token = (request.headers.get('X-GitHub-Token') ?? '').trim();
      if (token && !isValidGitHubToken(token)) {
        return json(env, { error: 'That does not look like a GitHub token (ghp_… or github_pat_…).' }, 400);
      }

      if (pathname === '/api/health') {
        return json(env, {
          ok: true,
          model: env.NVIDIA_MODEL || null,
          nvidiaConfigured: !!env.NVIDIA_API_KEY,
          githubToken: !!(token || env.GITHUB_TOKEN),
        });
      }

      if (pathname === '/api/token' && request.method === 'GET') {
        if (!token) return json(env, { error: 'Paste a GitHub token first.' }, 400);
        return json(env, await describeToken(token));
      }

      const userMatch = pathname.match(/^\/api\/user\/([^/]+)$/);
      if (userMatch && request.method === 'GET') {
        return json(env, await getUserRepos(env, decodeURIComponent(userMatch[1]), token));
      }

      if (pathname === '/api/analyze' && request.method === 'POST') {
        if (env.RATE_LIMITER) {
          const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
          const { success } = await env.RATE_LIMITER.limit({ key: ip });
          if (!success) return json(env, { error: 'Too many analyses. Wait a minute and try again.' }, 429);
        }
        const body = await readBody(request);
        const [owner, name] = String(body.repo ?? '').split('/');
        return json(env, await analyzeRepo(env, owner ?? '', name ?? '', body.refresh === true, token));
      }

      if (pathname === '/api/summary' && request.method === 'POST') {
        const body = await readBody(request);
        return json(env, await accountSummary(env, String(body.username ?? ''), body.repos));
      }

      return json(env, { error: 'Not found' }, 404);
    } catch (err) {
      const { status, message } = errorStatus(err);
      return json(env, { error: message }, status);
    }
  },
} satisfies ExportedHandler<Env>;
