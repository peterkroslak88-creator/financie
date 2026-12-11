// Pripraví novú verziu appky: spočíta odtlačok všetkých súborov v docs/,
// zapíše verziu a zoznam súborov pre offline režim do docs/sw.js a docs/js/version.js.
// Spustenie: npm run build (po každej zmene v priečinku docs/)
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DOCS = fileURLToPath(new URL('../docs/', import.meta.url));
const GENERATED = new Set(['sw.js', 'js/version.js']);
const PRECACHE_BLOCK = /\/\/ <precache>[\s\S]*?\/\/ <\/precache>/;

async function walk(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else files.push(full);
  }
  return files;
}

/** Súbory appky (relatívne cesty s lomkami), bez generovaných súborov. */
export async function collectAppFiles() {
  const files = (await walk(DOCS))
    .map((file) => relative(DOCS, file).split(sep).join('/'))
    .filter((file) => !GENERATED.has(file) && !file.endsWith('.map'));
  return files.sort();
}

export async function computeBuild() {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const files = await collectAppFiles();
  const hash = createHash('sha256');
  hash.update(pkg.version);
  hash.update((await readFile(join(DOCS, 'sw.js'), 'utf8')).replace(PRECACHE_BLOCK, ''));
  for (const file of files) {
    hash.update(`\0${file}\0`);
    hash.update(await readFile(join(DOCS, file)));
  }
  return { appVersion: pkg.version, buildId: hash.digest('hex').slice(0, 10), files };
}

async function main() {
  const { appVersion, buildId, files } = await computeBuild();

  await writeFile(join(DOCS, 'js/version.js'),
    `// Tento súbor vytvára \`npm run build\` – neupravuj ho ručne.\nexport const APP_VERSION = '${appVersion}';\nexport const BUILD_ID = '${buildId}';\n`);

  const precache = ['./', ...files, 'js/version.js'];
  const swPath = join(DOCS, 'sw.js');
  const sw = await readFile(swPath, 'utf8');
  if (!PRECACHE_BLOCK.test(sw)) throw new Error('V docs/sw.js chýba blok // <precache> … // </precache>');
  const block = `// <precache>\nconst VERSION = '${appVersion}-${buildId}';\nconst FILES = ${JSON.stringify(precache, null, 2)};\n// </precache>`;
  await writeFile(swPath, sw.replace(PRECACHE_BLOCK, () => block));

  console.log(`Hotovo: verzia ${appVersion}-${buildId}, ${precache.length} súborov pre offline režim.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
