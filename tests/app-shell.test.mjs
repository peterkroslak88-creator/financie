// Testy „obalu“ appky: inštalácia na plochu iPhonu, offline režim a súkromie (žiadne externé adresy).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { computeBuild, DOCS } from '../tools/build.mjs';

const docs = (path) => join(DOCS, path);

async function pngInfo(path) {
  const bytes = await readFile(path);
  assert.equal(bytes.toString('ascii', 1, 4), 'PNG', `${path} nie je PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), colorType: bytes[25] };
}

test('manifest umožní inštaláciu ako plnohodnotnej appky', async () => {
  const manifest = JSON.parse(await readFile(docs('manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.name, 'Finančný analytik');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  for (const size of [192, 512]) {
    const entry = manifest.icons.find((i) => i.sizes === `${size}x${size}` && (i.purpose || 'any').split(' ').includes('any'));
    assert.ok(entry, `chýba ikona ${size} px`);
    const info = await pngInfo(docs(entry.src));
    assert.deepEqual([info.width, info.height], [size, size]);
  }
});

test('index.html má všetko potrebné pre iPhone', async () => {
  const html = await readFile(docs('index.html'), 'utf8');
  assert.match(html, /<html lang="sk">/);
  assert.match(html, /<link rel="manifest" href="manifest\.webmanifest">/);
  assert.match(html, /<link rel="apple-touch-icon" href="icons\/apple-touch-icon\.png">/);
  assert.match(html, /name="viewport" content="[^"]*viewport-fit=cover/);
  assert.match(html, /name="apple-mobile-web-app-capable" content="yes"/);
  assert.match(html, /name="apple-mobile-web-app-title" content="Financie"/);
  assert.match(html, /name="apple-mobile-web-app-status-bar-style"/);

  const apple = await pngInfo(docs('icons/apple-touch-icon.png'));
  assert.deepEqual([apple.width, apple.height], [180, 180]);
  assert.equal(apple.colorType, 2, 'ikona pre iPhone má byť bez priehľadných miest');
});

test('bezpečnostný zámok (CSP) povoľuje len vlastnú adresu appky', async () => {
  const html = await readFile(docs('index.html'), 'utf8');
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.ok(csp, 'chýba CSP');
  const directives = Object.fromEntries(
    csp.split(';').map((d) => d.trim().split(/\s+/)).filter((parts) => parts[0]).map(([name, ...values]) => [name, values]),
  );
  assert.deepEqual(directives['default-src'], ["'self'"]);
  assert.deepEqual(directives['connect-src'], ["'self'"]);
  assert.deepEqual(directives['script-src'], ["'self'"]);
  assert.deepEqual(directives['form-action'], ["'none'"]);
  for (const [name, values] of Object.entries(directives)) {
    for (const value of values) assert.ok(!/^(https?:|\*)/.test(value), `${name} povoľuje externý zdroj ${value}`);
  }
});

test('kód appky neobsahuje žiadne externé adresy (žiadne CDN, API ani sledovanie)', async () => {
  const { files } = await computeBuild();
  const ownFiles = files.filter((f) => !f.startsWith('vendor/') && /\.(html|js|mjs|css|webmanifest|json|svg)$/.test(f));
  const allowed = /^https?:\/\/www\.w3\.org\//; // len menný priestor SVG, nie je to sieťová adresa
  for (const file of [...ownFiles, 'sw.js']) {
    const text = await readFile(docs(file), 'utf8');
    for (const match of text.matchAll(/https?:\/\/[^\s"'`)<>]+/g)) {
      assert.ok(allowed.test(match[0]), `${file}: externá adresa ${match[0]}`);
    }
    assert.doesNotMatch(text, /(?:src|href)\s*=\s*["']\/\//, `${file}: adresa bez protokolu`);
    assert.doesNotMatch(text, /\bimportScripts\s*\(\s*["']https?:/, `${file}: načítanie skriptu z internetu`);
  }
});

test('zoznam offline súborov je aktuálny (inak spusti npm run build)', async () => {
  const { appVersion, buildId, files } = await computeBuild();
  const sw = await readFile(docs('sw.js'), 'utf8');
  assert.equal(sw.match(/const VERSION = '([^']+)'/)?.[1], `${appVersion}-${buildId}`,
    'Súbory appky sa zmenili – spusti `npm run build`.');
  const listed = JSON.parse(sw.match(/const FILES = (\[[\s\S]*?\]);/)[1]);
  for (const file of listed) if (file !== './') assert.ok(existsSync(docs(file)), `v zozname je neexistujúci súbor ${file}`);
  for (const file of files) assert.ok(listed.includes(file), `${file} chýba v zozname offline súborov`);
  assert.match(await readFile(docs('js/version.js'), 'utf8'), new RegExp(`BUILD_ID = '${buildId}'`));
});
