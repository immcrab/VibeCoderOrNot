// Shared by the Worker and the frontend: turns user input into a scan target.

export type Target =
  | { type: 'user'; username: string }
  | { type: 'repo'; owner: string; repo: string };

const USER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

export function isValidUser(name: string): boolean {
  return USER_RE.test(name);
}

export function isValidRepo(name: string): boolean {
  return REPO_RE.test(name) && name !== '.' && name !== '..';
}

export function parseTarget(input: string): Target | null {
  let value = input.trim();
  if (!value) return null;

  value = value
    .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
    .replace(/^@/, '')
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '');

  const [owner, rawRepo] = value.split('/');
  if (!owner || !isValidUser(owner)) return null;
  if (!rawRepo) return { type: 'user', username: owner };

  const repo = rawRepo.replace(/\.git$/i, '');
  return isValidRepo(repo) ? { type: 'repo', owner, repo } : null;
}
