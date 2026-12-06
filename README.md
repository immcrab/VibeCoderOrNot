# VibeCoderOrNot

Enter a GitHub username or repository URL; get an estimate of how much AI was used to write the code, with evidence.

- `src/` — Next.js frontend (static export, hosted on GitHub Pages)
- `worker/` — Cloudflare Worker API
  - `scanner/` GitHub REST scanning · `detection/` indicator library · `ai/` NVIDIA API · `scoring/` scoring · `routes/` endpoints

The score blends a 25-indicator heuristic library with an NVIDIA model review. The model normally contributes 55%; it drops to 45% when it disagrees with the heuristics by 30 points or more, and to 35% when its own chunks contradict each other. Disagreement also lowers the confidence level. It is an estimate, not proof of authorship. Without `NVIDIA_API_KEY` the model step is reported as skipped and only heuristics are used.

## 1. Install

```bash
npm install
npm test            # self-check of scanner filters, detection and scoring
```

## 2. NVIDIA API key

Get a key at https://build.nvidia.com. Model is set by `NVIDIA_MODEL` in `wrangler.jsonc` (default `nvidia/nemotron-3.5-lightning-30b-a3b`).

Each code chunk is scored 0–100 on five rubric dimensions (comment style, naming and structure, error handling, generic scaffolding, uniformity and boilerplate) plus an overall score. Chunk scores are averaged by size, and the report shows the dimension scores and how far apart the chunks landed.

- Local: copy `.env.example` to `.dev.vars` and set `NVIDIA_API_KEY`.
- Production: `npx wrangler secret put NVIDIA_API_KEY`

## 3. GitHub token (optional)

Raises the GitHub limit from 60 to 5000 requests/hour. A fine-grained token with public-repo read access is enough.

- Local: set `GITHUB_TOKEN` in `.dev.vars`.
- Production: `npx wrangler secret put GITHUB_TOKEN`
- Visitors: each visitor can paste their own token in the sidebar ("GitHub token"). It is kept in that browser's `localStorage`, sent to the Worker in an `X-GitHub-Token` header, used for that request only and never stored. Their token wins over the Worker secret, so the API works without one. `GET /api/token` checks a pasted token and returns its login and remaining rate limit.

## 4. Deploy the Worker (API)

```bash
npx wrangler login
npx wrangler kv namespace create CACHE   # put the printed id in wrangler.jsonc
npx wrangler secret put NVIDIA_API_KEY
npx wrangler deploy
```

`ALLOWED_ORIGIN` in `wrangler.jsonc` must match the frontend origin (`https://immcrab.github.io`).

## 5. Deploy the frontend (GitHub Pages)

`.github/workflows/pages.yml` builds the static site on every push to `main` and publishes it to GitHub Pages, with `NEXT_PUBLIC_API_URL` pointing at the Worker and `NEXT_BASE_PATH=/VibeCoderOrNot`. Live at https://immcrab.github.io/VibeCoderOrNot/.

1. Repository Settings → Pages → Source: GitHub Actions.

## 6. Local development

```bash
npm run worker:dev   # API on http://localhost:8787 (reads .dev.vars)
npm run dev          # frontend on http://localhost:3000 (.env.development points it at :8787)
```

## API

| Method | Path | Body |
|---|---|---|
| GET | `/api/health` | |
| GET | `/api/token` | checks the `X-GitHub-Token` header |
| GET | `/api/user/:username` | lists public repos |
| POST | `/api/analyze` | `{ "repo": "owner/name", "refresh": false }` |
| POST | `/api/summary` | `{ "username": "...", "repos": ["owner/name"] }` (uses cached reports) |

## Limits

Per repository: up to 30 source files (≤80 KB each, 600 lines each), 3 model chunks of ~20 KB, latest 100 commits. This keeps one analysis under the free-plan limit of 50 subrequests. Reports are cached in KV for 7 days and refreshed when the repo is pushed. Rate limit: 20 analyses per IP per minute.

## Adding indicators

Append an entry to `INDICATORS` in `worker/detection/indicators.ts`: `id`, `name`, `kind` (`ai`/`human`), `weight`, and a `detect()` returning `{ strength: 0..1, evidence }` or `null`.
