// Skopíruje knižnicu pdf.js (npm balík pdfjs-dist) priamo do appky – do docs/vendor/pdfjs/.
// Appka si ju tak nikdy nesťahuje z internetu a funguje aj offline.
// Používame „legacy“ verziu knižnice, ktorá funguje aj na starších iPhonoch.
//
// Spustenie po aktualizácii balíka pdfjs-dist: npm run vendor  (potom npm run build a npm test)
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const SOURCE = new URL('../node_modules/pdfjs-dist/', import.meta.url);
const TARGET = new URL('../docs/vendor/pdfjs/', import.meta.url);
const FILES = [
  ['legacy/build/pdf.min.mjs', 'pdf.min.mjs'],
  ['legacy/build/pdf.worker.min.mjs', 'pdf.worker.min.mjs'],
  ['LICENSE', 'LICENSE.txt'],
];

const pkg = JSON.parse(await readFile(new URL('package.json', SOURCE), 'utf8'));
await rm(TARGET, { recursive: true, force: true });
await mkdir(TARGET, { recursive: true });

for (const [from, to] of FILES) {
  let content = await readFile(new URL(from, SOURCE));
  if (to.endsWith('.mjs')) {
    // Odkaz na mapu zdrojového kódu nepotrebujeme (súbor .map do appky nedávame).
    content = Buffer.from(content.toString('utf8').replace(/\n?\/\/# sourceMappingURL=\S+\s*$/, '\n'));
  }
  await writeFile(new URL(to, TARGET), content);
}

await writeFile(new URL('VERSION.txt', TARGET),
  `pdfjs-dist ${pkg.version} (legacy build)\n` +
  'Knižnica na čítanie PDF od Mozilly (licencia Apache 2.0, pozri LICENSE.txt).\n' +
  'Nekopíruj sem nič ručne – súbory vytvára príkaz npm run vendor.\n');

console.log(`Hotovo: pdf.js ${pkg.version} je v docs/vendor/pdfjs/.`);
