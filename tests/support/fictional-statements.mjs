// Úplne VYMYSLENÉ výpisy v rozložení výpisu Tatra banky – na vývoj a automatické testy.
// Mená, adresy, IBAN-y (kód banky 6666–9999), čísla kariet aj sumy sú vymyslené.
// Z týchto údajov vznikajú testovacie PDF v tests/data/ (príkaz: npm run fixtures)
// a testy porovnávajú, či appka z PDF prečíta presne to, čo je tu.

import { slovakIban } from '../../docs/js/import/iban.js';

// Názvy začínajú „vymysleny-“: len takéto PDF smú ísť do repozitára (pozri .gitignore).
export const PDF_FILES = {
  october: 'vymysleny-vypis-2026-10.pdf',
  november: 'vymysleny-vypis-2026-11.pdf',
  novemberLocked: 'vymysleny-vypis-2026-11-heslo.pdf',
};

/** Heslo k vymyslenému zamknutému výpisu (vymysleny-vypis-2026-11-heslo.pdf). */
export const TEST_PDF_PASSWORD = 'vzor-2026';

// ---------- Vymyslený majiteľ účtu (tieto údaje sa NESMÚ dostať do databázy appky) ----------

const own = { bank: '9999', prefix: '000000', number: '2900123456' };
export const ACCOUNT = {
  type: 'Osobný účet',
  number: own.number,
  iban: slovakIban(own.bank, own.prefix, own.number),
  holder: 'Mária Testovacia',
  cardHolder: 'TESTOVACIA MÁRIA',
  address: ['Vymyslená 12', '999 99 Nikde'],
  email: 'maria.testovacia@priklad.invalid',
  clientNumber: '0099887766',
  card: '999911******4321',
};

const party = (name, bank, prefix, number) => ({ name, bank, prefix, number, iban: slovakIban(bank, prefix, number) });
const EMPLOYER = party(['Firma Vzor s.r.o.'], '8888', '000000', '1234567801');
const LANDLORD = party(['Správa bytov Príklad', 's.r.o.'], '9999', '000000', '1122334455');
const FRIEND = party(['Ján Vymyslený'], '7777', '000019', '5566778899');
const SAVINGS = party(['Sporiaci účet Vzor'], '9999', '000000', '2900123457');
const LOAN = party(['Splátky Vzor a.s.'], '6666', '000000', '0011223344');

// ---------- Stavebné kocky pohybov ----------

function card(processed, type, amount, details) {
  const { kind = 'card', label = 'Miesto platby', settled = null, ...card } = details;
  return { processed, type, amount, kind, settled, card: { label, ...card } };
}

function transfer(processed, word, counterparty, amount, details) {
  const direction = details.direction || (amount < 0 ? 'out' : 'in');
  const kind = direction === 'standing' ? 'standing_order' : direction === 'in' ? 'transfer_in' : 'transfer_out';
  return {
    processed,
    type: `${word} ${counterparty.bank}/${counterparty.prefix}-${counterparty.number}`,
    typeText: word,
    amount,
    kind,
    settled: null,
    transfer: { direction, counterparty, ...details },
  };
}

function fee(processed, amount, text) {
  return { processed, type: 'Poplatok za účet', amount, kind: 'fee', settled: null, fee: text };
}

const parking = card('2026-10-05', 'AP nákup E-COMM', -240, { place: 'www.parkdots.', merchant: 'ParkDots EUR 2', date: '2026-10-03', time: '08:01:33' });

export const STATEMENTS = {
  october: {
    file: PDF_FILES.october,
    number: 10,
    date: '2026-10-31',
    previousDate: '2026-09-30',
    openingBalance: 152345,
    movements: [
      card('2026-10-01', 'AP nákup POS', -2345, { place: 'NIKDE', merchant: 'Lidl dakuje 123', date: '2026-09-30', time: '17:45:12' }),
      transfer('2026-10-01', 'Platba', EMPLOYER, 187028, { ref: '0026100100012345', detail: 'Mzda 09/2026', vs: '/VS202609/SS/KS' }),
      transfer('2026-10-01', 'TPP', LANDLORD, -42000, { direction: 'standing', ref: '0026100100054321', detail: 'Najomne a energie 10/2026', vs: '/VS2026100/SS/KS0308' }),
      card('2026-10-02', 'AP nákup E-COMM', -999, { place: 'Stockholm', merchant: 'Spotify P1A2B3C4D5', date: '2026-10-01', time: '06:12:00' }),
      card('2026-10-03', 'MOBILE APP NÁKUP E-COMM', -1500, { place: 'WWW.02.SK/DOB', merchant: 'WWW.02.SK/DOBIJANIE', date: '2026-10-02', time: '09:52:35' }),
      parking,
      { ...parking }, // dve úplne rovnaké platby – appka ich musí uložiť obe
      card('2026-10-06', 'Výber z bankomatu', -10000, { kind: 'atm', label: 'Miesto výberu', place: 'NIKDE', merchant: 'TB ATM NAMESTIE,BILLA', date: '2026-10-05', time: '19:02:11' }),
      card('2026-10-07', 'AP nákup POS', -5678, { place: 'Nikde', merchant: 'Tesco  Nikde', date: '2026-10-06', time: '18:30:00' }),
      card('2026-10-08', 'MOBILE APP NÁKUP E-COMM', -2304, {
        label: 'Miesto platby/výberu', place: 'SAN FRANCISCO', merchant: 'ANTHROPIC* CLAUDE SUB', date: '2026-10-07', time: '21:11:15',
        orig: { amount: -2460, currency: 'USD', rate: '1.0679' },
      }),
      card('2026-10-09', 'AP nákup E-COMM', -890, { place: 'Tallinn', merchant: 'BOLT.EU/R/2610091234', date: '2026-10-08', time: '23:40:00' }),
      card('2026-10-10', 'INT NÁKUP POS EUR', -4500, { place: 'WIEN', merchant: 'BILLA DANKT 1234', date: '2026-10-09', time: '12:00:59' }),
      card('2026-10-12', 'AP nákup POS', -1235, { place: 'NIKDE', merchant: 'dm 123 NIKDE', date: '2026-10-11', time: '10:15:00' }),
      transfer('2026-10-14', 'Platba', FRIEND, -3500, { ref: '0026101400077777', detail: 'Za listky na koncert' }),
      card('2026-10-15', 'AP nákup POS', -780, { place: 'NIKDE', merchant: 'POSTA NIKDE 1', date: '2026-10-14', time: '14:10:32' }),
      card('2026-10-16', 'AP nákup E-COMM', -12990, { place: 'Praha', merchant: 'Alza.cz a.s.', date: '2026-10-15', time: '20:05:47', settled: '2026-10-17' }),
      card('2026-10-18', 'AP nákup POS', -420, { place: 'Nikde', merchant: 'Brio', date: '2026-10-17', time: '07:55:10' }),
      card('2026-10-20', 'AP nákup POS', 1235, { place: 'NIKDE', merchant: 'dm 123 NIKDE', date: '2026-10-19', time: '16:20:00' }), // vrátenie peňazí na kartu
      card('2026-10-21', 'AP nákup POS', -3310, { place: 'Nikde', merchant: '1234 TERNO', date: '2026-10-20', time: '17:00:00' }),
      card('2026-10-23', 'AP nákup E-COMM zahr.', -1999, { place: 'Irvine', merchant: 'Blizzard Entertainment Ir', date: '2026-10-22', time: '22:22:22' }),
      transfer('2026-10-25', 'TPP', SAVINGS, -10000, { direction: 'standing', ref: '0026102500011111', detail: 'Sporenie' }),
      card('2026-10-27', 'AP nákup POS', -6420, { place: 'NIKDE', merchant: 'SLOVNAFT 1234', date: '2026-10-26', time: '08:45:00' }),
      card('2026-10-29', 'AP nákup E-COMM', -1199, { place: 'Amsterdam', merchant: 'NETFLIX.COM', date: '2026-10-28', time: '03:00:00' }),
      transfer('2026-10-30', 'Platba', LOAN, -8950, { ref: '0026103000066666', detail: 'Splatka uveru 10/2026' }),
      fee('2026-10-31', -700, 'Účet pre modrú planétu'),
      transfer('2026-10-31', 'PLATBA', FRIEND, 1750, { ref: '0026103100077777', detail: 'Polovica za koncert' }),
    ],
  },
  november: {
    file: PDF_FILES.november,
    number: 11,
    date: '2026-11-30',
    previousDate: '2026-10-31',
    openingBalance: null, // doplní sa: konečný zostatok októbra
    movements: [
      card('2026-11-02', 'AP nákup POS', -5318, { place: 'NIKDE', merchant: 'Tesco  Nikde', date: '2026-10-31', time: '20:15:00' }),
      transfer('2026-11-02', 'Platba', EMPLOYER, 187028, { ref: '0026110200012345', detail: 'Mzda 10/2026', vs: '/VS202610/SS/KS' }),
      transfer('2026-11-02', 'TPP', LANDLORD, -42000, { direction: 'standing', ref: '0026110200054321', detail: 'Najomne a energie 11/2026', vs: '/VS2026110/SS/KS0308' }),
      card('2026-11-05', 'AP nákup E-COMM', -1860, { place: 'Tallinn', merchant: 'Bolt Food', date: '2026-11-04', time: '19:30:00' }),
      card('2026-11-07', 'Výber z bankomatu', -5000, { kind: 'atm', label: 'Miesto platby/výberu', place: 'NIKDE', merchant: 'BANKOMAT CENTRUM', date: '2026-11-06', time: '11:11:11' }),
      card('2026-11-10', 'AP nákup E-COMM', -999, { place: 'Stockholm', merchant: 'Spotify P1A2B3C4D5', date: '2026-11-01', time: '06:12:00' }),
      card('2026-11-12', 'AP nákup E-COMM zahr.', -895, {
        place: 'LONDON', merchant: 'STEAM GAMES', date: '2026-11-11', time: '18:00:00',
        orig: { amount: -780, currency: 'GBP', rate: '0.8715' },
      }),
      card('2026-11-15', 'AP nákup POS', -2730, { place: 'Amsterdam', merchant: 'Uber Eats', date: '2026-11-14', time: '13:13:13' }),
      card('2026-11-18', 'AP nákup POS', -4115, { place: 'NIKDE', merchant: 'KAUFLAND 1234', date: '2026-11-17', time: '17:17:17' }),
      transfer('2026-11-20', 'Platba', FRIEND, 2500, { ref: '0026112000077777', detail: 'Vratenie za obed a kino', detailMore: 'este raz dakujem' }),
      transfer('2026-11-25', 'TPP', SAVINGS, -10000, { direction: 'standing', ref: '0026112500011111', detail: 'Sporenie' }),
      card('2026-11-28', 'AP nákup POS', -1500, { place: 'Nikde', merchant: 'COOP Jednota 45', date: '2026-11-27', time: '15:31:16' }),
      fee('2026-11-30', -700, 'Účet pre modrú planétu'),
    ],
  },
};

export function totals(statement) {
  const db = { count: 0, sum: 0 };
  const cr = { count: 0, sum: 0 };
  for (const m of statement.movements) {
    const part = m.amount < 0 ? db : cr;
    part.count += 1;
    part.sum += Math.abs(m.amount);
  }
  return { db, cr, closing: statement.openingBalance - db.sum + cr.sum };
}
STATEMENTS.november.openingBalance = totals(STATEMENTS.october).closing;

// ---------- Čo má appka z každého pohybu prečítať ----------

export function expectedMovement(m) {
  const counterparty = m.transfer?.counterparty;
  const message = m.transfer
    ? [m.transfer.detail, m.transfer.detailMore].filter(Boolean).join(' ')
    : m.fee || null;
  return {
    processedDate: m.processed,
    settledDate: m.settled || null,
    date: m.card?.date || m.processed,
    amount: m.amount,
    kind: m.kind,
    typeText: m.typeText || m.type,
    time: m.card?.time || null,
    cardLast4: m.card ? ACCOUNT.card.slice(-4) : null,
    place: m.card?.place || null,
    merchant: m.card ? m.card.merchant.replace(/\s+/g, ' ') : null,
    origAmount: m.card?.orig?.amount ?? null,
    origCurrency: m.card?.orig?.currency ?? null,
    rate: m.card?.orig ? Number(m.card.orig.rate) : null,
    counterpartyIbanLast4: counterparty ? counterparty.iban.slice(-4) : null,
    counterpartyName: counterparty ? counterparty.name.join(' ') : null,
    message: message || null,
  };
}

// ---------- Vykreslenie do riadkov s pevnými stĺpcami (ako vo výpise) ----------

const WIDTH = 93;
const BODY_LINES = 34; // riadkov s pohybmi na jednu stranu
const DASH = '-'.repeat(WIDTH);

function place(segments) {
  let line = '';
  for (const [column, text] of segments) {
    if (line.length > column) throw new Error(`Text sa prekrýva v stĺpci ${column}: "${line}" + "${text}"`);
    line = line.padEnd(column) + text;
  }
  return line;
}

const right = (text, end) => [end - text.length, text];
const dmy = (iso) => iso.split('-').reverse().join('.');
const dmyShort = (iso) => dmy(iso).replace(/\.\d\d(\d\d)$/, '.$1');

function amountText(cents, { sign = true } = {}) {
  const abs = Math.abs(cents);
  return `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}${sign && cents < 0 ? '-' : ''}`;
}

function renderMovement(m) {
  const lines = [place([[0, dmy(m.processed)], [13, m.type], ...(m.settled ? [[48, dmy(m.settled)]] : []), right(amountText(m.amount), WIDTH)])];

  if (m.card) {
    const c = m.card;
    lines.push(place([[13, 'Číslo karty:'], [33, ACCOUNT.card], [54, `Držiteľ: ${ACCOUNT.cardHolder}`]]));
    if (c.label === 'Miesto platby/výberu') lines.push(place([[13, 'Miesto platby/výberu:'], [35, c.place], [53, c.merchant]]));
    else lines.push(place([[13, `${c.label}:`], [33, c.place], [54, c.merchant]]));
    lines.push(place([[13, 'Dátum:'], [20, dmyShort(c.date)], [33, 'Čas:'], [39, c.time], [54, 'Suma:'], right(amountText(m.amount), 74), [74, ' EUR']]));
    if (c.orig) {
      lines.push(place([[13, 'Orig. suma:'], right(amountText(c.orig.amount), 46), [46, ` ${c.orig.currency}`], [54, 'Kurz:'], right(c.orig.rate, 71)]));
    }
  }

  if (m.transfer) {
    const t = m.transfer;
    const p = t.counterparty;
    const incoming = t.direction === 'in';
    const label = t.direction === 'standing' ? 'Platba trvalým príkazom:' : incoming ? 'Prijatá  platba:' : 'Odoslaná platba:';
    lines.push(place([[13, label], [45, t.ref]]));
    if (incoming) lines.push(place([[13, `Referencia banky platiteľa: ${t.ref.slice(-8)}`]]));
    if (t.vs) lines.push(place([[13, `Referencia platiteľa: ${t.vs}`]]));
    lines.push(place([[13, `Suma:${amountText(m.amount, { sign: false })}EUR`], [45, 'Kurz:1.00000000'], [71, `Valuta:${dmy(m.processed)}`]]));
    lines.push(incoming ? place([[13, 'Banka platiteľa:VZORSKBXXXX']]) : place([[13, 'Banka príjemcu: VZORSKBXXXX']]));
    lines.push(place([[13, incoming ? 'Platiteľ:' : 'Príjemca:'], [29, p.iban]]));
    for (const namePart of p.name) lines.push(place([[29, namePart]]));
    if (t.detail) lines.push(place([[13, `Detail: ${t.detail}`]]));
    if (t.detailMore) lines.push(place([[21, t.detailMore]]));
  }

  if (m.fee) {
    const text = `${m.fee} `;
    lines.push(place([[13, text + '.'.repeat(80 - 13 - text.length)], right(amountText(-m.amount), 87), [87, ' EUR']]));
  }
  return lines;
}

function firstPageHeader(st) {
  return [
    place([[0, ACCOUNT.type], [19, ACCOUNT.number], [49, 'Mena EUR'], right(`Dátum ${dmy(st.date)}`, WIDTH)]),
    place([[0, 'IBAN'], [19, ACCOUNT.iban], [49, 'BIC (SWIFT) VZORSKBX']]),
    place([[0, `Číslo klienta: ${ACCOUNT.clientNumber}`]]),
    place([[54, ACCOUNT.holder]]),
    ...ACCOUNT.address.map((line) => place([[54, line]])),
    place([[54, ACCOUNT.email]]),
    place([[0, 'Vzorová banka, a.s.']]),
    place([[0, 'Bankova 1, 999 01 Nikde']]),
    place([[0, 'POBOČKA/BRANCH Vzorová pobočka'], [49, 'ID: 00'], right(`Výpis číslo: ${st.number}`, WIDTH)]),
  ];
}

function pageHeader(st) {
  return [place([[0, ACCOUNT.type], [19, ACCOUNT.number], [33, `Majiteľ ${ACCOUNT.holder}`], right(`Dátum ${dmy(st.date)}`, WIDTH)])];
}

function columnHeader() {
  return [DASH, place([[0, 'Dátum sprac. Popis'], [48, 'Dátum zúčt.'], right('Suma', WIDTH)]), DASH];
}

function footer(st, page) {
  return [DASH, place([[0, 'Mena'], [10, 'EUR'], [49, 'Výpis číslo:'], right(String(st.number), 66), [72, 'Strana:'], right(String(page), 87)])];
}

function summaryBlock(st) {
  const { db, cr, closing } = totals(st);
  return [
    place([[13, 'SPOLU'], [33, 'DB:'], right(String(db.count), 42), right(amountText(db.sum), WIDTH)]),
    place([[33, 'CR:'], right(String(cr.count), 42), right(amountText(cr.sum), WIDTH)]),
    place([[13, 'Zostatok na účte ku dňu vystavenia výpisu:'], right(amountText(closing), WIDTH)]),
    place([[13, 'Nepovolené prečerpanie:'], right('0.00', WIDTH)]),
    place([[13, 'Sporenie k účtu:'], right('0.00', WIDTH)]),
  ];
}

/** Celý výpis ako strany riadkov – presne tak, ako ich má appka prečítať z PDF. */
export function renderStatement(st) {
  const body = [place([[13, `Posledný výpis ${dmy(st.previousDate)}`], right(amountText(st.openingBalance), WIDTH)]), DASH];
  for (const movement of st.movements) body.push(...renderMovement(movement), DASH);
  body.push(...summaryBlock(st));

  const pages = [];
  for (let start = 0; start < body.length; start += BODY_LINES) {
    const number = pages.length + 1;
    pages.push([
      ...(number === 1 ? firstPageHeader(st) : pageHeader(st)),
      ...columnHeader(),
      ...body.slice(start, start + BODY_LINES),
      ...footer(st, number),
    ]);
  }
  pages.push([
    ...pageHeader(st),
    ...columnHeader(),
    place([[0, 'Týmto potvrdzujeme, že Váš vklad je chránený podľa zákona o ochrane vkladov.']]),
    place([[0, 'Toto je vymyslený testovací výpis. Neobsahuje žiadne skutočné údaje.']]),
    ...footer(st, pages.length + 1),
  ]);
  return pages;
}
