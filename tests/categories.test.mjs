// Testy kategórií a pravidiel v databáze: import so zaradením, „Zapamätať“, ručné zmeny, úpravy kategórií.
import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Database } from '../docs/js/db.js';
import { parseTatraStatement } from '../docs/js/import/tatra-pdf.js';
import { prepareImport, saveImport } from '../docs/js/import/importer.js';
import { ruleProposal } from '../docs/js/categorize.js';
import {
  rememberCategory, setManualCategory, recategorizeAll, ensureCategorized, deleteRule, updateRuleCategory,
  addCategory, updateCategory, deleteCategory, categoryUsage, validateCategoryName, CategoryError, loadCategories,
} from '../docs/js/categories.js';
import { STATEMENTS, renderStatement } from './support/fictional-statements.mjs';

let counter = 0;
const freshDb = () => new Database({ name: `categories-test-${process.pid}-${(counter += 1)}` });

async function importStatement(db, statement) {
  const prepared = await prepareImport(db, parseTatraStatement(renderStatement(statement)));
  await saveImport(db, prepared);
  return prepared;
}

const all = (db) => db.getAll('transactions');
const find = async (db, predicate) => (await all(db)).filter(predicate);
const one = async (db, predicate) => {
  const found = await find(db, predicate);
  assert.equal(found.length, 1, 'očakávaná práve jedna platba');
  return found[0];
};

test('import zaradí platby podľa vstavaných pravidiel; nezaradené zostanú len neznáme', async () => {
  const db = freshDb();
  const prepared = await importStatement(db, STATEMENTS.october);
  const byTitle = Object.fromEntries(prepared.newRecords.map((tx) => [`${tx.merchant || tx.counterpartyName || tx.typeText} ${tx.amount}`, tx.categoryId]));
  assert.equal(byTitle['Lidl dakuje 123 -2345'], 'potraviny');
  assert.equal(byTitle['Firma Vzor s.r.o. 187028'], 'prijem');
  assert.equal(byTitle['WWW.02.SK/DOBIJANIE -1500'], 'telefon');
  assert.equal(byTitle['ParkDots EUR 2 -240'], 'parkovanie');
  assert.equal(byTitle['TB ATM NAMESTIE,BILLA -10000'], 'hotovost');
  assert.equal(byTitle['BOLT.EU/R/2610091234 -890'], 'taxi');
  assert.equal(byTitle['dm 123 NIKDE 1235'], 'drogeria', 'vrátenie na kartu ide do kategórie obchodu');
  assert.equal(byTitle['Poplatok za účet -700'], 'poplatky');
  assert.equal(byTitle['Ján Vymyslený 1750'], 'prijem');

  const uncategorized = prepared.newRecords.filter((tx) => !tx.categoryId).map((tx) => tx.merchant || tx.counterpartyName);
  assert.deepEqual(uncategorized.sort(), ['ANTHROPIC* CLAUDE SUB', 'Ján Vymyslený', 'Splátky Vzor a.s.', 'Sporiaci účet Vzor', 'Správa bytov Príklad s.r.o.']);
  for (const tx of prepared.newRecords) {
    assert.equal(tx.categorySource, tx.categoryId ? 'auto' : null);
  }
  await db.close();
});

test('Zapamätať podľa účtu: vlastný sporiaci účet sa zaradí aj v ďalšom výpise', async () => {
  const db = freshDb();
  await importStatement(db, STATEMENTS.october);
  const savings = await one(db, (tx) => tx.counterpartyName === 'Sporiaci účet Vzor');
  const proposal = ruleProposal(savings);
  assert.equal(proposal.type, 'counterparty');
  assert.match(proposal.key, /^iban_[0-9a-f]{32}$/);

  const { rule, covered } = await rememberCategory(db, savings.id, proposal, 'vlastne-ucty');
  assert.equal(covered, 1);
  assert.equal((await db.get('transactions', savings.id)).categorySource, 'rule');

  const november = await importStatement(db, STATEMENTS.november);
  const novemberSavings = november.newRecords.find((tx) => tx.counterpartyName === 'Sporiaci účet Vzor');
  assert.deepEqual(
    { categoryId: novemberSavings.categoryId, categorySource: novemberSavings.categorySource, ruleId: novemberSavings.ruleId },
    { categoryId: 'vlastne-ucty', categorySource: 'rule', ruleId: rule.id },
  );
  assert.equal((await find(db, (tx) => tx.ruleId === rule.id)).length, 2);

  const stored = JSON.stringify(await db.getAll('rules'));
  assert.ok(!stored.includes(STATEMENTS.october.movements.find((m) => m.transfer?.counterparty.name[0] === 'Sporiaci účet Vzor').transfer.counterparty.iban),
    'pravidlo neobsahuje celý IBAN');
  await db.close();
});

test('Zapamätať podľa obchodníka zmení aj ostatné platby, ale ručne zaradené nechá tak', async () => {
  const db = freshDb();
  await importStatement(db, STATEMENTS.october);
  await importStatement(db, STATEMENTS.november);
  const [first, second] = await find(db, (tx) => tx.merchant === 'Spotify P1A2B3C4D5');
  await setManualCategory(db, second.id, 'ostatne');

  const proposal = ruleProposal(first);
  assert.deepEqual(proposal, { type: 'merchant', pattern: 'spotify', label: 'Spotify' });
  const { covered } = await rememberCategory(db, first.id, proposal, 'darceky');
  assert.equal(covered, 1);
  assert.equal((await db.get('transactions', first.id)).categoryId, 'darceky');
  assert.deepEqual(
    (({ categoryId, categorySource }) => ({ categoryId, categorySource }))(await db.get('transactions', second.id)),
    { categoryId: 'ostatne', categorySource: 'manual' },
  );

  // Rovnaké pravidlo druhýkrát nevznikne – len sa mu zmení kategória.
  await rememberCategory(db, first.id, proposal, 'zabava');
  assert.equal((await db.getAll('rules')).length, 1);
  assert.equal((await db.get('transactions', first.id)).categoryId, 'zabava');
  await db.close();
});

test('ručne zmenená platba dostane pravidlo, aj keď bola zaradená ručne predtým', async () => {
  const db = freshDb();
  await importStatement(db, STATEMENTS.october);
  const anthropic = await one(db, (tx) => tx.merchant === 'ANTHROPIC* CLAUDE SUB');
  await setManualCategory(db, anthropic.id, 'ostatne');
  const { covered } = await rememberCategory(db, anthropic.id, ruleProposal(anthropic), 'zabava');
  assert.equal(covered, 1);
  assert.equal((await db.get('transactions', anthropic.id)).categorySource, 'rule');

  // Text pravidla, ktorý na platbu nesedí: platba aj tak dostane zvolenú kategóriu (ručne).
  const lidl = await one(db, (tx) => tx.merchant === 'Lidl dakuje 123');
  const result = await rememberCategory(db, lidl.id, { type: 'merchant', pattern: 'kaufland', label: 'kaufland' }, 'ostatne');
  assert.equal(result.covered, 0);
  assert.deepEqual(
    (({ categoryId, categorySource }) => ({ categoryId, categorySource }))(await db.get('transactions', lidl.id)),
    { categoryId: 'ostatne', categorySource: 'manual' },
  );
  await db.close();
});

test('zmena a odstránenie pravidla: platby sa roztriedia znova', async () => {
  const db = freshDb();
  await importStatement(db, STATEMENTS.october);
  const tesco = await one(db, (tx) => tx.merchant === 'Tesco Nikde');
  const { rule } = await rememberCategory(db, tesco.id, ruleProposal(tesco), 'ostatne');
  assert.equal((await db.get('transactions', tesco.id)).categoryId, 'ostatne');

  await updateRuleCategory(db, rule.id, 'jedlo-mimo-domu');
  assert.equal((await db.get('transactions', tesco.id)).categoryId, 'jedlo-mimo-domu');

  await deleteRule(db, rule.id);
  const after = await db.get('transactions', tesco.id);
  assert.deepEqual({ categoryId: after.categoryId, categorySource: after.categorySource, ruleId: after.ruleId },
    { categoryId: 'potraviny', categorySource: 'auto', ruleId: null });
  await db.close();
});

test('ručne zaradenú platbu appka pri novom roztriedení nezmení', async () => {
  const db = freshDb();
  await importStatement(db, STATEMENTS.october);
  const netflix = await one(db, (tx) => tx.merchant === 'NETFLIX.COM');
  await setManualCategory(db, netflix.id, 'darceky');
  await recategorizeAll(db);
  assert.equal((await db.get('transactions', netflix.id)).categoryId, 'darceky');
  await db.close();
});

test('platby z predchádzajúcej verzie appky sa po aktualizácii roztriedia (raz)', async () => {
  const db = freshDb();
  const prepared = await prepareImport(db, parseTatraStatement(renderStatement(STATEMENTS.october)));
  // Platby uložené ešte bez kategórií (ako vo verzii pred krokom 3).
  await db.putMany('transactions', prepared.newRecords.map((tx) => ({ ...tx, categoryId: null, categorySource: null, ruleId: null })));
  assert.equal((await find(db, (tx) => tx.categoryId)).length, 0);

  const changed = await ensureCategorized(db);
  assert.equal(changed, STATEMENTS.october.movements.length - 5);
  assert.equal((await find(db, (tx) => !tx.categoryId)).length, 5);
  assert.equal(await ensureCategorized(db), 0, 'druhýkrát už netreba');
  await db.close();
});

test('kategórie: pridať, premenovať, skontrolovať názov', async () => {
  const db = freshDb();
  const before = await loadCategories(db);
  const pets = await addCategory(db, { name: '  Domáce   zvieratá ', emoji: '🐶🐱', kind: 'expense' });
  assert.equal(pets.name, 'Domáce zvieratá');
  assert.equal(pets.emoji, '🐶');
  assert.equal(pets.builtIn, false);
  assert.equal(pets.order, before.length);
  assert.deepEqual((await loadCategories(db)).at(-1), pets);

  const family = await addCategory(db, { name: 'Rodina', emoji: '👨‍👩‍👧 ', kind: 'nezmysel' });
  assert.equal(family.emoji, '👨‍👩‍👧', 'zložený emoji zostane celý');
  assert.equal(family.kind, 'expense');
  assert.equal((await addCategory(db, { name: 'Bez ikony' })).emoji, '🏷️');

  await assert.rejects(addCategory(db, { name: 'POTRAVINY' }), CategoryError);
  await assert.rejects(addCategory(db, { name: 'Drogeria' }), CategoryError, 'aj bez diakritiky je to rovnaký názov');
  assert.equal(validateCategoryName('   ', before), 'Zadaj názov kategórie.');
  assert.match(validateCategoryName('x'.repeat(41), before), /najviac 40/);
  assert.equal(validateCategoryName('Potraviny', before, 'potraviny'), null, 'vlastný názov pri úprave nevadí');

  const renamed = await updateCategory(db, 'taxi', { name: 'Taxík', emoji: '🚖', kind: 'expense' });
  assert.equal(renamed.id, 'taxi');
  assert.equal(renamed.name, 'Taxík');
  await assert.rejects(updateCategory(db, 'taxi', { name: 'Pošta' }), CategoryError);
  await db.close();
});

test('odstránenie kategórie: platby nezmiznú, jej pravidlá áno', async () => {
  const db = freshDb();
  await importStatement(db, STATEMENTS.october);
  const loan = await one(db, (tx) => tx.counterpartyName === 'Splátky Vzor a.s.');
  await rememberCategory(db, loan.id, ruleProposal(loan), 'splatky');
  const bolt = await one(db, (tx) => tx.merchant === 'BOLT.EU/R/2610091234');
  assert.equal(bolt.categoryId, 'taxi');

  assert.deepEqual(await categoryUsage(db, 'splatky'), { payments: 1, rules: 1 });
  assert.deepEqual(await deleteCategory(db, 'splatky'), { payments: 1, rules: 1 });
  assert.equal(await db.get('categories', 'splatky'), undefined);
  assert.equal((await db.getAll('rules')).length, 0);
  assert.equal((await db.get('transactions', loan.id)).categoryId, null);

  await deleteCategory(db, 'taxi');
  assert.equal((await db.get('transactions', bolt.id)).categoryId, null, 'vstavané pravidlo do odstránenej kategórie neplatí');
  assert.equal(await db.count('transactions'), STATEMENTS.october.movements.length);
  await db.close();
});
