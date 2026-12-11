// Testy slovenského formátu súm a dátumov.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatMoney, formatNumber, formatDate, formatDateTime, formatMonth, formatMonthRelative, formatBytes, todayIso, capitalize, plural,
} from '../docs/js/format.js';
import { countPayments, transactionTitle, transactionDetails } from '../docs/js/transactions.js';

const NBSP = ' ';
const MINUS = '−';

test('sumy v tvare 1 234,56 €', () => {
  assert.equal(formatMoney(123456), `1${NBSP}234,56${NBSP}€`);
  assert.equal(formatMoney(50), `0,50${NBSP}€`);
  assert.equal(formatMoney(0), `0,00${NBSP}€`);
  assert.equal(formatMoney(100000000), `1${NBSP}000${NBSP}000,00${NBSP}€`);
  assert.equal(formatNumber(99999), `999,99`);
});

test('záporné sumy so znamienkom mínus, kladné voliteľne s plusom', () => {
  assert.equal(formatMoney(-5318), `${MINUS}53,18${NBSP}€`);
  assert.equal(formatMoney(87028, 'EUR', { signed: true }), `+870,28${NBSP}€`);
  assert.equal(formatMoney(-2460, 'USD'), `${MINUS}24,60${NBSP}USD`);
});

test('dátumy v tvare DD.MM.RRRR a mesiace po slovensky', () => {
  assert.equal(formatDate('2026-11-30'), '30.11.2026');
  assert.equal(formatDate('2026-01-05'), '05.01.2026');
  assert.equal(formatMonth('2026-11'), 'november 2026');
  assert.equal(capitalize(formatMonth('2026-07')), 'Júl 2026');
  assert.equal(todayIso(new Date(2026, 11, 9, 23, 59)), '2026-12-09');
  assert.equal(formatDateTime(new Date(2026, 11, 10, 9, 5)), '10.12.2026 09:05');
  assert.equal(formatDateTime('nezmysel'), '');
});

test('počet platieb po slovensky', () => {
  assert.equal(countPayments(1), '1 platba');
  assert.equal(countPayments(3), '3 platby');
  assert.equal(countPayments(0), '0 platieb');
  assert.equal(countPayments(26), '26 platieb');
  assert.equal(plural(1, 'výber', 'výbery', 'výberov'), '1 výber');
  assert.equal(plural(4, 'mesiac', 'mesiace', 'mesiacov'), '4 mesiace');
  assert.equal(plural(12, 'mesiac', 'mesiace', 'mesiacov'), '12 mesiacov');
});

test('predchádzajúci mesiac v texte: rok len pri prechode do iného roka', () => {
  assert.equal(formatMonthRelative('2026-10', '2026-11'), 'október');
  assert.equal(formatMonthRelative('2025-12', '2026-01'), 'december 2025');
});

test('názov a podrobnosti platby ukazujú z účtov a kariet len posledné 4 číslice', () => {
  const card = { kind: 'card', amount: -2304, currency: 'EUR', date: '2026-10-07', merchant: 'ANTHROPIC* CLAUDE SUB', cardLast4: '4321', origAmount: -2460, origCurrency: 'USD', rate: 1.0679 };
  assert.equal(transactionTitle(card), 'ANTHROPIC* CLAUDE SUB');
  const details = Object.fromEntries(transactionDetails(card, null).filter(Boolean));
  assert.equal(details.Karta, '•••• 4321');
  assert.equal(details['Pôvodná suma'], `${MINUS}24,60${NBSP}USD`);
  assert.equal(details.Kurz, '1,0679');
  assert.equal(details.Kategória, 'Nezaradená');

  const transfer = { kind: 'transfer_in', amount: 2500, currency: 'EUR', date: '2026-11-20', counterpartyIbanLast4: '8899', message: 'Vratenie' };
  assert.equal(transactionTitle(transfer), 'Vratenie');
  assert.equal(Object.fromEntries(transactionDetails(transfer, null).filter(Boolean)).Účet, '•••• 8899');
});

test('veľkosť dát', () => {
  assert.equal(formatBytes(512), `512${NBSP}B`);
  assert.equal(formatBytes(1536), `1,5${NBSP}kB`);
  assert.equal(formatBytes(5 * 1024 * 1024), `5,0${NBSP}MB`);
});
