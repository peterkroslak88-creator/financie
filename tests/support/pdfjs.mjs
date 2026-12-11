// pdf.js v testoch: používa presne tú kópiu knižnice, ktorá je v appke (docs/vendor/pdfjs).
import { readFile } from 'node:fs/promises';

const VENDOR = new URL('../../docs/vendor/pdfjs/', import.meta.url);
let loading = null;

export function loadPdfjs() {
  if (!loading) loading = importQuietly();
  return loading;
}

async function importQuietly() {
  // V Node.js knižnica hlási, že chýbajú nástroje na kreslenie strán. Na čítanie textu ich netreba.
  const { log, warn } = console;
  const filter = (original) => (...args) => {
    if (!/^Warning: Cannot (load|polyfill)/.test(String(args[0]))) original(...args);
  };
  console.log = filter(log);
  console.warn = filter(warn);
  try {
    const pdfjs = await import(new URL('pdf.min.mjs', VENDOR).href);
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', VENDOR).href;
    return pdfjs;
  } finally {
    console.log = log;
    console.warn = warn;
  }
}

/** Testovací súbor z tests/data/ ako bajty. */
export async function readTestFile(name) {
  return new Uint8Array(await readFile(new URL(`../data/${name}`, import.meta.url)));
}
