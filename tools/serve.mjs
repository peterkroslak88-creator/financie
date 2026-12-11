// Jednoduchý lokálny server na skúšanie appky v počítači (len na tomto počítači, nie v sieti).
// Spustenie: npm start  →  otvor http://localhost:8417
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../docs/', import.meta.url));
const TEST_DATA = fileURLToPath(new URL('../tests/data/', import.meta.url));
const PORT = Number(process.env.PORT) || 8417;
// Len pri skúšaní na počítači: vymyslené testovacie výpisy na adrese /__testdata__/…
// (na GitHub Pages nič také nie je – zverejňuje sa iba priečinok docs/).
const TEST_DATA_PATH = /^\/__testdata__\/(vymysleny-[\w.-]+\.pdf)$/;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.pfb': 'application/octet-stream',
  '.ttf': 'font/ttf',
  '.bcmap': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let path = decodeURIComponent(url.pathname);
    if (path.endsWith('/')) path += 'index.html';
    const testFile = path.match(TEST_DATA_PATH)?.[1];
    const base = testFile ? TEST_DATA : ROOT;
    const file = resolve(base, testFile || `.${path}`);
    if (!file.startsWith(resolve(base) + sep)) {
      res.writeHead(403).end();
      return;
    }
    const data = await readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Nenájdené');
  }
});

server.listen(PORT, 'localhost', () => {
  console.log(`Finančný analytik beží na http://localhost:${PORT}/  (zastavíš ho Ctrl+C)`);
});
