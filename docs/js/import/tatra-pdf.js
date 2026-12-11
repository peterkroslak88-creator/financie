// Rozbor PDF výpisu z Tatra banky.
// Vstup: riadky textu po stranách (z pdf-text.js). Výstup: údaje o výpise a zoznam pohybov.
//
// Z hlavičky sa berie len číslo a dátum výpisu, mena a číslo účtu (to appka uloží len ako
// posledné 4 číslice a odtlačok). Meno, adresu, e-mail ani číslo klienta parser vôbec nečíta.
//
// Rozloženie výpisu: každá strana má hlavičku (účet, majiteľ, dátum), čiaru, názvy stĺpcov
// „Dátum sprac. | Popis | Dátum zúčt. | Suma“, čiaru, pohyby a pätu („Mena … Výpis číslo … Strana“).
// Pohyb začína dátumom spracovania vľavo a sumou vpravo; nasledujú riadky s detailmi.
// Pohyb môže pokračovať na ďalšej strane – preto sa pohyby oddeľujú podľa ďalšieho dátumu,
// nie podľa čiar z pomlčiek.

import { fold, collapse, parseAmount, isoDate, addDays, AMOUNT_PATTERN } from './text.js';
import { normalizeIban, isValidIban, slovakIban } from './iban.js';
import { ImportError } from './errors.js';

const AMOUNT = `(${AMOUNT_PATTERN})`;
const START = new RegExp(String.raw`^\s{0,3}(\d{2})\.(\d{2})\.(\d{4})\s+(\S.*?)\s{2,}(?:(\d{2})\.(\d{2})\.(\d{4})\s+)?${AMOUNT}\s*$`);
const START_LOOSE = /^\s{0,3}(\d{2})\.(\d{2})\.(\d{4})\s+(\S.*?)\s+(\d+[.,]\d{2}(?: ?-)?)\s*$/;
const AMOUNT_WITH_CURRENCY = new RegExp(String.raw`^\s*${AMOUNT}\s*([a-z]{3})\b`);
const SUMMARY_DB = new RegExp(String.raw`\bdb\s*:\s*(\d+)\s+${AMOUNT}`);
const SUMMARY_CR = new RegExp(String.raw`\bcr\s*:\s*(\d+)\s+${AMOUNT}`);
const CLOSING = new RegExp(String.raw`^(?:kone\S{0,2}n\S{0,2}\s+)?zostatok\b.*?${AMOUNT}\s*$`);
const OPENING = /^(?:posledn\S{0,2}\s+v\S{0,2}pis|po\S{0,2}iato\S{0,2}n\S{0,2}\s+zostatok)\b(.*)$/;
const SPOLU = /^spolu\b.*\b(?:db|cr)\s*:/;

// Popisy riadkov s detailmi (porovnávajú sa bez diakritiky a malými písmenami).
const LABEL = {
  card: /^\S{0,2}slo\s+karty\s*:/, // Číslo karty:
  place: /^miesto\s+(?:platby|v\S{0,2}beru)(?:\s*\/\s*v\S{0,2}beru)?\s*:/, // Miesto platby: / výberu: / platby/výberu:
  txDate: /^d\S{0,2}tum\s*:/, // Dátum:
  orig: /^orig\.?\s*suma\s*:/, // Orig. suma:
  sent: /^odoslan\S{0,2}\s+platba\s*:/,
  received: /^prijat\S{0,2}\s+platba\s*:/,
  standing: /^platba\s+trval\S{0,2}m\s+pr\S{0,2}kazom\s*:/,
  reference: /^referencia\b/,
  amount: /^suma\s*:/,
  bank: /^banka\b/,
  payee: /^pr\S{0,2}jemca\s*:/,
  payer: /^platite\S{0,3}\s*:/,
  detail: /^detail\s*:/,
};

/**
 * Rozoberie výpis. `pages` = riadky textu po stranách.
 * Vráti údaje o výpise, pohyby a výsledok kontroly so súhrnom SPOLU.
 * Ak to nie je výpis Tatra banky, vyhodí ImportError.
 */
export function parseTatraStatement(pages) {
  const normalized = (pages || []).map((lines) => (lines || []).map((line) => String(line).normalize('NFC')));
  if (!normalized.some((lines) => lines.some((line) => line.trim()))) {
    throw new ImportError('no-text', 'V PDF som nenašiel žiadny text. Nejde o naskenovaný obrázok?');
  }
  const lines = repairEncoding(normalized);
  const body = collectBody(lines);
  if (!body) {
    throw new ImportError('not-statement', 'Toto PDF nevyzerá ako výpis z Tatra banky.', { lines });
  }
  const header = readHeader(lines);

  const state = {
    previousStatementDate: null,
    openingBalance: null,
    closingBalance: null,
    summary: { db: null, cr: null },
    rawMovements: [],
  };
  let current = null;
  let inSummary = false;

  for (const line of body) {
    const folded = line.folded.trim();
    if (!folded) continue;
    if (inSummary) {
      readSummaryLine(state, folded);
      continue;
    }
    if (!current && state.openingBalance === null) {
      const opening = OPENING.exec(folded);
      if (opening) {
        const date = /(\d{2})\.(\d{2})\.(\d{4})/.exec(opening[1]);
        if (date) state.previousStatementDate = isoDate(date[1], date[2], date[3]);
        const amount = new RegExp(String.raw`${AMOUNT}\s*$`).exec(opening[1]);
        state.openingBalance = amount ? parseAmount(amount[1]) : null;
        continue;
      }
    }
    if (SPOLU.test(folded) || CLOSING.test(folded)) {
      inSummary = true;
      current = null;
      readSummaryLine(state, folded);
      continue;
    }
    const start = parseStartLine(line.text);
    if (start) {
      current = { ...start, lines: [], rawLines: [line.text], pages: [line.page] };
      state.rawMovements.push(current);
      continue;
    }
    if (current) {
      current.lines.push(line);
      current.rawLines.push(line.text);
      if (!current.pages.includes(line.page)) current.pages.push(line.page);
    }
  }

  const currency = header.currency || 'EUR';
  const movements = state.rawMovements.map((raw, index) => interpretMovement(raw, index, currency));
  const summary = state.summary.db || state.summary.cr ? state.summary : null;
  const dates = movements.map((m) => m.processedDate).sort();
  const statement = {
    format: 'tatra-pdf',
    account: { iban: header.iban, number: header.accountNumber, type: header.accountType },
    currency,
    statementNumber: header.statementNumber,
    statementDate: header.statementDate,
    previousStatementDate: state.previousStatementDate,
    periodFrom: state.previousStatementDate ? addDays(state.previousStatementDate, 1) : (dates[0] || header.statementDate),
    periodTo: header.statementDate || dates[dates.length - 1] || null,
    openingBalance: state.openingBalance,
    closingBalance: state.closingBalance,
    summary,
    movements,
    lines, // len v pamäti – na zobrazenie štruktúry bez osobných údajov, nikdy sa neukladá
  };
  statement.check = checkStatement(statement);
  return statement;
}

/** Porovná načítané pohyby so súhrnom SPOLU (počet a súčet výdavkov DB a príjmov CR) a so zostatkom. */
export function checkStatement(statement) {
  const parsed = { db: { count: 0, sum: 0 }, cr: { count: 0, sum: 0 } };
  for (const movement of statement.movements) {
    const part = movement.amount < 0 ? parsed.db : parsed.cr;
    part.count += 1;
    part.sum += Math.abs(movement.amount);
  }
  const problems = [];
  if (!statement.summary) {
    problems.push({ part: 'summary' });
  } else {
    for (const part of ['db', 'cr']) {
      const expected = statement.summary[part];
      if (!expected) problems.push({ part, missing: true, actual: parsed[part] });
      else if (expected.count !== parsed[part].count || expected.sum !== parsed[part].sum) {
        problems.push({ part, expected, actual: parsed[part] });
      }
    }
  }
  if (statement.openingBalance !== null && statement.closingBalance !== null) {
    const computed = statement.openingBalance - parsed.db.sum + parsed.cr.sum;
    if (computed !== statement.closingBalance) {
      problems.push({ part: 'balance', expected: statement.closingBalance, actual: computed });
    }
  }
  const status = problems.length === 0 ? 'ok' : statement.summary ? 'mismatch' : 'missing';
  return { ok: problems.length === 0, status, parsed, problems };
}

// ---------- Strany: hlavička, telo a päta ----------

function isColumnHeader(folded) {
  return /d\S{0,2}tum\s+sprac/.test(folded) && /popis/.test(folded);
}

function isDashLine(text) {
  return /^[\s\-=_]+$/.test(text) && /[-=_]{8,}/.test(text);
}

/** Z každej strany vezme len riadky medzi názvami stĺpcov a pätou. */
function collectBody(pages) {
  const body = [];
  let found = false;
  pages.forEach((lines, pageIndex) => {
    const folded = lines.map(fold);
    const headerIndex = folded.findIndex(isColumnHeader);
    if (headerIndex === -1) return; // strana bez pohybov (napr. len text o ochrane vkladov)
    found = true;
    let end = lines.length;
    for (let i = lines.length - 1; i > headerIndex; i -= 1) {
      if (/\bstrana\s*:?\s*\d+/.test(folded[i])) {
        end = i;
        break;
      }
    }
    for (let i = headerIndex + 1; i < end; i += 1) {
      if (isDashLine(lines[i])) continue;
      body.push({ text: lines[i], folded: folded[i], page: pageIndex + 1 });
    }
  });
  return found ? body : null;
}

function readHeader(pages) {
  const first = pages[0] || [];
  const headerEnd = first.findIndex((line) => isColumnHeader(fold(line)));
  const head = headerEnd >= 0 ? first.slice(0, headerEnd) : first.slice(0, 30);
  const info = { iban: null, accountNumber: null, accountType: null, statementDate: null, statementNumber: null, currency: null };

  for (const line of head) {
    const folded = fold(line);
    if (!info.iban) info.iban = findIban(line);
    if (!info.statementDate) {
      const date = /d\S{0,2}tum\s*:?\s*(\d{2})\.(\d{2})\.(\d{4})/.exec(folded);
      if (date) info.statementDate = isoDate(date[1], date[2], date[3]);
    }
    if (!info.accountType) {
      const account = /^\s*(\S.{2,40}?)\s+((?:\d{1,6}-)?\d{6,10})(?:\/\d{4})?(?:\s|$)/.exec(line);
      if (account && /\bu\S{0,2}et\b/.test(fold(account[1]))) {
        info.accountType = collapse(account[1]);
        info.accountNumber = account[2];
      }
    }
  }
  for (const line of pages.flat()) {
    const folded = fold(line);
    if (info.statementNumber === null) {
      const number = /v\S{0,2}pis\s+\S{0,2}slo\s*:?\s*(\d{1,6})\b/.exec(folded);
      if (number) info.statementNumber = Number(number[1]);
    }
    if (!info.currency) {
      const currency = /\bmena\s*:?\s+([a-z]{3})\b/.exec(folded);
      if (currency) info.currency = currency[1].toUpperCase();
    }
  }
  return info;
}

function findIban(line) {
  const match = /\bIBAN\b\s*:?\s*([A-Z]{2}\d{2}(?: ?[A-Z0-9]){8,32})/i.exec(line);
  if (!match) return null;
  const candidate = normalizeIban(match[1]);
  for (let length = Math.min(candidate.length, 34); length >= 15; length -= 1) {
    if (isValidIban(candidate.slice(0, length))) return candidate.slice(0, length);
  }
  return candidate.startsWith('SK') && candidate.length >= 24 ? candidate.slice(0, 24) : candidate;
}

function readSummaryLine(state, folded) {
  const db = SUMMARY_DB.exec(folded);
  if (db) state.summary.db = { count: Number(db[1]), sum: Math.abs(parseAmount(db[2])) };
  const cr = SUMMARY_CR.exec(folded);
  if (cr) state.summary.cr = { count: Number(cr[1]), sum: Math.abs(parseAmount(cr[2])) };
  const closing = CLOSING.exec(folded);
  if (closing && state.closingBalance === null) state.closingBalance = parseAmount(closing[1]);
}

// ---------- Jeden pohyb ----------

function parseStartLine(text) {
  const strict = START.exec(text);
  const match = strict || START_LOOSE.exec(text);
  if (!match) return null;
  const processedDate = isoDate(match[1], match[2], match[3]);
  const amount = parseAmount(strict ? match[8] : match[5]);
  if (!processedDate || amount === null) return null;
  return {
    processedDate,
    typeRaw: match[4].trim(),
    settledDate: strict && match[5] ? isoDate(match[5], match[6], match[7]) : null,
    amount,
  };
}

function interpretMovement(raw, index, currency) {
  const info = {
    direction: null, cardLast4: null, txDate: null, time: null, place: null, merchant: null,
    origAmount: null, origCurrency: null, rate: null, counterpartyIban: null,
  };
  const nameParts = [];
  const messageParts = [];
  const extra = [];
  let merchantColumn = null;
  let last = null;

  for (const line of raw.lines) {
    const { text, folded } = line;
    const trimmed = folded.trimStart();
    const indent = folded.length - trimmed.length;
    const valueAfter = (match) => text.slice(indent + match[0].length);
    let match;

    if ((match = LABEL.card.exec(trimmed))) {
      const number = /^\s*([0-9*xX•.]{6,24})/.exec(valueAfter(match));
      info.cardLast4 = number ? (/(\d{4})$/.exec(number[1])?.[1] ?? null) : null;
      const holder = /dr\S{0,2}ite\S{0,3}\s*:/.exec(folded); // stĺpec, v ktorom začína aj názov obchodníka
      if (holder) merchantColumn = holder.index;
      last = 'card';
    } else if ((match = LABEL.place.exec(trimmed))) {
      Object.assign(info, splitPlaceMerchant(text, indent + match[0].length, merchantColumn));
      last = 'place';
    } else if ((match = LABEL.txDate.exec(trimmed))) {
      const date = /^\s*(\d{2})\.(\d{2})\.(\d{4}|\d{2})\b/.exec(trimmed.slice(match[0].length));
      if (date) info.txDate = isoDate(date[1], date[2], date[3]);
      const time = /(?:^|\s)\S?as\s*:\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(folded);
      if (time) info.time = `${time[1].padStart(2, '0')}:${time[2]}${time[3] ? `:${time[3]}` : ''}`;
      last = 'txDate';
    } else if ((match = LABEL.orig.exec(trimmed))) {
      const orig = AMOUNT_WITH_CURRENCY.exec(trimmed.slice(match[0].length));
      if (orig) {
        info.origAmount = parseAmount(orig[1]);
        info.origCurrency = orig[2].toUpperCase();
      }
      info.rate = readRate(folded) ?? info.rate;
      last = 'orig';
    } else if (LABEL.sent.test(trimmed)) {
      info.direction = 'out';
      last = 'transfer';
    } else if (LABEL.received.test(trimmed)) {
      info.direction = 'in';
      last = 'transfer';
    } else if (LABEL.standing.test(trimmed)) {
      info.direction = 'standing';
      last = 'transfer';
    } else if (LABEL.reference.test(trimmed)) {
      last = 'reference'; // variabilný symbol a pod. sa neukladajú
    } else if ((match = LABEL.amount.exec(trimmed))) {
      const value = AMOUNT_WITH_CURRENCY.exec(trimmed.slice(match[0].length));
      if (value && value[2].toUpperCase() !== currency) {
        const amount = Math.abs(parseAmount(value[1]));
        info.origAmount = raw.amount < 0 ? -amount : amount;
        info.origCurrency = value[2].toUpperCase();
        info.rate = readRate(folded) ?? info.rate;
      }
      last = 'amount';
    } else if (LABEL.bank.test(trimmed)) {
      last = 'bank';
    } else if ((match = LABEL.payee.exec(trimmed) || LABEL.payer.exec(trimmed))) {
      const value = valueAfter(match).trim();
      const account = readAccount(value);
      if (account) info.counterpartyIban = account.iban;
      const name = collapse(account ? value.slice(account.length) : value);
      if (name) nameParts.push(name);
      last = 'party';
    } else if ((match = LABEL.detail.exec(trimmed))) {
      const value = collapse(valueAfter(match));
      if (value) messageParts.push(value);
      last = 'detail';
    } else if (last === 'party' && nameParts.length < 3) {
      nameParts.push(collapse(text));
    } else if (last === 'detail' && messageParts.length < 4) {
      messageParts.push(collapse(text));
    } else if (last === null) {
      extra.push(collapse(text));
    }
  }

  if (!info.counterpartyIban) {
    // Pri prevodoch je účet aj v type pohybu: „Platba 1100/000000-1234567890“ (banka/predčíslie-číslo).
    const account = /(\d{4})\/(?:(\d{1,6})-)?(\d{2,10})\b/.exec(raw.typeRaw);
    if (account) info.counterpartyIban = slovakIban(account[1], account[2], account[3]);
  }

  const kind = detectKind(fold(raw.typeRaw), raw.amount, info);
  let message = messageParts.length ? collapse(messageParts.join(' ')) : null;
  if (!message && kind === 'fee' && extra.length) {
    message = collapse(extra[0].replace(/\s*\.{3,}.*$/, '')) || null;
  }

  return {
    index,
    raw: raw.rawLines, // len v pamäti – z nich sa počíta odtlačok platby, neukladajú sa
    pages: raw.pages,
    processedDate: raw.processedDate,
    settledDate: raw.settledDate,
    date: info.txDate || raw.processedDate,
    amount: raw.amount,
    kind,
    typeText: cleanTypeText(raw.typeRaw),
    time: info.time,
    cardLast4: info.cardLast4,
    place: info.place,
    merchant: info.merchant,
    origAmount: info.origAmount,
    origCurrency: info.origCurrency,
    rate: info.rate,
    counterpartyIban: info.counterpartyIban,
    counterpartyName: nameParts.length ? collapse(nameParts.join(' ')) : null,
    message,
  };
}

/**
 * „Miesto platby:  Topolcany   Tesco  Topolcany“ → miesto „Topolcany“, obchodník „Tesco Topolcany“.
 * Obchodník začína v rovnakom stĺpci ako „Držiteľ:“ v riadku nad ním. Ak to nesedí, rozdelí sa
 * podľa medzery z aspoň dvoch znakov, prípadne podľa pevnej šírky miesta (13 znakov).
 */
function splitPlaceMerchant(text, labelEnd, merchantColumn) {
  const offset = text.slice(labelEnd).search(/\S/);
  if (offset < 0) return { place: null, merchant: null };
  const start = labelEnd + offset;
  const value = text.slice(start).replace(/\s+$/, '');
  if (merchantColumn !== null) {
    if (start >= merchantColumn - 2) return { place: null, merchant: collapse(value) };
    if (text.slice(merchantColumn - 2, merchantColumn) === '  ' && /\S/.test(text[merchantColumn] || '')) {
      return { place: collapse(text.slice(start, merchantColumn)) || null, merchant: collapse(text.slice(merchantColumn)) || null };
    }
  }
  const gap = /^(\S.*?)\s{2,}(\S.*)$/.exec(value);
  if (gap && gap[1].length <= 14) return { place: collapse(gap[1]), merchant: collapse(gap[2]) };
  if (value.length > 14 && value[13] === ' ') return { place: collapse(value.slice(0, 13)), merchant: collapse(value.slice(14)) };
  return { place: null, merchant: collapse(value) };
}

function readAccount(value) {
  const iban = /^([A-Z]{2}\d{2}[A-Z0-9]{8,30})(?=\s|$)/i.exec(value);
  if (iban) return { iban: normalizeIban(iban[1]), length: iban[0].length };
  const domestic = /^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})(?=\s|$)/.exec(value);
  if (domestic) return { iban: slovakIban(domestic[3], domestic[1], domestic[2]), length: domestic[0].length };
  return null;
}

function readRate(folded) {
  const rate = /\bkurz\s*:\s*(\d+(?:[.,]\d+)?)/.exec(folded);
  return rate ? Number(rate[1].replace(',', '.')) : null;
}

function detectKind(type, amount, info) {
  if (/bankomat/.test(type)) return 'atm';
  if (/\bn\S{0,2}kup\b|\bpos\b|e-?comm/.test(type)) return 'card';
  if (/^tpp\b|trval/.test(type) || info.direction === 'standing') return amount < 0 ? 'standing_order' : 'transfer_in';
  if (/poplatok/.test(type)) return 'fee';
  if (/^platba\b|prevod|inkaso|sipo/.test(type) || info.direction || info.counterpartyIban) {
    return amount < 0 ? 'transfer_out' : 'transfer_in';
  }
  if (info.cardLast4) return 'card';
  return 'other';
}

/** Typ pohybu bez čísel účtov: „Platba 1100/000000-1234567890“ → „Platba“. */
function cleanTypeText(raw) {
  return collapse(String(raw)
    .replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{8,30}\b/gi, ' ')
    .replace(/\b\d{4}\/(?:\d{1,6}-)?\d{2,10}\b/g, ' ')
    .replace(/\b(?:\d{1,6}-)?\d{6,10}\/\d{4}\b/g, ' '));
}

// Niektoré PDF majú stredoeurópske znaky uložené v kódovaní Windows-1250, ktoré sa prečíta
// ako západoeurópske (napr. „zúèt.“ namiesto „zúčt.“). Ak to appka spozná, znaky opraví.
const CP1250_FIX = {
  '¼': 'Ľ', '¾': 'ľ', 'À': 'Ŕ', 'Å': 'Ĺ', 'È': 'Č', 'Ï': 'Ď', 'Ò': 'Ň',
  'à': 'ŕ', 'å': 'ĺ', 'è': 'č', 'ï': 'ď', 'ò': 'ň', '\u008d': 'Ť', '\u009d': 'ť',
};

function repairEncoding(pages) {
  const sample = pages.flat().join('\n');
  if (!/z[uú]èt\.|Èísl|ite¾/.test(sample)) return pages;
  return pages.map((lines) => lines.map((line) => line.replace(/[¼¾ÀÅÈÏÒàåèïò\u008d\u009d]/g, (ch) => CP1250_FIX[ch])));
}
