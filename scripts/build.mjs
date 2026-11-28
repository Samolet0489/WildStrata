import { cp, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);
await mkdir(dist, { recursive: true });
for (const name of ['index.html', 'style.css', 'src']) {
  await cp(fileURLToPath(new URL(name, root)), fileURLToPath(new URL(name, dist)), { recursive: true });
}
console.log(`Built ${fileURLToPath(dist)}`);
