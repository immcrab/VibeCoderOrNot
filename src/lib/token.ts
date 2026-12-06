// The visitor's own GitHub token, kept in this browser only. It travels to the Worker in an
// X-GitHub-Token header with each request, is used for that request and is never stored.
const KEY = 'vibecoderornot:github-token';
const listeners = new Set<() => void>();

export const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';

function notify(): void {
  for (const listener of listeners) listener();
}

function onStorage(event: StorageEvent): void {
  if (event.key === KEY) notify();
}

export function loadToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveToken(token: string): void {
  try {
    if (token.trim()) window.localStorage.setItem(KEY, token.trim());
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage can be blocked (for example in private mode); the token then lasts for this page only.
  }
  notify();
}

/** Keeps every token box on the page, and other tabs, in sync. */
export function subscribeToken(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', onStorage);
  };
}
