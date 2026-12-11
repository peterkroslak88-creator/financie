// Čítanie textu z PDF pomocou knižnice pdf.js (je uložená priamo v appke, nič sa nesťahuje).
// Výsledok: pre každú stranu zoznam riadkov. Výpis Tatra banky má písmo s pevnou šírkou
// znakov, preto sa text skladá späť do stĺpcov presne tak, ako je vytlačený.

import { ImportError } from './errors.js';

/**
 * Otvorí PDF a vráti riadky textu po stranách: [[riadok, …], …].
 * `askPassword({ incorrect })` sa zavolá, keď je PDF chránené heslom; vráti heslo alebo null (zrušiť).
 * Heslo sa nikam neukladá – pdf.js ho použije len na otvorenie súboru.
 */
export async function readPdfLines(pdfjs, data, { askPassword, onPage } = {}) {
  const task = pdfjs.getDocument({
    data,
    isEvalSupported: false, // žiadne spúšťanie kódu z PDF
    disableFontFace: true, // nevkladať písma do stránky – na čítanie textu netreba
    useSystemFonts: true, // nesťahovať štandardné písma
    enableXfa: false,
    stopAtErrors: false,
    verbosity: 0,
  });

  let cancelled = false;
  if (askPassword) {
    task.onPassword = (updatePassword, reason) => {
      const incorrect = reason === pdfjs.PasswordResponses?.INCORRECT_PASSWORD;
      Promise.resolve()
        .then(() => askPassword({ incorrect }))
        .then((password) => {
          if (typeof password === 'string' && password !== '') updatePassword(password);
          else {
            cancelled = true;
            task.destroy();
          }
        }, () => {
          cancelled = true;
          task.destroy();
        });
    };
  }

  let pdf;
  try {
    pdf = await task.promise;
  } catch (err) {
    if (cancelled) throw new ImportError('cancelled', 'Import bol zrušený.');
    if (err?.name === 'PasswordException') throw new ImportError('password', 'Výpis je chránený heslom.', { cause: err });
    if (err?.name === 'InvalidPDFException') {
      throw new ImportError('not-pdf', 'Súbor sa nedá otvoriť ako PDF. Skontroluj, či je to výpis vo formáte PDF.', { cause: err });
    }
    throw new ImportError('unreadable', 'PDF sa nepodarilo prečítať.', { cause: err });
  }

  try {
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number += 1) {
      onPage?.(number, pdf.numPages);
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      pages.push(content.items);
      page.cleanup();
    }
    return buildDocumentLines(pages);
  } finally {
    await task.destroy();
  }
}

/** Z kúskov textu (pdf.js „items“) poskladá riadky pre všetky strany s rovnakými stĺpcami. */
export function buildDocumentLines(pagesItems) {
  const pages = pagesItems.map((items) => (items || []).map(toTextRun).filter(Boolean));
  const runs = pages.flat();
  if (!runs.length) return pages.map(() => []);
  const charWidth = estimateCharWidth(runs);
  const originX = Math.min(...runs.map((run) => run.x));
  return pages.map((pageRuns) => buildPageLines(pageRuns, { charWidth, originX }));
}

function toTextRun(item) {
  if (!item || typeof item.str !== 'string') return null;
  const text = item.str.normalize('NFC');
  if (!text.trim()) return null;
  const [a, b, c, d, x, y] = Array.isArray(item.transform) ? item.transform : [];
  if (![a, b, c, d, x, y].every(Number.isFinite)) return null;
  if (Math.abs(b) > 0.001 || Math.abs(c) > 0.001 || a <= 0) return null; // len vodorovný text
  return { text, x, y, width: Number(item.width) || 0, size: Math.abs(d) || a };
}

/** Šírka jedného znaku (písmo s pevnou šírkou) – medián z kúskov textu. */
function estimateCharWidth(runs) {
  const widths = runs
    .filter((run) => run.width > 0 && run.text.length >= 2)
    .map((run) => run.width / run.text.length)
    .sort((p, q) => p - q);
  if (widths.length) return widths[Math.floor(widths.length / 2)];
  const sizes = runs.map((run) => run.size).sort((p, q) => p - q);
  return sizes[Math.floor(sizes.length / 2)] * 0.6;
}

export function buildPageLines(runs, { charWidth, originX }) {
  const sorted = [...runs].sort((p, q) => q.y - p.y || p.x - q.x);
  const lines = [];
  for (const run of sorted) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line.y - run.y) <= Math.max(line.size, run.size) * 0.4) line.runs.push(run);
    else lines.push({ y: run.y, size: run.size, runs: [run] });
  }
  return lines
    .map((line) => joinRuns(line.runs.sort((p, q) => p.x - q.x), charWidth, originX))
    .filter((text) => text.trim() !== '');
}

function joinRuns(runs, charWidth, originX) {
  let out = '';
  let previousEnd = -Infinity;
  for (const run of runs) {
    const column = Math.max(0, Math.round((run.x - originX) / charWidth));
    if (column > out.length) out += ' '.repeat(column - out.length);
    else if (out && !out.endsWith(' ') && run.x - previousEnd > charWidth * 0.3) out += ' ';
    out += run.text;
    previousEnd = run.x + run.width;
  }
  return out.replace(/\s+$/, '');
}
