// WildStrata launcher: serves the built game locally with Node and opens it in
// a Microsoft Edge (or Chrome) app window. Worlds are saved as files in the
// same folder the Electron build uses.
//
//   node launcher/launch.js               start in the background and open the game
//   node launcher/launch.js --foreground  stay attached and log to the console
//   --data <folder>                       use another data folder (for testing)
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { appWindowArgs, findBrowser } from './browser.js';
import { startServer } from './server.js';

const root = resolve(import.meta.dirname, '..');
/** The page must claim the game within this time after the window opens. */
const STARTUP_TIMEOUT = 90_000;

/** @param {string[]} argv */
export function parseArgs(argv) {
  const options = { serve: false, foreground: false, data: '' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--serve') options.serve = true;
    else if (arg === '--foreground') options.foreground = true;
    else if (arg === '--data' && argv[i + 1]) options.data = resolve(argv[++i]);
    else throw new Error(`Unknown launcher option: ${arg}`);
  }
  return options;
}

/** Default data folder, shared with the Electron build (%APPDATA%\WildStrata). */
export function defaultDataFolder(env = process.env) {
  if (!env.APPDATA) throw new Error('APPDATA is not set.');
  return join(env.APPDATA, 'WildStrata');
}

/** @param {number} pid */
function running(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

/** @param {string} data @param {boolean} foreground */
function logger(data, foreground) {
  const path = join(data, 'launcher.log');
  writeFileSync(path, '');
  /** @param {unknown[]} parts */
  return (...parts) => {
    const line = `${new Date().toISOString()} ${parts.map(part => part instanceof Error ? part.stack ?? part.message : String(part)).join(' ')}`;
    appendFileSync(path, line + '\n');
    if (foreground) console.log(line);
  };
}

/** @param {string} url @param {string} data @param {(...parts: unknown[]) => void} log */
function openWindow(url, data, log) {
  const browser = findBrowser(process.env);
  if (browser) {
    log('Opening', browser);
    spawn(browser, appWindowArgs(url, join(data, 'launcher-browser')), { detached: true, stdio: 'ignore' }).unref();
  } else {
    log('Microsoft Edge and Google Chrome were not found. Opening the default browser.');
    spawn('cmd.exe', ['/d', '/c', 'start', '""', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }
}

/** @param {{foreground: boolean, data: string}} options */
async function serve(options) {
  const data = options.data || defaultDataFolder();
  mkdirSync(data, { recursive: true });
  const log = logger(data, options.foreground);
  const lock = join(data, 'launcher.lock');

  try {
    const existing = JSON.parse(readFileSync(lock, 'utf8'));
    if (Number.isInteger(existing.pid) && running(existing.pid) && Number.isInteger(existing.port)) {
      const url = `http://127.0.0.1:${existing.port}/`;
      const reply = await fetch(url, { method: 'HEAD' }).catch(() => null);
      if (reply?.ok) {
        log('WildStrata is already running. Opening another window.');
        openWindow(url, data, log);
        return;
      }
    }
    rmSync(lock, { force: true });
  } catch { /* No usable lock. */ }

  try {
    writeFileSync(lock, JSON.stringify({ pid: process.pid, port: 0 }), { flag: 'wx' });
  } catch (error) {
    log('Another launcher is starting.', error);
    return;
  }

  let stopping = false;
  /** @type {Awaited<ReturnType<typeof startServer>> | null} */
  let server = null;
  const stop = async (/** @type {string} */ reason) => {
    if (stopping) return;
    stopping = true;
    log('Stopping:', reason);
    clearTimeout(startup);
    await server?.close().catch(error => log(error));
    rmSync(lock, { force: true });
  };
  const startup = setTimeout(() => { void stop('the game window did not open'); }, STARTUP_TIMEOUT);

  try {
    server = await startServer({
      assets: join(root, 'dist'),
      data,
      onIdle: () => { void stop('the game window closed'); },
      onClaim: () => { clearTimeout(startup); log('The game window is open.'); },
    });
  } catch (error) {
    log('Could not start WildStrata. Run `pnpm build` first if dist/ is missing.', error);
    await stop('startup failed');
    process.exitCode = 1;
    return;
  }
  writeFileSync(lock, JSON.stringify({ pid: process.pid, port: server.port }));
  log('Serving', server.url, 'with data in', data);
  for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGBREAK'])) {
    process.once(signal, () => { void stop(signal); });
  }
  openWindow(server.url, data, log);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.serve || options.foreground) {
    await serve(options);
    return;
  }
  // Relaunch detached without a console window, so the shortcut leaves nothing behind.
  const args = [import.meta.filename, '--serve', ...(options.data ? ['--data', options.data] : [])];
  spawn(process.execPath, args, { detached: true, stdio: 'ignore', windowsHide: true, cwd: root }).unref();
}

if (import.meta.filename === resolve(process.argv[1] ?? '')) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
