import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appWindowArgs, browserCandidates, findBrowser } from '../launcher/browser.js';
import { defaultDataFolder, parseArgs } from '../launcher/launch.js';
import { startServer } from '../launcher/server.js';

const PAGE = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

/** @type {string} */
let folder;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
const onIdle = vi.fn();

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'wildstrata-launcher-'));
  await mkdir(join(folder, 'dist', 'assets'), { recursive: true });
  await writeFile(join(folder, 'dist', 'index.html'), '<!doctype html><html><head><title>WildStrata</title></head><body></body></html>');
  await writeFile(join(folder, 'dist', 'assets', 'game.js'), 'export {};');
  await writeFile(join(folder, 'secret.txt'), 'outside the game');
  onIdle.mockReset();
  server = await startServer({ assets: join(folder, 'dist'), data: join(folder, 'data'), onIdle, grace: 20 });
});

afterEach(async () => {
  await server.close();
  await rm(folder, { recursive: true, force: true });
});

/**
 * @param {string} method @param {string} path
 * @param {{headers?: Record<string, string>, body?: string, host?: string}} [options]
 * @returns {Promise<{status: number, headers: import('node:http').IncomingHttpHeaders, text: string}>}
 */
function send(method, path, { headers = {}, body, host } = {}) {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port: server.port, method, path, headers: { Host: host ?? `127.0.0.1:${server.port}`, ...headers } }, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { text += chunk; });
      response.on('end', () => done({ status: response.statusCode ?? 0, headers: response.headers, text }));
    });
    req.on('error', fail);
    req.end(body);
  });
}

/** @param {string} name @param {unknown[]} args @param {string} page @param {Record<string, string>} [extra] */
async function api(name, args = [], page = PAGE, extra = {}) {
  const response = await send('POST', '/api/' + name, {
    headers: {
      Origin: `http://127.0.0.1:${server.port}`, 'Content-Type': 'application/json',
      'X-WildStrata-Token': server.token, 'X-WildStrata-Page': page, ...extra,
    },
    body: JSON.stringify(args),
  });
  return { status: response.status, ...JSON.parse(response.text) };
}

describe('launcher server', () => {
  it('serves the game with its token and a strict content policy', async () => {
    const page = await send('GET', '/');
    expect(page.status).toBe(200);
    expect(page.text).toContain(`<meta name="wildstrata-launcher" content="${server.token}">`);
    expect(page.headers['content-security-policy']).toContain("connect-src 'self'");
    const script = await send('GET', '/assets/game.js');
    expect(script.headers['content-type']).toContain('text/javascript');
  });

  it('refuses files outside the game, unknown types and foreign hosts', async () => {
    expect((await send('GET', '/%2e%2e/secret.txt')).status).toBe(404);
    expect((await send('GET', '/assets/missing.js')).status).toBe(404);
    expect((await send('GET', '/', { host: 'attacker.example' })).status).toBe(421);
    expect((await send('POST', '/')).status).toBe(405);
  });

  it('requires the page origin and token for the API', async () => {
    expect((await api('claim', [], PAGE, { Origin: 'http://attacker.example' })).status).toBe(403);
    expect((await api('claim', [], PAGE, { 'X-WildStrata-Token': 'wrong' })).status).toBe(403);
    expect((await api('list')).error).toBe('WildStrata is already open in another window.');
  });

  it('lets one window at a time use the worlds', async () => {
    expect((await api('claim')).ok).toBe(true);
    const second = await api('claim', [], OTHER);
    expect(second.status).toBe(409);
    expect((await api('list', [], OTHER)).status).toBe(409);
    expect((await api('claim')).ok).toBe(true);
  });

  it('creates, saves, lists, renames and deletes worlds as files', async () => {
    await api('claim');
    const created = await api('create', [{ name: 'Launcher world', seed: 42, dayMinutes: 20, mode: 'survival' }]);
    expect(created.ok).toBe(true);
    const id = created.value.info.id;
    const saved = await api('save', [id, { ...created.value, timeOfDay: 0.5 }]);
    expect(saved.value.lastPlayedAt).toEqual(expect.any(String));
    expect((await api('load', [id])).value.snapshot.timeOfDay).toBe(0.5);
    await api('rename', [id, 'Renamed']);
    expect((await api('list')).value).toEqual([expect.objectContaining({ info: expect.objectContaining({ name: 'Renamed' }), mode: 'survival' })]);
    expect(await readdir(join(folder, 'data', 'worlds', id))).toEqual(expect.arrayContaining(['world.json', 'world.bak.json']));
    await api('delete', [id]);
    expect((await api('list')).value).toEqual([]);
    expect((await readdir(join(folder, 'data', 'deleted-worlds')))).toHaveLength(1);
  });

  it('rejects malformed calls and reports storage errors', async () => {
    await api('claim');
    expect((await api('list', ['extra'])).status).toBe(400);
    expect((await api('constructor')).status).toBe(404);
    expect((await api('load', ['../outside'])).error).toEqual(expect.any(String));
    const malformed = await send('POST', '/api/list', {
      headers: { Origin: `http://127.0.0.1:${server.port}`, 'X-WildStrata-Token': server.token, 'X-WildStrata-Page': PAGE },
      body: '{',
    });
    expect(malformed.status).toBe(400);
  });

  it('shuts down after the window closes, unless a reload reclaims it', async () => {
    await api('claim');
    const beacon = () => send('POST', '/api/closed', {
      headers: { Origin: `http://127.0.0.1:${server.port}` },
      body: JSON.stringify({ token: server.token, page: PAGE }),
    });
    await beacon();
    await api('claim', [], OTHER);
    await new Promise(done => setTimeout(done, 60));
    expect(onIdle).not.toHaveBeenCalled();

    await send('POST', '/api/closed', { headers: { Origin: `http://127.0.0.1:${server.port}` }, body: JSON.stringify({ token: 'wrong', page: OTHER }) });
    await new Promise(done => setTimeout(done, 60));
    expect(onIdle).not.toHaveBeenCalled();

    expect((await api('quit', [], OTHER)).ok).toBe(true);
    await vi.waitFor(() => expect(onIdle).toHaveBeenCalledOnce());
  });
});

describe('launcher helpers', () => {
  it('prefers Edge, then Chrome, and opens a separate app profile', () => {
    const env = { 'ProgramFiles(x86)': 'C:\\X86', ProgramFiles: 'C:\\PF', LOCALAPPDATA: 'C:\\Local' };
    expect(browserCandidates(env)[0]).toBe(join('C:\\X86', 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    const chrome = join('C:\\PF', 'Google', 'Chrome', 'Application', 'chrome.exe');
    expect(findBrowser(env, path => path === chrome)).toBe(chrome);
    expect(findBrowser(env, () => false)).toBeNull();
    expect(appWindowArgs('http://127.0.0.1:5000/', 'C:\\Data\\profile')).toEqual(expect.arrayContaining([
      '--app=http://127.0.0.1:5000/', '--user-data-dir=C:\\Data\\profile', '--no-first-run',
    ]));
  });

  it('parses options and shares the Electron data folder', () => {
    expect(parseArgs(['--foreground', '--data', 'saves'])).toEqual({ serve: false, foreground: true, data: expect.stringMatching(/saves$/) });
    expect(() => parseArgs(['--unknown'])).toThrow(/Unknown launcher option/);
    expect(defaultDataFolder({ APPDATA: 'C:\\Users\\Player\\AppData\\Roaming' })).toBe(join('C:\\Users\\Player\\AppData\\Roaming', 'WildStrata'));
  });
});
