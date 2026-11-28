import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const production = process.argv.includes('--dist');
const root = new URL(production ? '../dist/' : '../', import.meta.url);
const host = '127.0.0.1';
const port = Number(process.env.PORT ?? 4173);
const files = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/style.css', 'style.css'],
]);
for (const name of await readdir(new URL('src/', root))) {
  if (name.endsWith('.js')) files.set(`/src/${name}`, `src/${name}`);
}

const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const path = files.get(request.url?.split('?')[0]);
  if (!path) {
    response.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(new URL(path, root));
    const extension = path.split('.').at(-1);
    const types = { html: 'text/html', css: 'text/css', js: 'text/javascript' };
    response.writeHead(200, { 'Content-Type': `${types[extension]}; charset=utf-8`, 'Cache-Control': 'no-store' });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch (error) {
    console.error(error);
    response.writeHead(500).end();
  }
});
server.listen(port, host, () => console.log(`Local: http://${host}:${server.address().port}/ (${fileURLToPath(root)})`));
