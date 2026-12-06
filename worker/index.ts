import { accountSummary, analyzeRepo, errorStatus, getUserRepos } from './routes/api.ts';
import type { Env } from './env.ts';

function cors(env: Env): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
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
      if (pathname === '/api/health') {
        return json(env, { ok: true, model: env.NVIDIA_MODEL || null, nvidiaConfigured: !!env.NVIDIA_API_KEY, githubToken: !!env.GITHUB_TOKEN });
      }

      const userMatch = pathname.match(/^\/api\/user\/([^/]+)$/);
      if (userMatch && request.method === 'GET') {
        return json(env, await getUserRepos(env, decodeURIComponent(userMatch[1])));
      }

      if (pathname === '/api/analyze' && request.method === 'POST') {
        if (env.RATE_LIMITER) {
          const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
          const { success } = await env.RATE_LIMITER.limit({ key: ip });
          if (!success) return json(env, { error: 'Too many analyses. Wait a minute and try again.' }, 429);
        }
        const body = await readBody(request);
        const [owner, name] = String(body.repo ?? '').split('/');
        return json(env, await analyzeRepo(env, owner ?? '', name ?? '', body.refresh === true));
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
