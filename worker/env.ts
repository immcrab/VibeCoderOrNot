// Worker bindings. Kept apart from types.ts so the frontend can share those types.
export interface Env {
  NVIDIA_API_KEY?: string;
  NVIDIA_MODEL?: string;
  GITHUB_TOKEN?: string;
  ALLOWED_ORIGIN?: string;
  CACHE: KVNamespace;
  RATE_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}
