// Testy automatického triedenia platieb (bez databázy).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createCategorizer, matchText, normalizeKeyword, suggestMerchantKeyword, displayKeyword, ruleProposal, ruleMatches, BUILTIN_KEYWORDS,
} from '../docs/js/categorize.js';
import { DEFAULT_CATEGORIES } from '../docs/js/defaults.js';

const categorize = createCategorizer({ categories: DEFAULT_CATEGORIES });
const card = (merchant, amount = -1000) => ({ kind: 'card', merchant, amount });
const transfer = (kind, counterpartyName, extra = {}) => ({ kind, counterpartyName, amount: kind === 'transfer_in' ? 5000 : -5000, ...extra });

test('vstavané pravidlá pre bežné slovenské obchody a služby', () => {
  const expected = {
    'Lidl dakuje 123': 'potraviny',
    'TESCO HM NIKDE': 'potraviny',
    'BILLA DANKT 1234': 'potraviny',
    'KAUFLAND 1234': 'potraviny',
    'COOP Jednota 45': 'potraviny',
    '1234 TERNO': 'potraviny',
    Brio: 'potraviny',
    'SUPERMARKET FRESH': 'potraviny',
    'dm 123 NIKDE': 'drogeria',
    'TETA drogerie': 'drogeria',
    'Dr.Max 112': 'zdravie',
    'BENU Lekaren': 'zdravie',
    'SLOVNAFT 1234': 'doprava',
    'OMV 4521': 'doprava',
    'Shell 10': 'doprava',
    'ParkDots EUR 2': 'parkovanie',
    'BOLT.EU/R/2610091234': 'taxi',
    'UBER *TRIP': 'taxi',
    'WWW.02.SK/DOBIJANIE': 'telefon',
    'O2 Slovakia': 'telefon',
    'Orange Slovensko': 'telefon',
    'Slovak Telekom': 'telefon',
    '4ka dobitie': 'telefon',
    'Spotify P1A2B3C4D5': 'zabava',
    'NETFLIX.COM': 'zabava',
    'STEAM GAMES': 'zabava',
    'Alza.cz a.s.': 'elektronika',
    'POSTA NIKDE 1': 'posta',
    'Slovenská pošta, a.s.': 'posta',
  };
  for (const [merchant, categoryId] of Object.entries(expected)) {
    assert.equal(categorize(card(merchant)).categoryId, categoryId, merchant);
    assert.equal(categorize(card(merchant)).categorySource, 'auto', merchant);
  }
});

test('Bolt Food a Uber Eats sú jedlo, nie taxi (vyhráva presnejšie pravidlo)', () => {
  assert.equal(categorize(card('Bolt Food')).categoryId, 'jedlo-mimo-domu');
  assert.equal(categorize(card('BOLT FOOD BRATISLAVA')).categoryId, 'jedlo-mimo-domu');
  assert.equal(categorize(card('Uber Eats')).categoryId, 'jedlo-mimo-domu');
  assert.equal(categorize(card('UBER *EATS PENDING')).categoryId, 'jedlo-mimo-domu');
  assert.equal(categorize(card('Bolt')).categoryId, 'taxi');
});

test('typ pohybu: bankomat je vždy výber hotovosti, poplatok je poplatok banke', () => {
  assert.equal(categorize({ kind: 'atm', merchant: 'TB ATM NAMESTIE,BILLA', amount: -10000 }).categoryId, 'hotovost');
  assert.equal(categorize({ kind: 'fee', typeText: 'Poplatok za účet', amount: -700 }).categoryId, 'poplatky');
});

test('prijatá platba je Príjem, vrátenie peňazí na kartu znižuje výdavky v kategórii obchodu', () => {
  assert.equal(categorize(transfer('transfer_in', 'Firma Vzor s.r.o.')).categoryId, 'prijem');
  assert.equal(categorize(transfer('transfer_in', 'Tesco Stores SR a.s.')).categoryId, 'prijem', 'výplata od Tesca nie sú potraviny');
  assert.equal(categorize(card('dm 123 NIKDE', 1235)).categoryId, 'drogeria');
});

test('odoslaná platba alebo trvalý príkaz podľa mena príjemcu', () => {
  assert.equal(categorize(transfer('standing_order', 'Orange Slovensko, a.s.')).categoryId, 'telefon');
  assert.equal(categorize(transfer('transfer_out', 'Západoslovenská energetika')).categoryId, 'byvanie');
  assert.equal(categorize(transfer('transfer_out', 'Home Credit Slovakia')).categoryId, 'splatky');
  assert.equal(categorize(transfer('transfer_out', 'Ján Vymyslený')).categoryId, null);
});

test('neznámy obchodník zostane nezaradený', () => {
  for (const merchant of ['ANTHROPIC* CLAUDE SUB', 'Obchodík u Mateja', 'XYZ 123']) {
    assert.deepEqual(categorize(card(merchant)), { categoryId: null, categorySource: null, ruleId: null }, merchant);
  }
});

test('slová sa porovnávajú celé: „dm“ nesedí v slove „admin“, „mol“ nie v „Molnár“', () => {
  assert.equal(categorize(card('ADMIN SERVIS')).categoryId, null);
  assert.equal(categorize(card('Molnár a syn')).categoryId, null);
  assert.equal(categorize(card('KINOSAL')).categoryId, null);
});

test('tvoje pravidlo má prednosť pred vstavaným; dlhší text pred kratším', () => {
  const rules = [
    { id: 'r1', type: 'merchant', pattern: 'tesco', categoryId: 'ostatne', updatedAt: '2026-12-01T10:00:00Z' },
    { id: 'r2', type: 'merchant', pattern: 'lidl dakuje', categoryId: 'jedlo-mimo-domu', updatedAt: '2026-12-01T10:00:00Z' },
    { id: 'r3', type: 'merchant', pattern: 'lidl', categoryId: 'darceky', updatedAt: '2026-12-02T10:00:00Z' },
  ];
  const withRules = createCategorizer({ rules, categories: DEFAULT_CATEGORIES });
  assert.deepEqual(withRules(card('TESCO HM NIKDE')), { categoryId: 'ostatne', categorySource: 'rule', ruleId: 'r1' });
  assert.equal(withRules(card('Lidl dakuje 123')).ruleId, 'r2');
  assert.equal(withRules(card('LIDL NIKDE')).ruleId, 'r3');
  assert.equal(withRules({ kind: 'atm', merchant: 'TB ATM, TESCO', amount: -5000 }).categoryId, 'hotovost', 'bankomat sa riadi typom');
});

test('pravidlo podľa účtu platí pre odoslané aj prijaté platby (napr. vlastný sporiaci účet)', () => {
  const rules = [{ id: 'r1', type: 'counterparty', key: 'iban_abc', categoryId: 'vlastne-ucty' }];
  const withRules = createCategorizer({ rules, categories: DEFAULT_CATEGORIES });
  assert.equal(withRules(transfer('standing_order', 'Sporiaci účet', { counterpartyKey: 'iban_abc' })).categoryId, 'vlastne-ucty');
  assert.equal(withRules(transfer('transfer_in', 'Sporiaci účet', { counterpartyKey: 'iban_abc' })).categoryId, 'vlastne-ucty');
  assert.equal(withRules(transfer('transfer_in', 'Sporiaci účet', { counterpartyKey: 'iban_xyz' })).categoryId, 'prijem');

  const byName = createCategorizer({ rules: [{ id: 'r2', type: 'counterparty', name: 'jan vymysleny', categoryId: 'darceky' }], categories: DEFAULT_CATEGORIES });
  assert.equal(byName(transfer('transfer_out', 'Ján  Vymyslený')).categoryId, 'darceky');
});

test('pravidlo do odstránenej kategórie sa ignoruje', () => {
  const categories = DEFAULT_CATEGORIES.filter((category) => category.id !== 'taxi' && category.id !== 'ostatne');
  const withRules = createCategorizer({ rules: [{ id: 'r1', type: 'merchant', pattern: 'tesco', categoryId: 'ostatne' }], categories });
  assert.equal(withRules(card('TESCO NIKDE')).categoryId, 'potraviny');
  assert.equal(withRules(card('BOLT.EU/R/1')).categoryId, null);
});

test('návrh pravidla z platby', () => {
  assert.equal(suggestMerchantKeyword('Lidl dakuje 123'), 'lidl');
  assert.equal(suggestMerchantKeyword('1234 TERNO'), 'terno');
  assert.equal(suggestMerchantKeyword('WWW.02.SK/DOBIJANIE'), 'dobijanie');
  assert.equal(suggestMerchantKeyword('SumUp *Kaviaren u Mlyna'), 'kaviaren u mlyna', 'samotné „kaviaren“ by chytilo každú kaviareň');
  assert.equal(suggestMerchantKeyword('Pizzeria Napoli 2'), 'pizzeria napoli');
  assert.equal(suggestMerchantKeyword('dm 123 NIKDE'), 'dm');
  assert.equal(suggestMerchantKeyword('Uber Eats'), 'uber eats', 'pravidlo „uber“ by zmenilo aj taxíky');
  assert.equal(suggestMerchantKeyword('UBER *EATS PENDING'), 'uber eats');
  assert.equal(suggestMerchantKeyword('BOLT FOOD BRATISLAVA'), 'bolt food');
  assert.equal(suggestMerchantKeyword('BOLT.EU/R/2610091234'), 'bolt');
  assert.equal(suggestMerchantKeyword('Dr.Max 112'), 'dr max');
  assert.equal(suggestMerchantKeyword('COOP Jednota 45'), 'coop jednota');
  assert.equal(suggestMerchantKeyword('12345'), '');
  assert.equal(displayKeyword('uber eats', 'UBER *EATS PENDING'), 'UBER *EATS');
  assert.equal(displayKeyword('lidl', 'Lidl dakuje 123'), 'Lidl');
  assert.equal(displayKeyword('bolt food', 'BOLT  FOOD Bratislava'), 'BOLT  FOOD');
  assert.equal(displayKeyword('dobijanie', 'WWW.02.SK/DOBIJANIE'), 'DOBIJANIE');

  assert.deepEqual(ruleProposal(card('ANTHROPIC* CLAUDE SUB')), { type: 'merchant', pattern: 'anthropic', label: 'ANTHROPIC' });
  assert.deepEqual(
    ruleProposal({ kind: 'standing_order', counterpartyName: 'Sporiaci účet Vzor', counterpartyKey: 'iban_1', counterpartyIbanLast4: '3457' }),
    { type: 'counterparty', key: 'iban_1', name: null, label: 'Sporiaci účet Vzor', ibanLast4: '3457' },
  );
  assert.equal(ruleProposal({ kind: 'atm', merchant: 'BANKOMAT' }), null);
  assert.equal(ruleProposal({ kind: 'fee', typeText: 'Poplatok za účet' }), null);
});

test('porovnávanie bez diakritiky a interpunkcie', () => {
  assert.equal(matchText('Dr.Max – Lekáreň'), ' dr max lekaren ');
  assert.equal(normalizeKeyword('  H&M  '), 'h m');
  assert.equal(matchText(null), '');
  assert.ok(ruleMatches({ type: 'merchant', pattern: 'dr max' }, card('DR. MAX 12')));
  assert.ok(!ruleMatches({ type: 'merchant', pattern: 'max' }, card('MAXIMA')));
  assert.ok(BUILTIN_KEYWORDS.every((entry, index, all) => index === 0 || all[index - 1].needle.length >= entry.needle.length));
  assert.ok(BUILTIN_KEYWORDS.every((entry) => DEFAULT_CATEGORIES.some((category) => category.id === entry.categoryId)),
    'každé vstavané pravidlo smeruje do existujúcej kategórie');
});
