// Local game server for the WildStrata launcher. Serves the built game to one
// app window on 127.0.0.1 and exposes the desktop world store over a small,
// token-protected API. No DOM or browser dependencies.
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { WorldStore, storageMessage } from '../electron/storage.js';

/** @typedef {import('node:http').IncomingMessage} Request */
/** @typedef {import('node:http').ServerResponse} Response */

export const MAX_BODY = 80 * 1024 * 1024;
/** A page that stops sending heartbeats loses its claim after this long. */
export const CLAIM_TIMEOUT = 5 * 60 * 1000;
/** Time allowed for a reloaded page to reclaim the game before shutdown. */
export const RELOAD_GRACE = 5000;

const mime = /** @type {Record<string, string>} */ ({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
});

const headers = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

/** World store operations the game may call, with their argument counts. */
const operations = /** @type {const} */ ({
  list: 0, create: 1, load: 1, save: 2, rename: 2, delete: 1, readSettings: 0, writeSettings: 1,
});

class RequestError extends Error {
  /** @param {number} status @param {string} message */
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * @param {{assets: string, data: string, port?: number, onIdle?: () => void, onClaim?: () => void, grace?: number}} options
 * `onClaim` runs when a game window takes control. `onIdle` runs when the game window has closed or quit and no page reclaimed it.
 */
export async function startServer({ assets, data, port = 0, onIdle = () => {}, onClaim = () => {}, grace = RELOAD_GRACE }) {
  const root = resolve(assets);
  const index = await readFile(resolve(root, 'index.html'), 'utf8');
  const token = randomBytes(32).toString('base64url');
  const page = index.replace('<head>', `<head>\n    <meta name="wildstrata-launcher" content="${token}">`);
  if (page === index) throw new Error('The built index.html has no <head> element.');

  const store = new WorldStore(data);
  await store.prepare();

  /** @type {{id: string, beat: number} | null} */
  let claim = null;
  let tail = Promise.resolve();
  /** @type {NodeJS.Timeout | undefined} */
  let idleTimer;
  let origin = '';
  let host = '';

  const release = () => {
    claim = null;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (!claim) onIdle(); }, grace);
  };
  const active = () => {
    if (claim && Date.now() - claim.beat > CLAIM_TIMEOUT) release();
    return claim;
  };

  // A window that crashed or was killed sends no close beacon, so expire stale claims.
  const sweep = setInterval(active, 30_000);
  sweep.unref();

  /** @param {Request} request */
  const trusted = request => request.headers.host === host;

  /** @param {Request} request */
  async function body(request) {
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > MAX_BODY) throw new RequestError(413, 'Request too large.');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  /** @param {Request} request @param {string} name */
  async function api(request, name) {
    if (request.method !== 'POST') throw new RequestError(405, 'Method not allowed.');
    if (request.headers.origin !== origin) throw new RequestError(403, 'Untrusted origin.');
    if (name === 'closed') {
      // Sent with navigator.sendBeacon on pagehide, which cannot set headers.
      const { token: sent, page: id } = JSON.parse(await body(request));
      if (sent === token && claim?.id === id) release();
      return null;
    }
    if (request.headers['x-wildstrata-token'] !== token) throw new RequestError(403, 'Untrusted game window.');
    const pageId = request.headers['x-wildstrata-page'];
    if (typeof pageId !== 'string' || !/^[0-9a-f-]{36}$/.test(pageId)) throw new RequestError(400, 'Missing page id.');
    const text = await body(request);
    const args = text ? JSON.parse(text) : [];
    if (!Array.isArray(args)) throw new RequestError(400, 'Arguments must be an array.');

    const current = active();
    if (name === 'claim') {
      if (current && current.id !== pageId) throw new RequestError(409, 'WildStrata is already open in another window.');
      claim = { id: pageId, beat: Date.now() };
      clearTimeout(idleTimer);
      onClaim();
      return null;
    }
    if (!current || current.id !== pageId) throw new RequestError(409, 'WildStrata is already open in another window.');
    current.beat = Date.now();
    if (name === 'heartbeat') return null;
    if (name === 'quit') {
      await tail;
      release();
      return null;
    }
    if (!Object.hasOwn(operations, name)) throw new RequestError(404, 'Unknown operation.');
    const operation = /** @type {keyof typeof operations} */ (name);
    if (args.length !== operations[operation]) throw new RequestError(400, 'Wrong number of arguments.');
    const run = tail.then(() => /** @type {(...values: unknown[]) => Promise<unknown>} */ (store[operation]).apply(store, args));
    tail = run.then(() => {}, () => {});
    return run;
  }

  /** @param {Request} request @param {Response} response */
  async function handle(request, response) {
    const url = new URL(request.url ?? '/', origin);
    if (!trusted(request)) {
      response.writeHead(421, headers).end();
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      try {
        const value = await api(request, url.pathname.slice(5));
        response.writeHead(200, { ...headers, 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, value: value ?? null }));
      } catch (error) {
        const status = error instanceof RequestError ? error.status : error instanceof SyntaxError ? 400 : 200;
        const message = error instanceof RequestError ? error.message : error instanceof SyntaxError ? 'Malformed request.' : storageMessage(error);
        response.writeHead(status, { ...headers, 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: false, error: message }));
      }
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, headers).end();
      return;
    }
    const pathname = url.pathname === '/' ? '/index.html' : url.pathname;
    const path = resolve(root, '.' + decodeURIComponent(pathname));
    const type = mime[extname(path)];
    if (!path.startsWith(root + sep) || !type) {
      response.writeHead(404, headers).end();
      return;
    }
    try {
      const bytes = pathname === '/index.html' ? Buffer.from(page) : await readFile(path);
      response.writeHead(200, { ...headers, 'Content-Type': type }).end(request.method === 'HEAD' ? undefined : bytes);
    } catch {
      response.writeHead(404, headers).end();
    }
  }

  const server = createServer((request, response) => {
    handle(request, response).catch(() => { if (!response.headersSent) response.writeHead(500, headers); response.end(); });
  });
  await new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => done(undefined));
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('The launcher server has no TCP address.');
  host = `127.0.0.1:${address.port}`;
  origin = `http://${host}`;

  return {
    url: origin + '/',
    port: address.port,
    token,
    store,
    /** Waits for queued saves, then stops the server. */
    async close() {
      clearTimeout(idleTimer);
      clearInterval(sweep);
      await tail;
      const closed = new Promise(done => server.close(() => done(undefined)));
      server.closeAllConnections();
      await closed;
    },
  };
}
