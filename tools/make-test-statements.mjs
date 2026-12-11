// Vytvorí VYMYSLENÉ testovacie výpisy vo formáte PDF do priečinka tests/data/.
// Obsah (mená, IBAN-y, sumy) je v tests/support/fictional-statements.mjs – nič z neho nie je skutočné.
// Spustenie: npm run fixtures   (potrebuje písmo Courier New, ktoré je vo Windows)
import { mkdir, writeFile } from 'node:fs/promises';
import PDFDocument from 'pdfkit';
import { STATEMENTS, PDF_FILES, TEST_PDF_PASSWORD, renderStatement } from '../tests/support/fictional-statements.mjs';

const OUT = new URL('../tests/data/', import.meta.url);
const FONT = process.env.STATEMENT_FONT || 'C:/Windows/Fonts/cour.ttf';
const FONT_SIZE = 8;
const LINE_HEIGHT = 9.6;
const LEFT = 62;
const TOP = 40;

function renderPdf(pages, extraOptions = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 0,
      autoFirstPage: false,
      info: {
        Title: 'Vymyslený výpis z účtu (testovacie dáta)',
        Author: 'Finančný analytik – testy',
        CreationDate: new Date('2026-12-01T08:00:00Z'),
      },
      ...extraOptions,
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.registerFont('mono', FONT);
    for (const lines of pages) {
      doc.addPage();
      doc.font('mono').fontSize(FONT_SIZE);
      lines.forEach((line, index) => {
        if (line.trim()) doc.text(line, LEFT, TOP + index * LINE_HEIGHT, { lineBreak: false });
      });
    }
    doc.end();
  });
}

await mkdir(OUT, { recursive: true });

const october = renderStatement(STATEMENTS.october);
const november = renderStatement(STATEMENTS.november);

await writeFile(new URL(PDF_FILES.october, OUT), await renderPdf(october));
await writeFile(new URL(PDF_FILES.november, OUT), await renderPdf(november));
await writeFile(new URL(PDF_FILES.novemberLocked, OUT), await renderPdf(november, {
  pdfVersion: '1.7', // šifrovanie AES-128
  userPassword: TEST_PDF_PASSWORD,
  ownerPassword: `${TEST_PDF_PASSWORD}-vlastnik`,
  permissions: { printing: 'highResolution' },
}));

await writeFile(new URL('README.md', OUT), `# Vymyslené testovacie výpisy

Tieto PDF sú **úplne vymyslené** (meno, adresa, IBAN-y, karta aj sumy). Slúžia na automatické testy
a na vyskúšanie importu v appke. Vytvára ich príkaz \`npm run fixtures\` – ručne ich neupravuj.

| Súbor | Čo obsahuje |
|---|---|
| \`${PDF_FILES.october}\` | október 2026, ${STATEMENTS.october.movements.length} platieb, ${october.length} strán |
| \`${PDF_FILES.november}\` | november 2026, ${STATEMENTS.november.movements.length} platieb, ${november.length} strany |
| \`${PDF_FILES.novemberLocked}\` | ten istý november, ale chránený heslom |

Heslo k zamknutému výpisu: \`${TEST_PDF_PASSWORD}\` (len pre tento vymyslený súbor).

Do tohto priečinka **nikdy nedávaj skutočné výpisy** – do repozitára smú len súbory, ktorých názov začína \`vymysleny-\`.
`);

console.log(`Hotovo: ${Object.values(PDF_FILES).join(', ')} v tests/data/ (október ${october.length} strán, november ${november.length} strany).`);
