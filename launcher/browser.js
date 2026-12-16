// Finds a Chromium browser that can open WildStrata in its own app window.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Candidate browser executables in preference order: Microsoft Edge, which
 * ships with Windows, then Google Chrome.
 * @param {Record<string, string | undefined>} env
 */
export function browserCandidates(env) {
  const roots = [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter(root => typeof root === 'string' && root.length > 0);
  return [
    ...roots.map(root => join(/** @type {string} */ (root), 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
    ...roots.map(root => join(/** @type {string} */ (root), 'Google', 'Chrome', 'Application', 'chrome.exe')),
  ];
}

/** @param {Record<string, string | undefined>} env @param {(path: string) => boolean} exists */
export function findBrowser(env, exists = existsSync) {
  return browserCandidates(env).find(path => exists(path)) ?? null;
}

/**
 * Arguments for a standalone app window with its own browser profile, so the
 * game window never joins the user's normal browsing session.
 * @param {string} url @param {string} profile
 */
export function appWindowArgs(url, profile) {
  return [
    `--app=${url}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--window-size=1280,800',
  ];
}
