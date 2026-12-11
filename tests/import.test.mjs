// Testy importu do databázy: uloženie, duplicity, súkromie a odstránenie importu.
import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Database } from '../docs/js/db.js';
import { readPdfLines } from '../docs/js/import/pdf-text.js';
import { parseTatraStatement } from '../docs/js/import/tatra-pdf.js';
import { prepareImport, saveImport, deleteImport } from '../docs/js/import/importer.js';
import { STATEMENTS, ACCOUNT, PDF_FILES, TEST_PDF_PASSWORD, expectedMovement } from './support/fictional-statements.mjs';
import { loadPdfjs, readTestFile } from './support/pdfjs.mjs';

let counter = 0;
const freshDb = () => new Database({ name: `import-test-${process.pid}-${(counter += 1)}` });

async function statementFromPdf(file, password) {
  const pdfjs = await loadPdfjs();
  const lines = await readPdfLines(pdfjs, await readTestFile(file), password ? { askPassword: () => password } : {});
  return parseTatraStatement(lines);
}

async function importPdf(db, file, password) {
  const prepared = await prepareImport(db, await statementFromPdf(file, password));
  await saveImport(db, prepared);
  return prepared;
}

test('import uloží všetky platby, záznam o importe a účet', async () => {
  const db = freshDb();
  const prepared = await importPdf(db, PDF_FILES.october);
  const model = STATEMENTS.october;
  assert.equal(prepared.newRecords.length, model.movements.length);
  assert.equal(prepared.duplicates, 0);

  const transactions = await db.getAll('transactions');
  assert.equal(transactions.length, model.movements.length);
  const byOrder = [...transactions].sort((a, b) => a.order - b.order);
  byOrder.forEach((tx, index) => {
    const expected = expectedMovement(model.movements[index]);
    assert.equal(tx.date, expected.date);
    assert.equal(tx.month, expected.date.slice(0, 7));
    assert.equal(tx.amount, expected.amount);
    assert.equal(tx.kind, expected.kind);
    assert.equal(tx.merchant, expected.merchant);
    assert.equal(tx.counterpartyName, expected.counterpartyName);
    assert.equal(tx.counterpartyIbanLast4, expected.counterpartyIbanLast4);
    assert.equal(tx.cardLast4, expected.cardLast4);
    assert.equal(tx.categorySource, tx.categoryId ? 'auto' : null, 'bez tvojich pravidiel zaraďuje appka sama');
    assert.equal(tx.currency, 'EUR');
  });

  const [record] = await db.getAll('imports');
  assert.equal(record.statementNumber, 10);
  assert.equal(record.periodFrom, '2026-10-01');
  assert.equal(record.periodTo, '2026-10-31');
  assert.equal(record.checkStatus, 'ok');
  assert.equal(record.added, model.movements.length);
  assert.equal(record.accountLast4, ACCOUNT.iban.slice(-4));

  const [account] = await db.getAll('accounts');
  assert.equal(account.last4, ACCOUNT.iban.slice(-4));
  assert.equal(account.type, 'Osobný účet');
  await db.close();
});

test('opakovaný import rovnakého výpisu preskočí všetky platby ako duplicitné', async () => {
  const db = freshDb();
  await importPdf(db, PDF_FILES.october);
  const again = await importPdf(db, PDF_FILES.october);
  assert.equal(again.newRecords.length, 0);
  assert.equal(again.duplicates, STATEMENTS.october.movements.length);
  assert.equal(await db.count('transactions'), STATEMENTS.october.movements.length);
  assert.equal(await db.count('imports'), 1, 'import bez nových platieb sa nezapisuje');
  await db.close();
});

test('zamknutý a nezamknutý výpis za rovnaký mesiac sú tie isté platby', async () => {
  const db = freshDb();
  await importPdf(db, PDF_FILES.october);
  const november = await importPdf(db, PDF_FILES.november);
  assert.equal(november.newRecords.length, STATEMENTS.november.movements.length, 'november nemá s októbrom nič spoločné');
  const locked = await importPdf(db, PDF_FILES.novemberLocked, TEST_PDF_PASSWORD);
  assert.equal(locked.newRecords.length, 0);
  assert.equal(locked.duplicates, STATEMENTS.november.movements.length);
  assert.equal(await db.count('transactions'), STATEMENTS.october.movements.length + STATEMENTS.november.movements.length);
  await db.close();
});

test('dve úplne rovnaké platby v jednom výpise sa uložia obe', async () => {
  const db = freshDb();
  await importPdf(db, PDF_FILES.october);
  const parking = (await db.getAll('transactions')).filter((tx) => tx.merchant === 'ParkDots EUR 2');
  assert.equal(parking.length, 2);
  assert.notEqual(parking[0].id, parking[1].id);
  await db.close();
});

test('platba z 31. októbra spracovaná v novembri patrí do októbra', async () => {
  const db = freshDb();
  await importPdf(db, PDF_FILES.november);
  const tesco = (await db.getAll('transactions')).find((tx) => tx.amount === -5318);
  assert.equal(tesco.processedDate, '2026-11-02');
  assert.equal(tesco.date, '2026-10-31');
  assert.equal(tesco.month, '2026-10');
  await db.close();
});

test('v databáze nie sú celé čísla účtov a kariet ani osobné údaje z výpisu', async () => {
  const db = freshDb();
  await importPdf(db, PDF_FILES.october);
  await importPdf(db, PDF_FILES.november);
  const dump = JSON.stringify(await Promise.all(['transactions', 'imports', 'accounts', 'meta'].map((store) => db.getAll(store))));
  const ibans = [ACCOUNT.iban, ...[...STATEMENTS.october.movements, ...STATEMENTS.november.movements]
    .map((m) => m.transfer?.counterparty.iban).filter(Boolean)];
  for (const secret of [...ibans, ACCOUNT.card, ACCOUNT.number, ACCOUNT.holder, ACCOUNT.cardHolder, ACCOUNT.email, ACCOUNT.clientNumber, ...ACCOUNT.address]) {
    assert.ok(!dump.includes(secret), `v databáze je „${secret}“`);
  }
  for (const reference of ['/VS2026100', '0026101400077777', 'VZORSKBX']) {
    assert.ok(!dump.includes(reference), `v databáze je referencia „${reference}“`);
  }
  await db.close();
});

test('odstránenie importu zmaže len jeho platby', async () => {
  const db = freshDb();
  const october = await importPdf(db, PDF_FILES.october);
  await importPdf(db, PDF_FILES.november);
  const removed = await deleteImport(db, october.importRecord.id);
  assert.equal(removed, STATEMENTS.october.movements.length);
  assert.equal(await db.count('transactions'), STATEMENTS.november.movements.length);
  assert.equal(await db.count('imports'), 1);
  const again = await importPdf(db, PDF_FILES.october);
  assert.equal(again.newRecords.length, STATEMENTS.october.movements.length, 'po odstránení sa dá výpis importovať znova');
  await db.close();
});
