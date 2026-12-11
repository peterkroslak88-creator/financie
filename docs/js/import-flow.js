// Import výpisu krok za krokom: výber súboru → heslo (ak treba) → čítanie PDF → kontrola
// so súhrnom SPOLU → preskočenie duplicít → uloženie → súhrn.
// Súbor sa číta len v tomto zariadení; nikam sa neposiela a neukladá sa ani heslo k nemu.

import { h, icon, dialog, busy, toast, keyValueList } from './ui.js';
import { formatMoney, formatDate } from './format.js';
import { countPayments } from './transactions.js';
import { loadPdfjs } from './import/pdf-loader.js';
import { readPdfLines } from './import/pdf-text.js';
import { parseTatraStatement } from './import/tatra-pdf.js';
import { prepareImport, saveImport } from './import/importer.js';
import { ImportError } from './import/errors.js';
import { anonymizePages } from './import/anonymize.js';

const MAX_FILE_SIZE = 25 * 1024 * 1024;
let fileInput = null;
let running = false;

/** Pripraví skryté políčko na výber súboru (na iPhone otvorí appku Súbory). */
export function setupImport(app) {
  fileInput = h('input', {
    type: 'file',
    id: 'statement-file',
    class: 'visually-hidden',
    accept: '.pdf,application/pdf',
    tabindex: '-1',
    'aria-hidden': 'true',
  });
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (file) importStatementFile(app, file);
  });
  document.body.append(fileInput);
}

export function chooseStatementFile() {
  if (!running) fileInput?.click();
}

export function importButton(label = 'Importovať výpis', { primary = true } = {}) {
  return h('button', { class: `btn ${primary ? 'btn-primary' : 'btn-secondary'} btn-block`, type: 'button', onclick: chooseStatementFile },
    icon('i-upload'), label);
}

export async function importStatementFile(app, file) {
  if (running) return;
  running = true;
  const progress = busy('Otváram výpis…');
  let lines = null;
  try {
    // CSV (krok 6) príde až podľa ukážky výpisu od používateľa. Jeho rozbor bude vracať rovnaký tvar výpisu
    // ako parseTatraStatement, takže prepareImport a saveImport zostanú rovnaké.
    if (/\.(csv|txt|xlsx?)$/i.test(file.name || '')) {
      throw new ImportError('not-pdf', 'Import CSV pribudne neskôr. Zatiaľ vyber výpis vo formáte PDF.');
    }
    if (file.size > MAX_FILE_SIZE) throw new ImportError('too-big', 'Súbor je na výpis z účtu príliš veľký.');

    const data = new Uint8Array(await file.arrayBuffer());
    const pdfjs = await loadPdfjs();
    lines = await readPdfLines(pdfjs, data, {
      askPassword: async (options) => {
        progress.hide();
        try {
          return await askPdfPassword(options);
        } finally {
          progress.show();
        }
      },
      onPage: (page, pages) => progress.update(`Čítam stranu ${page} z ${pages}…`),
    });

    progress.update('Kontrolujem platby…');
    const statement = parseTatraStatement(lines);
    const prepared = await prepareImport(app.db, statement);
    progress.close();

    if (!statement.check.ok && !(await confirmCheckProblems(statement))) return;
    if (prepared.total === 0) {
      await dialog({
        title: 'Výpis neobsahuje žiadne platby',
        message: `Vo výpise č. ${statement.statementNumber ?? '?'} nie je žiadny pohyb, takže nie je čo pridať.`,
        buttons: [{ text: 'OK', value: true, class: 'btn-primary' }],
      });
      return;
    }
    if (prepared.newRecords.length === 0) {
      await showAlreadyImported(prepared);
      return;
    }
    await saveImport(app.db, prepared);
    app.refresh();
    await showSummary(prepared, statement);
  } catch (err) {
    progress.close();
    if (err instanceof ImportError && err.code === 'cancelled') return;
    console.error(err);
    await showImportError(err, err?.lines || lines);
  } finally {
    progress.close();
    running = false;
  }
}

async function askPdfPassword({ incorrect }) {
  let hint = incorrect ? 'Toto heslo nesedí. Skús ho zadať znova.' : null;
  for (;;) {
    const field = h('input', {
      class: 'field',
      type: 'password',
      autocomplete: 'off',
      autocapitalize: 'off',
      autocorrect: 'off',
      spellcheck: 'false',
      enterkeyhint: 'go',
      'aria-label': 'Heslo k PDF',
    });
    const result = await dialog({
      title: incorrect ? 'Nesprávne heslo' : 'Výpis je chránený heslom',
      message: 'Zadaj heslo k tomuto PDF. Appka ho použije len na otvorenie súboru a nikam ho neuloží.',
      content: h('div', { class: 'dialog-field' }, field, hint ? h('p', { class: 'field-error', role: 'alert' }, hint) : null),
      initialFocus: field,
      enterValue: 'ok',
      buttons: [{ text: 'Zrušiť', value: null }, { text: 'Otvoriť', value: 'ok', class: 'btn-primary' }],
    });
    const password = result === 'ok' ? field.value : null;
    field.value = '';
    if (result !== 'ok') return null;
    if (password) return password;
    hint = 'Zadaj heslo.';
  }
}

function describeCheck(check, currency) {
  return check.problems.map((problem) => {
    if (problem.part === 'summary') return 'Vo výpise sa nenašiel súhrn SPOLU, takže sa počet a súčet platieb nedá skontrolovať.';
    if (problem.part === 'balance') {
      return `Zostatok: podľa výpisu ${formatMoney(problem.expected, currency)}, podľa načítaných platieb ${formatMoney(problem.actual, currency)}.`;
    }
    const name = problem.part === 'db' ? 'Výdavky (DB)' : 'Príjmy (CR)';
    if (problem.missing) return `${name}: súčet vo výpise chýba.`;
    return `${name}: vo výpise ${countPayments(problem.expected.count)} spolu ${formatMoney(problem.expected.sum, currency)}, `
      + `appka načítala ${countPayments(problem.actual.count)} spolu ${formatMoney(problem.actual.sum, currency)}.`;
  });
}

async function confirmCheckProblems(statement) {
  for (;;) {
    const choice = await dialog({
      title: statement.check.status === 'missing' ? 'Súčty sa nedajú skontrolovať' : 'Súčty nesedia so súhrnom výpisu',
      message: 'Niektoré platby sa možno nenačítali správne:',
      content: h('div', {},
        h('ul', { class: 'problem-list' }, describeCheck(statement.check, statement.currency).map((text) => h('li', {}, text))),
        h('p', { class: 'dialog-message' }, 'Môžeš import zrušiť, alebo platby importovať aj tak a skontrolovať ich v zozname.')),
      buttons: [
        { text: 'Importovať aj tak', value: 'import', class: 'btn-primary' },
        { text: 'Zobraziť štruktúru výpisu', value: 'structure' },
        { text: 'Zrušiť', value: null },
      ],
    });
    if (choice === 'structure') await showStructure(statement.lines);
    else return choice === 'import';
  }
}

function checkText(record) {
  if (record.checkStatus === 'ok') {
    const { db, cr } = record.parsed;
    return `✓ sedí (výdavky ${countPayments(db.count)}, príjmy ${countPayments(cr.count)})`;
  }
  return record.checkStatus === 'missing' ? 'súhrn vo výpise chýbal' : '⚠︎ nesedí – importované aj tak';
}

async function showSummary(prepared, statement) {
  const record = prepared.importRecord;
  const uncategorized = prepared.newRecords.filter((tx) => !tx.categoryId).length;
  const choice = await dialog({
    title: `Výpis č. ${record.statementNumber ?? '?'} je v appke`,
    content: keyValueList([
      ['Obdobie', `${formatDate(record.periodFrom)} – ${formatDate(record.periodTo)}`],
      ['Nové platby', String(prepared.newRecords.length)],
      prepared.duplicates ? ['Preskočené (už boli v appke)', String(prepared.duplicates)] : null,
      ['Nezaradené do kategórií', `${uncategorized}`],
      ['Kontrola so súhrnom SPOLU', checkText(record)],
      record.closingBalance !== null ? ['Zostatok na účte', formatMoney(record.closingBalance, statement.currency)] : null,
    ]),
    buttons: uncategorized
      ? [
        { text: 'Roztriediť nezaradené', value: 'sort', class: 'btn-primary' },
        { text: 'Zobraziť platby', value: 'show' },
        { text: 'Hotovo', value: null },
      ]
      : [{ text: 'Hotovo', value: null }, { text: 'Zobraziť platby', value: 'show', class: 'btn-primary' }],
  });
  if (choice === 'show') window.location.hash = '#/platby';
  else if (choice === 'sort') window.location.hash = '#/nezaradene';
}

async function showAlreadyImported(prepared) {
  const record = prepared.importRecord;
  await dialog({
    title: 'Tento výpis už v appke je',
    message: `Všetky platby z výpisu č. ${record.statementNumber ?? '?'} (${formatDate(record.periodFrom)} – ${formatDate(record.periodTo)}) `
      + `už v appke sú – preskočené: ${countPayments(prepared.duplicates)}. Nič nové sa nepridalo.`,
    buttons: [{ text: 'OK', value: true, class: 'btn-primary' }],
  });
}

const ERROR_TITLES = {
  'not-statement': 'Toto nevyzerá ako výpis z Tatra banky',
  'no-text': 'V PDF nie je text',
  'not-pdf': 'Súbor sa nedá otvoriť',
  'too-big': 'Súbor je príliš veľký',
  password: 'Výpis je chránený heslom',
  unreadable: 'PDF sa nepodarilo prečítať',
};

async function showImportError(err, lines) {
  const known = err instanceof ImportError;
  const buttons = [{ text: 'Zavrieť', value: null, class: 'btn-primary' }];
  if (lines?.length) buttons.unshift({ text: 'Zobraziť štruktúru', value: 'structure' });
  const choice = await dialog({
    title: (known && ERROR_TITLES[err.code]) || 'Import sa nepodaril',
    message: known ? err.message : `Nastala neočakávaná chyba: ${err?.message || err}`,
    buttons,
  });
  if (choice === 'structure') await showStructure(lines);
}

/** Rozloženie výpisu bez osobných údajov – na hľadanie chyby, keď import nefunguje. */
async function showStructure(lines) {
  const text = anonymizePages(lines);
  const pre = h('pre', { class: 'structure', tabindex: '0' }, text);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Skopírované.');
    } catch {
      const range = document.createRange();
      range.selectNodeContents(pre);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      toast('Text je označený – skopíruj ho.');
    }
  };
  await dialog({
    title: 'Štruktúra výpisu bez osobných údajov',
    message: 'Písmená sú nahradené znakom x a číslice znakom 9, zostali len popisy z výpisu. Ak import nefunguje, '
      + 'skopíruj tento text a pošli ho Claudovi – podľa neho sa dá čítanie výpisu opraviť.',
    content: h('div', { class: 'structure-wrap' },
      h('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: copy }, 'Kopírovať'),
      pre),
    className: 'dialog-wide',
    buttons: [{ text: 'Zavrieť', value: null, class: 'btn-primary' }],
  });
}
