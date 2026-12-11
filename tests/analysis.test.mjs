// Testy Prehľadu a vyhľadávania: súčty za mesiac, porovnanie, obchodníci, postrehy a filtre platieb.
// Používajú vymyslené výpisy (október a november 2026) a malé ručne pripravené príklady.
import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Database } from '../docs/js/db.js';
import { parseTatraStatement } from '../docs/js/import/tatra-pdf.js';
import { prepareImport, saveImport } from '../docs/js/import/importer.js';
import { ruleProposal } from '../docs/js/categorize.js';
import { rememberCategory, loadCategories } from '../docs/js/categories.js';
import {
  buildOverview, monthSummary, bigIncreases, likelySubscriptions, repeatedSmallPayments, cashWithdrawals,
  completeMonths, shiftMonth, lastDayOfMonth, merchantKey, merchantLabel, tidyName,
} from '../docs/js/analysis.js';
import { filterPayments, queryWords, containsWord, NO_CATEGORY } from '../docs/js/payment-filter.js';
import { STATEMENTS, renderStatement } from './support/fictional-statements.mjs';

let counter = 0;
const freshDb = () => new Database({ name: `analysis-test-${process.pid}-${(counter += 1)}` });

async function importStatement(db, statement) {
  await saveImport(db, await prepareImport(db, parseTatraStatement(renderStatement(statement))));
}

/** Október + november; sporenie na vlastný účet je zaradené pravidlom do „Prevody medzi vlastnými účtami“. */
async function loadFictionalData({ savingsRule = true } = {}) {
  const db = freshDb();
  await importStatement(db, STATEMENTS.october);
  if (savingsRule) {
    const savings = (await db.getAll('transactions')).find((tx) => tx.counterpartyName === 'Sporiaci účet Vzor');
    await rememberCategory(db, savings.id, ruleProposal(savings), 'vlastne-ucty');
  }
  await importStatement(db, STATEMENTS.november);
  const data = {
    transactions: await db.getAll('transactions'),
    categories: await loadCategories(db),
    imports: await db.getAll('imports'),
  };
  await db.close();
  return data;
}

const CATEGORIES = new Map([
  ['potraviny', { id: 'potraviny', name: 'Potraviny', emoji: '🛒', kind: 'expense' }],
  ['hotovost', { id: 'hotovost', name: 'Výber hotovosti', emoji: '💶', kind: 'expense' }],
  ['prijem', { id: 'prijem', name: 'Príjem', emoji: '💰', kind: 'income' }],
  ['vlastne-ucty', { id: 'vlastne-ucty', name: 'Prevody medzi vlastnými účtami', emoji: '🔁', kind: 'transfer' }],
]);

const card = (merchant, date, amount, extra = {}) => ({ kind: 'card', merchant, date, month: date.slice(0, 7), amount, categoryId: null, ...extra });

test('prehľad za november: príjmy, výdavky, rozdiel; sporenie na vlastný účet sa neráta', async () => {
  const data = await loadFictionalData();
  const overview = buildOverview(data);

  // Platba z 30.09. prišla až v októbrovom výpise, preto september nie je v appke celý.
  assert.deepEqual(overview.months, [
    { month: '2026-11', complete: true },
    { month: '2026-10', complete: true },
    { month: '2026-09', complete: false },
  ]);
  assert.equal(overview.month, '2026-11', 'bez výberu sa ukáže posledný celý mesiac');
  assert.equal(overview.current.count, 12, 'nákup v Tescu z 31.10. patrí do októbra, hoci je v novembrovom výpise');
  assert.equal(overview.current.income, 187028 + 2500);
  assert.equal(overview.current.expenses, 59799);
  assert.equal(overview.current.balance, 187028 + 2500 - 59799);
  assert.deepEqual(overview.current.notCounted, { count: 1, amount: -10000 });

  assert.equal(overview.comparable, true);
  assert.equal(overview.previous.income, 187028 + 1750);
  assert.equal(overview.previous.expenses, 113937, 'október: vrátené peniaze v dm znížili výdavky');

  assert.deepEqual(overview.categories.map((entry) => [entry.categoryId, entry.amount, entry.previousAmount]), [
    [null, 42000, 56754],
    ['potraviny', 5615, 19226],
    ['hotovost', 5000, 10000],
    ['jedlo-mimo-domu', 4590, 0],
    ['zabava', 1894, 4197],
    ['poplatky', 700, 700],
  ]);
  assert.deepEqual(overview.increases.map((entry) => [entry.categoryId, entry.previousAmount, entry.increase]), [
    ['jedlo-mimo-domu', 0, 4590],
  ]);
  assert.deepEqual(overview.merchants.map((m) => [m.label, m.count, m.amount]), [
    ['Správa bytov Príklad s.r.o.', 1, 42000],
    ['Kaufland', 1, 4115],
    ['Uber Eats', 1, 2730],
    ['Bolt Food', 1, 1860],
    ['Coop Jednota', 1, 1500],
  ]);
  assert.deepEqual(overview.subscriptions.map(({ label, monthly, yearly, months }) => ({ label, monthly, yearly, months })), [
    { label: 'Spotify', monthly: 999, yearly: 11988, months: 2 },
  ]);
  assert.deepEqual(overview.smallPayments, []);
  assert.deepEqual(overview.cash, { count: 1, amount: 5000 });
});

test('bez pravidla pre sporenie je prevod na sporiaci účet nezaradený výdavok', async () => {
  const overview = buildOverview({ ...(await loadFictionalData({ savingsRule: false })), month: '2026-11' });
  assert.equal(overview.current.expenses, 59799 + 10000);
  assert.deepEqual(overview.current.notCounted, { count: 0, amount: 0 });
});

test('október sa s neúplným septembrom neporovnáva; september je označený ako neúplný', async () => {
  const data = await loadFictionalData();
  const october = buildOverview({ ...data, month: '2026-10' });
  assert.equal(october.complete, true);
  assert.equal(october.comparable, false);
  assert.equal(october.previousInApp, true);
  assert.equal(october.previousComplete, false);
  assert.equal(october.previous, null);
  assert.deepEqual(october.increases, []);
  assert.ok(!october.categories.some((entry) => entry.categoryId === 'drogeria'), 'nákup v dm vrátený celý → 0 €, v grafe nie je');
  assert.ok(october.categories.every((entry) => entry.previousAmount === null));
  assert.deepEqual(october.subscriptions, [], 'Spotify je do októbra len raz');
  assert.deepEqual(october.smallPayments, [], 'dve platby za parkovanie ešte nie sú „opakované“');
  assert.deepEqual(october.cash, { count: 1, amount: 10000 });

  const september = buildOverview({ ...data, month: '2026-09' });
  assert.equal(september.complete, false);
  assert.equal(september.current.expenses, 2345);
});

test('čo sa ráta ako výdavok a príjem', () => {
  const tx = (props) => ({ kind: 'card', month: '2026-11', date: '2026-11-10', amount: -1000, categoryId: null, ...props });
  const summary = monthSummary([
    tx({ amount: -5000, categoryId: 'potraviny' }),
    tx({ amount: 1500, categoryId: 'potraviny' }), // vrátenie na kartu zníži výdavky kategórie
    tx({ kind: 'transfer_in', amount: 200000, categoryId: 'prijem' }),
    tx({ kind: 'transfer_out', amount: -30000, categoryId: 'vlastne-ucty' }), // neráta sa
    tx({ kind: 'transfer_in', amount: 2500 }), // nezaradený prijatý prevod = príjem
    tx({ amount: 700 }), // nezaradené vrátenie na kartu zníži nezaradené výdavky
    tx({ amount: -2000 }),
    tx({ amount: -999, month: '2026-10', date: '2026-10-10' }), // iný mesiac
  ], CATEGORIES, '2026-11');

  assert.equal(summary.count, 7);
  assert.equal(summary.uncategorized, 3);
  assert.equal(summary.income, 202500);
  assert.equal(summary.expenses, 3500 + 1300);
  assert.equal(summary.balance, 202500 - 4800);
  assert.equal(summary.byCategory.get('potraviny').amount, 3500);
  assert.equal(summary.byCategory.get(null).amount, 1300);
  assert.deepEqual(summary.notCounted, { count: 1, amount: -30000 });
});

test('výrazný nárast: aspoň o 20 € a zároveň o 25 %', () => {
  const summaryOf = (amounts) => ({
    byCategory: new Map(Object.entries(amounts).map(([id, amount]) => [id, { categoryId: id, category: { id, name: id }, amount, count: 1 }])),
  });
  const current = summaryOf({ a: 3999, b: 12000, c: 12500, d: 2000, e: 30000 });
  current.byCategory.set(null, { categoryId: null, category: null, amount: 50000, count: 1 }); // nezaradené nie sú kategória
  const previous = summaryOf({ a: 2000, b: 10000, c: 10000, e: 1000 });

  // a: +19,99 € – málo; b: +20 €, ale len o 20 %; c: +25 € a 25 % ✓; d: nová kategória 20 € ✓; e: +290 € ✓
  assert.deepEqual(bigIncreases(current, previous).map((entry) => [entry.categoryId, entry.increase]), [['e', 29000], ['c', 2500], ['d', 2000]]);
  assert.deepEqual(bigIncreases(current, null), [], 'bez predchádzajúceho mesiaca sa neporovnáva');
});

test('pravdepodobné predplatné: rovnaký obchodník a podobná suma každý mesiac', () => {
  const usd = { origAmount: -2200, origCurrency: 'USD' };
  const payments = [
    card('NETFLIX.COM', '2026-08-28', -1199), card('NETFLIX.COM', '2026-09-28', -1199), card('NETFLIX.COM', '2026-10-28', -1199),
    card('CLOUDBOX* PLAN', '2026-09-03', -2050, usd), card('CLOUDBOX* PLAN', '2026-10-03', -1890, usd), // rovnaké doláre, iný kurz
    card('Tesco Nikde', '2026-09-12', -5678), card('Tesco Nikde', '2026-10-11', -5318), // suma sa líši o viac ako 5 %
    card('Fitko Vzor', '2026-09-01', -3000), card('Fitko Vzor', '2026-10-01', -3000), card('Fitko Vzor', '2026-10-15', -3000), // 2× v mesiaci
    card('Hudba Vzor', '2026-08-05', -599), card('Hudba Vzor', '2026-10-05', -599), // v septembri chýba
    card('Noviny Vzor', '2026-08-20', -490), card('Noviny Vzor', '2026-09-20', -490), // naposledy v predchádzajúcom mesiaci
    card('NETFLIX.COM', '2026-11-28', -1199), // po zvolenom mesiaci – nepočíta sa
  ];
  const found = likelySubscriptions(payments, new Map(), '2026-10').map(({ label, monthly, yearly, months }) => ({ label, monthly, yearly, months }));
  assert.deepEqual(found, [
    { label: 'Cloudbox', monthly: 1890, yearly: 22680, months: 2 },
    { label: 'Netflix', monthly: 1199, yearly: 14388, months: 3 },
    { label: 'Noviny', monthly: 490, yearly: 5880, months: 2 },
  ]);
});

test('opakované drobné platby: aspoň 3 do 15 € u rovnakého obchodníka v mesiaci', () => {
  const payments = [
    card('PARKDOTS', '2026-11-03', -240), card('ParkDots EUR 7', '2026-11-12', -180), card('ParkDots EUR 2', '2026-11-20', -240),
    card('WWW.02.SK/DOBIJANIE', '2026-11-02', -1000), card('WWW.02.SK/DOBIJANIE', '2026-11-16', -1000), // len 2×
    card('Kaviaren Vzor', '2026-11-04', -350), card('Kaviaren Vzor', '2026-11-05', -2000), card('Kaviaren Vzor', '2026-11-06', -420), // jedna nad 15 €
    card('ParkDots EUR 2', '2026-10-30', -240), // iný mesiac
  ];
  const found = repeatedSmallPayments(payments, new Map(), '2026-11').map(({ label, count, amount }) => ({ label, count, amount }));
  assert.deepEqual(found, [{ label: 'ParkDots', count: 3, amount: 660 }]);
});

test('výbery hotovosti: len výbery z bankomatu, ktoré sa rátajú ako výdavok', () => {
  const cash = cashWithdrawals([
    { kind: 'atm', month: '2026-11', amount: -5000, categoryId: 'hotovost' },
    { kind: 'atm', month: '2026-11', amount: -2000, categoryId: 'vlastne-ucty' },
    { kind: 'atm', month: '2026-10', amount: -3000, categoryId: 'hotovost' },
    { kind: 'card', month: '2026-11', amount: -100, categoryId: 'hotovost' },
  ], CATEGORIES, '2026-11');
  assert.deepEqual(cash, { count: 1, amount: 5000 });
});

test('obchodník: rovnaký kľúč pre rôzne zápisy, pekný názov', () => {
  assert.equal(merchantKey(card('Lidl dakuje 123', '2026-11-01', -1)), merchantKey(card('LIDL 456', '2026-11-02', -1)));
  assert.notEqual(merchantKey(card('BOLT.EU/R/2610091234', '2026-11-01', -1)), merchantKey(card('Bolt Food', '2026-11-01', -1)));
  assert.equal(merchantKey({ kind: 'atm', merchant: 'BANKOMAT CENTRUM' }), null);
  assert.equal(merchantKey({ kind: 'fee', typeText: 'Poplatok za účet' }), null);
  assert.equal(merchantKey({ kind: 'transfer_in', counterpartyName: 'Firma' }), null, 'príjem nie je obchodník');
  assert.equal(merchantKey({ kind: 'standing_order', counterpartyKey: 'iban_abc', counterpartyName: 'Správa' }), 'c:iban_abc');

  assert.equal(merchantLabel(card('SLOVNAFT 1234', '2026-11-01', -1)), 'Slovnaft');
  assert.equal(merchantLabel(card('Lidl dakuje 123', '2026-11-01', -1)), 'Lidl');
  assert.equal(merchantLabel({ kind: 'transfer_out', counterpartyIbanLast4: '1234' }), 'Účet •••• 1234');
  assert.equal(tidyName('OMV ŽILINA'), 'OMV Žilina');
  assert.equal(tidyName('COOP Jednota'), 'Coop Jednota');
});

test('mesiace: posun, posledný deň a mesiace pokryté výpismi', () => {
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(lastDayOfMonth('2026-02'), '2026-02-28');
  assert.equal(lastDayOfMonth('2028-02'), '2028-02-29');

  const months = (ranges) => [...completeMonths(ranges.map(([periodFrom, periodTo]) => ({ periodFrom, periodTo })))].sort();
  assert.deepEqual(months([['2026-10-01', '2026-10-31'], ['2026-11-01', '2026-11-30']]), ['2026-10', '2026-11']);
  assert.deepEqual(months([['2026-10-05', '2026-10-31']]), [], 'výpis od 5. dňa – mesiac nie je celý');
  assert.deepEqual(months([['2026-10-01', '2026-10-15'], ['2026-10-16', '2026-10-31']]), ['2026-10'], 'dva polmesačné výpisy');
  assert.deepEqual(months([['2026-09-15', '2026-11-14']]), ['2026-10']);
  assert.deepEqual(months([['2026-12-01', '2027-01-31']]), ['2026-12', '2027-01']);
});

test('vyhľadávanie a filtre platieb', async () => {
  const { transactions, categories } = await loadFictionalData({ savingsRule: false });
  const byId = new Map(categories.map((category) => [category.id, category]));
  const find = (filters) => filterPayments(transactions, byId, filters);
  const names = (filters) => find(filters).map((tx) => tx.merchant || tx.counterpartyName).sort();

  assert.deepEqual(queryWords('  Ján   VYMYSLENÝ '), ['jan', 'vymysleny']);
  assert.deepEqual(queryWords('−9,99 €'), ['9,99']);
  assert.equal(containsWord('spotify | 9,99', '9,99'), true);
  assert.equal(containsWord('blizzard | 19,99', '9,99'), false);

  assert.deepEqual(names({ query: 'tesco' }), ['Tesco Nikde', 'Tesco Nikde']);
  assert.equal(find({ query: 'JAN vymysleny' }).length, 3, 'bez diakritiky a veľkých písmen');
  assert.deepEqual(names({ query: '9,99' }), ['Spotify P1A2B3C4D5', 'Spotify P1A2B3C4D5'], '9,99 nenájde 19,99');
  assert.deepEqual(names({ query: '−9,99 €' }), ['Spotify P1A2B3C4D5', 'Spotify P1A2B3C4D5']);
  assert.deepEqual(names({ query: '19.99' }), ['Blizzard Entertainment Ir']);
  assert.deepEqual(names({ query: '24,60 usd' }), ['ANTHROPIC* CLAUDE SUB'], 'pôvodná suma v cudzej mene');
  assert.deepEqual(names({ query: 'koncert' }), ['Ján Vymyslený', 'Ján Vymyslený'], 'správa pre príjemcu');
  assert.equal(find({ query: 'potraviny' }).length, 8, 'názov kategórie');

  assert.equal(find({ month: '2026-11' }).length, 12);
  assert.deepEqual(names({ month: '2026-10', categoryId: 'potraviny' }), ['1234 TERNO', 'BILLA DANKT 1234', 'Brio', 'Tesco Nikde', 'Tesco Nikde']);
  assert.equal(find({ categoryId: NO_CATEGORY }).length, 7);
  assert.equal(find({ query: 'nezaradena' }).length, 7);
  assert.equal(find({ kind: 'atm' }).length, 2);
  const spotify = transactions.find((tx) => tx.merchant === 'Spotify P1A2B3C4D5');
  assert.equal(find({ merchant: merchantKey(spotify) }).length, 2);
  assert.equal(find({}).length, transactions.length);
  assert.equal(find({ query: 'nic take neexistuje' }).length, 0);
});
