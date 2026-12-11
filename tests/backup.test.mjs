// Testy zálohy: vytvorenie súboru, jeho kontrola, obnova (všetko alebo nič), vymazanie všetkých dát
// a pripomienka zálohy. Používajú vymyslené výpisy (október a november 2026).
import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Database, MIGRATIONS, DB_VERSION } from '../docs/js/db.js';
import { DEFAULT_CATEGORIES } from '../docs/js/defaults.js';
import { parseTatraStatement } from '../docs/js/import/tatra-pdf.js';
import { prepareImport, saveImport } from '../docs/js/import/importer.js';
import { ruleProposal } from '../docs/js/categorize.js';
import { rememberCategory, addCategory, updateCategory, setManualCategory, ensureCategorized } from '../docs/js/categories.js';
import {
  createBackup, serializeBackup, parseBackup, restoreBackup, wipeAllData, markBackedUp, backupReminder,
  backupFileName, BackupError, BACKUP_APP, BACKUP_FORMAT, DEVICE_META_KEYS,
} from '../docs/js/backup.js';
import { STATEMENTS, ACCOUNT, renderStatement } from './support/fictional-statements.mjs';

let counter = 0;
const freshName = () => `backup-test-${process.pid}-${(counter += 1)}`;
const freshDb = (options = {}) => new Database({ name: freshName(), ...options });
const BACKUP_TIME = new Date('2026-12-11T10:00:00.000Z');

async function importStatement(db, statement) {
  await saveImport(db, await prepareImport(db, parseTatraStatement(renderStatement(statement))));
}

/** Október + november, pravidlo pre sporenie, vlastná kategória, premenovaná kategória a ručné zaradenie. */
async function fictionalDb() {
  const db = freshDb();
  await importStatement(db, STATEMENTS.october);
  const savings = (await db.getAll('transactions')).find((tx) => tx.counterpartyName === 'Sporiaci účet Vzor');
  await rememberCategory(db, savings.id, ruleProposal(savings), 'vlastne-ucty');
  await importStatement(db, STATEMENTS.november);
  const custom = await addCategory(db, { name: 'Dovolenka', emoji: '🏖️', kind: 'expense' });
  await updateCategory(db, 'taxi', { name: 'Taxík', emoji: '🚕', kind: 'expense' });
  const steam = (await db.getAll('transactions')).find((tx) => /STEAM/.test(tx.merchant || ''));
  await setManualCategory(db, steam.id, custom.id);
  await ensureCategorized(db);
  await db.setMeta('lastBackupAt', '2026-10-01T08:00:00.000Z');
  return { db, custom, steam };
}

const byKey = (records) => [...records].sort((a, b) => String(a.id ?? a.key).localeCompare(String(b.id ?? b.key)));

async function snapshot(db, stores = ['categories', 'transactions', 'imports', 'rules', 'accounts']) {
  const result = {};
  for (const store of stores) result[store] = byKey(await db.getAll(store));
  return result;
}

const rejectsWith = (text, code) => assert.throws(
  () => parseBackup(text),
  (err) => err instanceof BackupError && err.code === code && /\S/.test(err.message),
  `čakaná chyba ${code}`,
);

test('záloha obsahuje všetky dáta a obnova ich vráti presne späť', async () => {
  const { db, custom, steam } = await fictionalDb();
  const backup = await createBackup(db, { now: BACKUP_TIME, appVersion: '1.0.0 (test)' });
  assert.equal(backup.app, BACKUP_APP);
  assert.equal(backup.format, BACKUP_FORMAT);
  assert.equal(backup.dbVersion, DB_VERSION);
  assert.equal(backup.createdAt, BACKUP_TIME.toISOString());
  assert.deepEqual(
    backup.data.meta.map((entry) => entry.key),
    ['categorizerVersion', 'hashSalt'],
    'údaje o zariadení (vznik databázy, posledná záloha) do zálohy nepatria; kľúč odtlačkov áno',
  );

  const parsed = parseBackup(serializeBackup(backup));
  const original = await snapshot(db);
  assert.deepEqual(parsed.summary, {
    transactions: original.transactions.length,
    imports: 2,
    rules: 1,
    categories: DEFAULT_CATEGORIES.length + 1,
    firstDate: '2026-09-30',
    lastDate: '2026-11-30',
  });

  // Iné zariadenie (alebo appka po preinštalovaní) s vlastnými dátami, ktoré sa majú nahradiť.
  const target = freshDb();
  await target.put('transactions', { id: 'iba-v-cieli', date: '2026-01-05', month: '2026-01', amount: -100 });
  await target.setMeta('persistLastResult', true);
  const targetCreatedAt = await target.getMeta('createdAt');

  await restoreBackup(target, parsed);
  assert.deepEqual(await snapshot(target), original, 'platby, výpisy, kategórie, pravidlá aj účty sú rovnaké');
  assert.equal(await target.get('transactions', 'iba-v-cieli'), undefined, 'pôvodné dáta sa nahradili, nespojili');
  assert.equal((await target.get('transactions', steam.id)).categoryId, custom.id, 'ručné zaradenie zostalo');
  assert.equal((await target.get('categories', 'taxi')).name, 'Taxík');
  assert.equal(await target.getMeta('categorizerVersion'), await db.getMeta('categorizerVersion'));
  assert.equal(await target.getMeta('hashSalt'), await db.getMeta('hashSalt'), 'odtlačky účtov ostanú platné');
  assert.equal(await target.getMeta('lastBackupAt'), BACKUP_TIME.toISOString(), 'dáta sú teraz rovnaké ako v zálohe');
  assert.equal(await target.getMeta('createdAt'), targetCreatedAt, 'údaje o zariadení zostali');
  assert.equal(await target.getMeta('persistLastResult'), true);
  await db.close();
  await target.close();
});

test('po obnove v inom zariadení platia pravidlá podľa účtu aj pre ďalšie výpisy a duplicity sa spoznajú', async () => {
  const db = freshDb();
  await importStatement(db, STATEMENTS.october);
  const savings = (await db.getAll('transactions')).find((tx) => tx.counterpartyName === 'Sporiaci účet Vzor');
  const proposal = ruleProposal(savings);
  assert.equal(proposal.type, 'counterparty', 'pravidlo pre prevod je podľa odtlačku účtu');
  await rememberCategory(db, savings.id, proposal, 'vlastne-ucty');
  const text = serializeBackup(await createBackup(db, { now: BACKUP_TIME }));
  await db.close();

  const phone = freshDb();
  await restoreBackup(phone, parseBackup(text));
  const again = await prepareImport(phone, parseTatraStatement(renderStatement(STATEMENTS.october)));
  assert.equal(again.newRecords.length, 0, 'ten istý výpis sa po obnove nepridá druhýkrát');

  await importStatement(phone, STATEMENTS.november);
  const novemberSavings = (await phone.getAll('transactions'))
    .filter((tx) => tx.counterpartyName === 'Sporiaci účet Vzor' && tx.month === '2026-11');
  assert.equal(novemberSavings.length, 1);
  assert.equal(novemberSavings[0].categoryId, 'vlastne-ucty', 'pravidlo podľa účtu platí aj po obnove');
  await phone.close();
});

test('záloha neobsahuje meno, adresu, e-mail, číslo klienta ani celé čísla účtov a kariet', async () => {
  const { db } = await fictionalDb();
  const text = serializeBackup(await createBackup(db, { now: BACKUP_TIME }));
  const ibans = [...new Set(JSON.stringify(STATEMENTS).match(/SK\d{22}/g))];
  assert.ok(ibans.length >= 5, 'vymyslené výpisy obsahujú IBAN-y na kontrolu');
  const forbidden = [
    ACCOUNT.holder, ACCOUNT.cardHolder, ...ACCOUNT.address, ACCOUNT.email, ACCOUNT.clientNumber,
    ACCOUNT.number, ACCOUNT.card, ACCOUNT.card.slice(0, 6), ...ibans,
  ];
  for (const value of forbidden) assert.ok(!text.includes(value), `záloha obsahuje „${value}“`);
  await db.close();
});

test('názov súboru zálohy má dátum podľa miestneho času a git ho nikdy nenahrá', () => {
  const name = backupFileName(new Date(2026, 11, 11, 23, 59));
  assert.equal(name, 'financie-zaloha-2026-12-11.json');
  assert.match(name, /zaloha.*\.json$/, '.gitignore vynecháva súbory *zaloha*.json');
});

test('nesprávny súbor sa odmietne so zrozumiteľnou chybou', async () => {
  const db = freshDb();
  await db.put('transactions', { id: 'p1', date: '2026-11-02', month: '2026-11', amount: -1250, categoryId: 'posta' });
  const good = await createBackup(db, { now: BACKUP_TIME });
  await db.close();
  const variant = (change) => {
    const copy = structuredClone(good);
    change(copy);
    return JSON.stringify(copy);
  };

  assert.equal(parseBackup(JSON.stringify(good)).summary.transactions, 1);
  rejectsWith('toto nie je json', 'unreadable');
  rejectsWith('', 'unreadable');
  rejectsWith(JSON.stringify({ app: 'ina-appka', format: 1 }), 'not-backup');
  rejectsWith('[1, 2, 3]', 'not-backup');
  rejectsWith(variant((b) => { b.format = BACKUP_FORMAT + 1; }), 'newer');
  rejectsWith(variant((b) => { b.dbVersion = DB_VERSION + 1; }), 'newer');
  rejectsWith(variant((b) => { delete b.dbVersion; }), 'damaged');
  rejectsWith(variant((b) => { b.createdAt = 'včera'; }), 'damaged');
  rejectsWith(variant((b) => { delete b.data.rules; }), 'damaged');
  rejectsWith(variant((b) => { b.data.transactions = {}; }), 'damaged');
  rejectsWith(variant((b) => { b.data.transactions[0].amount = 12.5; }), 'damaged');
  rejectsWith(variant((b) => { b.data.transactions[0].date = '02.11.2026'; }), 'damaged');
  rejectsWith(variant((b) => { delete b.data.transactions[0].id; }), 'damaged');
  rejectsWith(variant((b) => { b.data.categories[0].kind = 'ine'; }), 'damaged');
  rejectsWith(variant((b) => { b.data.meta.push({ value: 1 }); }), 'damaged');
});

test('odkaz na kategóriu, ktorá v zálohe nie je: platba bude nezaradená a pravidlo sa vynechá', async () => {
  const db = freshDb();
  await db.put('transactions', { id: 'p1', date: '2026-11-02', month: '2026-11', amount: -900, categoryId: 'zmazana', categorySource: 'manual' });
  await db.put('transactions', { id: 'p2', date: '2026-11-03', month: '2026-11', amount: -500, categoryId: 'posta', categorySource: 'auto' });
  await db.put('rules', { id: 'r1', type: 'merchant', pattern: 'nieco', categoryId: 'zmazana' });
  await db.put('rules', { id: 'r2', type: 'merchant', pattern: 'posta', categoryId: 'posta' });
  const parsed = parseBackup(serializeBackup(await createBackup(db, { now: BACKUP_TIME })));
  await db.close();

  const p1 = parsed.data.transactions.find((tx) => tx.id === 'p1');
  assert.equal(p1.categoryId, null);
  assert.equal(p1.categorySource, null);
  assert.equal(parsed.data.transactions.find((tx) => tx.id === 'p2').categoryId, 'posta');
  assert.deepEqual(parsed.data.rules.map((rule) => rule.id), ['r2']);
});

test('ak obnova zlyhá, v appke zostanú pôvodné dáta', async () => {
  const { db } = await fictionalDb();
  const before = await snapshot(db);
  const lastBackupAt = await db.getMeta('lastBackupAt');

  const broken = parseBackup(serializeBackup(await createBackup(db, { now: BACKUP_TIME })));
  broken.data.transactions = [{ date: '2026-11-02', month: '2026-11', amount: -100 }]; // chýba id – uloženie zlyhá
  await assert.rejects(restoreBackup(db, broken));

  assert.deepEqual(await snapshot(db), before, 'nič sa nevymazalo ani nezmenilo');
  assert.equal(await db.getMeta('lastBackupAt'), lastBackupAt);
  await db.close();
});

test('staršia záloha sa dá obnoviť aj v novšej verzii appky a novšia sa v staršej odmietne', async () => {
  const { db } = await fictionalDb();
  const text = serializeBackup(await createBackup(db, { now: BACKUP_TIME }));
  const original = await snapshot(db);
  await db.close();

  // Budúca verzia 2 s novou časťou pre rozpočty.
  const withVersion2 = [...MIGRATIONS, (raw) => raw.createObjectStore('budgets', { keyPath: 'id' })];
  const v2 = freshDb({ migrations: withVersion2 });
  await v2.put('budgets', { id: 'b1', categoryId: 'potraviny', limit: 30000 });
  await restoreBackup(v2, parseBackup(text, { currentDbVersion: DB_VERSION + 1 }));
  assert.deepEqual(await snapshot(v2), original);
  assert.deepEqual(await v2.getAll('budgets'), [], 'v staršej zálohe rozpočty neboli');

  const newer = await createBackup(v2, { now: BACKUP_TIME });
  assert.equal(newer.dbVersion, DB_VERSION + 1);
  assert.ok(Array.isArray(newer.data.budgets), 'záloha obsahuje aj nové časti databázy');
  rejectsWith(serializeBackup(newer), 'newer');
  await v2.close();
});

test('vymazanie všetkých dát vráti appku do stavu po prvom spustení', async () => {
  const { db } = await fictionalDb();
  const now = new Date('2026-12-11T12:00:00.000Z');
  await wipeAllData(db, { now });

  for (const store of ['transactions', 'imports', 'rules', 'accounts']) assert.equal(await db.count(store), 0, store);
  const categories = (await db.getAll('categories')).sort((a, b) => a.order - b.order);
  assert.deepEqual(categories.map((c) => [c.id, c.name, c.kind]), DEFAULT_CATEGORIES.map((c) => [c.id, c.name, c.kind]));
  assert.ok(categories.every((c) => c.builtIn === true));
  assert.deepEqual(await db.getAll('meta'), [{ key: 'createdAt', value: now.toISOString() }]);

  await db.put('transactions', { id: 'nova', date: '2026-12-01', month: '2026-12', amount: -100 });
  assert.equal(await db.count('transactions'), 1, 'appka funguje ďalej');
  await db.close();
});

test('po zálohe sa uloží jej čas; pripomienka pri žiadnej zálohe alebo staršej ako 30 dní', async () => {
  const db = freshDb();
  await markBackedUp(db, BACKUP_TIME);
  assert.equal(await db.getMeta('lastBackupAt'), BACKUP_TIME.toISOString());
  assert.ok(DEVICE_META_KEYS.includes('lastBackupAt'));
  await db.close();

  const now = new Date('2026-12-11T12:00:00.000Z');
  assert.equal(backupReminder({ hasData: false, lastBackupAt: null, now }), null, 'bez dát netreba zálohovať');
  assert.deepEqual(backupReminder({ hasData: true, lastBackupAt: null, now }), { kind: 'never' });
  assert.deepEqual(backupReminder({ hasData: true, lastBackupAt: 'nezmysel', now }), { kind: 'never' });
  assert.equal(backupReminder({ hasData: true, lastBackupAt: '2026-12-10T08:00:00.000Z', now }), null);
  assert.equal(backupReminder({ hasData: true, lastBackupAt: '2026-11-11T12:00:00.000Z', now }), null, 'presne 30 dní ešte nie je staršia');
  assert.deepEqual(backupReminder({ hasData: true, lastBackupAt: '2026-11-10T11:00:00.000Z', now }), { kind: 'old', days: 31 });
});
