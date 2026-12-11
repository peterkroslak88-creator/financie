// Testy rozboru výpisu Tatra banky (na úrovni textu – bez PDF).
// Text pochádza z vymysleného výpisu v tests/support/fictional-statements.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTatraStatement } from '../docs/js/import/tatra-pdf.js';
import { parseAmount, isoDate, fold } from '../docs/js/import/text.js';
import { anonymizePages } from '../docs/js/import/anonymize.js';
import { ImportError } from '../docs/js/import/errors.js';
import { STATEMENTS, ACCOUNT, renderStatement, expectedMovement, totals } from './support/fictional-statements.mjs';

const october = () => parseTatraStatement(renderStatement(STATEMENTS.october));
const november = () => parseTatraStatement(renderStatement(STATEMENTS.november));

function pick(movement) {
  return {
    ...Object.fromEntries(Object.keys(expectedMovement(STATEMENTS.october.movements[0])).map((key) => [key, movement[key]])),
    counterpartyIbanLast4: movement.counterpartyIban ? movement.counterpartyIban.slice(-4) : null,
  };
}

test('prečíta hlavičku: číslo a dátum výpisu, menu, účet a obdobie', () => {
  const st = october();
  assert.equal(st.statementNumber, 10);
  assert.equal(st.statementDate, '2026-10-31');
  assert.equal(st.currency, 'EUR');
  assert.equal(st.account.type, 'Osobný účet');
  assert.equal(st.account.iban, ACCOUNT.iban);
  assert.equal(st.periodFrom, '2026-10-01');
  assert.equal(st.periodTo, '2026-10-31');
  assert.equal(st.openingBalance, STATEMENTS.october.openingBalance);
  assert.equal(st.closingBalance, totals(STATEMENTS.october).closing);
});

test('prečíta všetky pohyby presne (karty, cudzia mena, bankomat, prevody, trvalé príkazy, poplatok)', () => {
  for (const [model, st] of [[STATEMENTS.october, october()], [STATEMENTS.november, november()]]) {
    assert.equal(st.movements.length, model.movements.length);
    st.movements.forEach((movement, index) => {
      assert.deepEqual(pick(movement), expectedMovement(model.movements[index]), `pohyb č. ${index + 1} (${movement.typeText})`);
    });
  }
});

test('ukážkové pohyby majú správne údaje', () => {
  const st = october();
  const foreign = st.movements.find((m) => m.origCurrency === 'USD');
  assert.equal(foreign.amount, -2304);
  assert.equal(foreign.origAmount, -2460);
  assert.equal(foreign.rate, 1.0679);
  assert.equal(foreign.place, 'SAN FRANCISCO');
  assert.equal(foreign.merchant, 'ANTHROPIC* CLAUDE SUB');

  const atm = st.movements.find((m) => m.kind === 'atm');
  assert.equal(atm.merchant, 'TB ATM NAMESTIE,BILLA', 'bankomat s názvom obchodu v adrese je stále výber hotovosti');

  const o2 = st.movements.find((m) => m.merchant === 'WWW.02.SK/DOBIJANIE');
  assert.equal(o2.place, 'WWW.02.SK/DOB', 'miesto s presne 13 znakmi');

  const rent = st.movements.find((m) => m.kind === 'standing_order' && m.amount === -42000);
  assert.equal(rent.typeText, 'TPP', 'typ pohybu je bez čísla účtu');
  assert.equal(rent.counterpartyName, 'Správa bytov Príklad s.r.o.', 'meno príjemcu na dvoch riadkoch');
  assert.equal(rent.message, 'Najomne a energie 10/2026');

  const salary = st.movements.find((m) => m.kind === 'transfer_in' && m.amount === 187028);
  assert.equal(salary.counterpartyName, 'Firma Vzor s.r.o.');

  const lidl = st.movements[0];
  assert.equal(lidl.processedDate, '2026-10-01');
  assert.equal(lidl.date, '2026-09-30', 'dátum platby je dátum transakcie, nie spracovania');

  const alza = st.movements.find((m) => m.merchant === 'Alza.cz a.s.');
  assert.equal(alza.settledDate, '2026-10-17');

  const refund = st.movements.find((m) => m.kind === 'card' && m.amount > 0);
  assert.equal(refund.merchant, 'dm 123 NIKDE');

  const fee = st.movements.find((m) => m.kind === 'fee');
  assert.equal(fee.message, 'Účet pre modrú planétu');

  const longDetail = november().movements.find((m) => m.amount === 2500);
  assert.equal(longDetail.message, 'Vratenie za obed a kino este raz dakujem', 'správa pre príjemcu na dvoch riadkoch');
});

test('pohyb, ktorý pokračuje na ďalšej strane, sa prečíta celý', () => {
  const split = october().movements.filter((m) => m.pages.length > 1);
  assert.ok(split.length >= 1, 'testovací výpis má mať aspoň jeden pohyb rozdelený na dve strany');
  for (const movement of split) {
    const expected = expectedMovement(STATEMENTS.october.movements[movement.index]);
    assert.deepEqual(pick(movement), expected);
  }
});

test('súčty sedia so súhrnom SPOLU aj so zostatkom', () => {
  for (const [model, st] of [[STATEMENTS.october, october()], [STATEMENTS.november, november()]]) {
    const { db, cr } = totals(model);
    assert.equal(st.check.status, 'ok');
    assert.deepEqual(st.summary, { db, cr });
    assert.deepEqual(st.check.parsed, { db, cr });
  }
});

test('ak súčty nesedia, appka povie, ktorá časť nesedí', () => {
  const pages = renderStatement(STATEMENTS.october);
  // Odstránime z výpisu jeden pohyb (nákup v Alze), akoby sa nenačítal.
  const broken = pages.map((lines) => {
    const out = [];
    let skipping = false;
    for (const line of lines) {
      if (/^\d{2}\.\d{2}\.\d{4}/.test(line)) skipping = line.startsWith('16.10.2026');
      if (/^-{20,}/.test(line)) skipping = false;
      if (!skipping) out.push(line);
    }
    return out;
  });
  const st = parseTatraStatement(broken);
  assert.equal(st.check.status, 'mismatch');
  const db = st.check.problems.find((p) => p.part === 'db');
  const { db: expected } = totals(STATEMENTS.october);
  assert.deepEqual(db.expected, expected);
  assert.deepEqual(db.actual, { count: expected.count - 1, sum: expected.sum - 12990 });
  assert.ok(!st.check.problems.some((p) => p.part === 'cr'), 'príjmy sedia');
  assert.ok(st.check.problems.some((p) => p.part === 'balance'), 'nesedí ani zostatok');
});

test('výpis bez súhrnu SPOLU sa dá načítať, ale kontrola sa nedá urobiť', () => {
  const pages = renderStatement(STATEMENTS.november).map((lines) => lines.filter((line) => !/SPOLU|^\s+CR:/.test(line)));
  const st = parseTatraStatement(pages);
  assert.equal(st.movements.length, STATEMENTS.november.movements.length);
  assert.equal(st.check.status, 'missing');
});

test('iný dokument ako výpis appka odmietne', () => {
  assert.throws(() => parseTatraStatement([['Faktúra č. 2026001', 'Spolu na úhradu: 12.00 EUR']]),
    (err) => err instanceof ImportError && err.code === 'not-statement');
  assert.throws(() => parseTatraStatement([[], ['  ']]), (err) => err instanceof ImportError && err.code === 'no-text');
});

test('opraví znaky z kódovania Windows-1250 (napr. „zúèt.“)', () => {
  const pages = renderStatement(STATEMENTS.october).map((lines) => lines.map((line) => line
    .replaceAll('č', 'è').replaceAll('Č', 'È').replaceAll('ľ', '¾').replaceAll('ň', 'ò')));
  const st = parseTatraStatement(pages);
  assert.equal(st.check.status, 'ok');
  assert.equal(st.movements.length, STATEMENTS.october.movements.length);
  assert.equal(st.movements.find((m) => m.kind === 'fee').message, 'Účet pre modrú planétu');
  assert.equal(st.movements.find((m) => m.amount === -42000).counterpartyName, 'Správa bytov Príklad s.r.o.');
});

test('osobné údaje z hlavičky výpisu sa nedostanú do výsledku', () => {
  const st = october();
  const { lines, movements, ...rest } = st;
  const visible = JSON.stringify([rest, movements.map(({ raw, counterpartyIban, ...m }) => m)]);
  for (const secret of [ACCOUNT.holder, ACCOUNT.cardHolder, ACCOUNT.email, ACCOUNT.clientNumber, ...ACCOUNT.address, ACCOUNT.card]) {
    assert.ok(!visible.includes(secret), `vo výsledku je „${secret}“`);
  }
  assert.ok(!visible.includes('/VS2026100'), 'variabilný symbol sa nečíta');
});

test('štruktúra výpisu na diagnostiku neobsahuje osobné údaje', () => {
  const text = anonymizePages(renderStatement(STATEMENTS.october));
  for (const secret of [ACCOUNT.holder, ACCOUNT.cardHolder, ACCOUNT.email, ACCOUNT.clientNumber, ACCOUNT.iban, ACCOUNT.card, 'Firma Vzor', 'Tesco', '187']) {
    assert.ok(!fold(text).includes(fold(secret)), `v štruktúre je „${secret}“`);
  }
  assert.match(text, /Dátum sprac\. Popis/);
  assert.match(text, /Číslo karty:/);
  assert.match(text, /SPOLU {2,}DB:/);
});

test('sumy a dátumy v rôznych tvaroch', () => {
  assert.equal(parseAmount('53.18-'), -5318);
  assert.equal(parseAmount('870.28'), 87028);
  assert.equal(parseAmount('1 234.56'), 123456);
  assert.equal(parseAmount('1,234.56-'), -123456);
  assert.equal(parseAmount('-0.50'), -50);
  assert.equal(parseAmount('12,30'), 1230);
  assert.equal(parseAmount('12.3'), null);
  assert.equal(parseAmount('abc'), null);
  assert.equal(isoDate('31', '10', '2026'), '2026-10-31');
  assert.equal(isoDate('02', '11', '26'), '2026-11-02');
  assert.equal(isoDate('31', '02', '2026'), null);
});
