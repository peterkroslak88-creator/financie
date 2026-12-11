// Testy čítania PDF knižnicou pdf.js (tou istou kópiou, ktorá je v appke).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPdfLines, buildDocumentLines } from '../docs/js/import/pdf-text.js';
import { ImportError } from '../docs/js/import/errors.js';
import { STATEMENTS, PDF_FILES, TEST_PDF_PASSWORD, renderStatement } from './support/fictional-statements.mjs';
import { loadPdfjs, readTestFile } from './support/pdfjs.mjs';

const expectedLines = (statement) => renderStatement(statement)
  .map((lines) => lines.filter((line) => line.trim()).map((line) => line.replace(/\s+$/, '')));

test('z PDF prečíta presne tie isté riadky a stĺpce, aké sú vo výpise', async () => {
  const pdfjs = await loadPdfjs();
  for (const statement of [STATEMENTS.october, STATEMENTS.november]) {
    const lines = await readPdfLines(pdfjs, await readTestFile(statement.file));
    assert.deepEqual(lines, expectedLines(statement), statement.file);
  }
});

test('PDF chránené heslom: vypýta si heslo, zlé odmietne, so správnym ho otvorí', async () => {
  const pdfjs = await loadPdfjs();
  const asked = [];
  const answers = ['zle-heslo', TEST_PDF_PASSWORD];
  const lines = await readPdfLines(pdfjs, await readTestFile(PDF_FILES.novemberLocked), {
    askPassword: ({ incorrect }) => {
      asked.push(incorrect);
      return answers.shift();
    },
  });
  assert.deepEqual(asked, [false, true], 'najprv výzva na heslo, potom upozornenie na nesprávne heslo');
  assert.deepEqual(lines, expectedLines(STATEMENTS.november));
});

test('PDF chránené heslom: zrušenie zadania hesla zruší import', async () => {
  const pdfjs = await loadPdfjs();
  await assert.rejects(
    readPdfLines(pdfjs, await readTestFile(PDF_FILES.novemberLocked), { askPassword: () => null }),
    (err) => err instanceof ImportError && err.code === 'cancelled',
  );
  await assert.rejects(
    readPdfLines(pdfjs, await readTestFile(PDF_FILES.novemberLocked)),
    (err) => err instanceof ImportError && err.code === 'password',
  );
});

test('súbor, ktorý nie je PDF, appka odmietne', async () => {
  const pdfjs = await loadPdfjs();
  const notPdf = new TextEncoder().encode('Toto nie je PDF, len obyčajný text.');
  await assert.rejects(readPdfLines(pdfjs, notPdf), (err) => err instanceof ImportError && ['not-pdf', 'unreadable'].includes(err.code));
});

test('skladanie riadkov: stĺpce podľa polohy, drobné posuny a otočený text', () => {
  const item = (str, x, y, extra = {}) => ({ str, transform: [10, 0, 0, 10, x, y], width: str.length * 6, ...extra });
  const pages = buildDocumentLines([[
    item('Suma', 100 + 30 * 6, 700),
    item('Dátum', 100, 700),
    item('sprac.', 100 + 6 * 6, 700.4), // nepatrne iná výška – stále ten istý riadok
    item(' ', 100 + 12 * 6, 690),
    item('03.11.2026', 100, 690),
    item('53.18-', 100 + 28 * 6, 690),
    item('otočený', 50, 600, { transform: [0, 10, -10, 0, 50, 600] }),
  ]]);
  assert.deepEqual(pages, [[
    'Dátum sprac.                  Suma',
    '03.11.2026                  53.18-',
  ]]);
});
