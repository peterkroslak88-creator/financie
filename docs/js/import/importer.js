// Uloženie rozobraného výpisu do appky.
// Každá platba dostane odtlačok (id) z textu pohybu vo výpise, takže pri opakovanom importe
// rovnakého obdobia appka spozná platby, ktoré už má, a preskočí ich.
// Ukladá sa len to, čo appka potrebuje: z čísel účtov a kariet len posledné 4 číslice
// a odtlačok, nikdy meno držiteľa karty, adresa ani variabilný symbol.

import { sha256Hex, keyedHash, getHashSalt, randomId } from '../hash.js';
import { loadCategorizer } from '../categories.js';
import { fold, collapse } from './text.js';
import { lastFour } from './iban.js';

const SOURCE = 'tatra-pdf';

/** Pripraví záznamy na uloženie a zistí, ktoré platby už v appke sú. Nič ešte neukladá. */
export async function prepareImport(db, statement, { now = new Date() } = {}) {
  const salt = await getHashSalt(db);
  const accountSource = statement.account.iban
    || (statement.account.number ? `cislo:${statement.account.number}` : 'neznamy-ucet');
  const accountId = await keyedHash(salt, 'ucet', accountSource);
  const importedAt = now.toISOString();
  const importId = randomId('import');

  const occurrences = new Map();
  const records = [];
  for (const movement of statement.movements) {
    // Odtlačok z textu pohybu. Ak sú vo výpise dva úplne rovnaké pohyby, rozlíši ich poradie.
    const canonical = [SOURCE, accountSource, ...movement.raw.map((line) => collapse(fold(line)))].join('\n');
    const occurrence = (occurrences.get(canonical) || 0) + 1;
    occurrences.set(canonical, occurrence);
    const id = `tx_${(await sha256Hex(occurrence > 1 ? `${canonical}\n#${occurrence}` : canonical)).slice(0, 40)}`;

    records.push({
      id,
      importId,
      accountId,
      source: SOURCE,
      order: movement.index,
      date: movement.date,
      month: movement.date.slice(0, 7),
      processedDate: movement.processedDate,
      settledDate: movement.settledDate,
      amount: movement.amount,
      currency: statement.currency,
      origAmount: movement.origAmount,
      origCurrency: movement.origCurrency,
      rate: movement.rate,
      kind: movement.kind,
      typeText: movement.typeText,
      merchant: movement.merchant,
      place: movement.place,
      cardLast4: movement.cardLast4,
      time: movement.time,
      counterpartyName: movement.counterpartyName,
      counterpartyIbanLast4: movement.counterpartyIban ? lastFour(movement.counterpartyIban) : null,
      counterpartyKey: movement.counterpartyIban ? await keyedHash(salt, 'iban', movement.counterpartyIban) : null,
      message: movement.message,
      categoryId: null,
      categorySource: null,
      ruleId: null,
      importedAt,
    });
  }

  // Zaradenie do kategórií podľa tvojich a vstavaných pravidiel.
  const categorize = await loadCategorizer(db);
  for (const record of records) Object.assign(record, categorize(record));

  const existing = new Set(await db.getAllKeys('transactions'));
  const newRecords = records.filter((record) => !existing.has(record.id));
  const duplicates = records.length - newRecords.length;

  const previousAccount = await db.get('accounts', accountId);
  const account = {
    createdAt: importedAt,
    ...previousAccount,
    id: accountId,
    bank: 'Tatra banka',
    type: statement.account.type || previousAccount?.type || 'Účet',
    last4: lastFour(statement.account.iban || statement.account.number || '') || previousAccount?.last4 || null,
    currency: statement.currency,
    updatedAt: importedAt,
  };

  const importRecord = {
    id: importId,
    source: SOURCE,
    accountId,
    accountLast4: account.last4,
    statementNumber: statement.statementNumber,
    statementDate: statement.statementDate,
    periodFrom: statement.periodFrom,
    periodTo: statement.periodTo,
    currency: statement.currency,
    openingBalance: statement.openingBalance,
    closingBalance: statement.closingBalance,
    summary: statement.summary,
    parsed: statement.check.parsed,
    checkStatus: statement.check.status,
    movementCount: records.length,
    added: newRecords.length,
    duplicates,
    importedAt,
  };

  return { importRecord, account, newRecords, duplicates, total: records.length };
}

/** Uloží nové platby, záznam o importe a účet – všetko naraz (alebo nič). */
export async function saveImport(db, prepared) {
  if (!prepared.newRecords.length) return null; // všetko už v appke je
  await db.run(['transactions', 'imports', 'accounts'], 'readwrite', (tx) => {
    const transactions = tx.objectStore('transactions');
    for (const record of prepared.newRecords) transactions.put(record);
    tx.objectStore('imports').put(prepared.importRecord);
    tx.objectStore('accounts').put(prepared.account);
  });
  return prepared.importRecord;
}

/** Odstráni import a všetky jeho platby. Vráti počet odstránených platieb. */
export function deleteImport(db, importId) {
  return db.run(['transactions', 'imports'], 'readwrite', (tx) => new Promise((resolve, reject) => {
    const transactions = tx.objectStore('transactions');
    const request = transactions.index('importId').getAllKeys(importId);
    request.onsuccess = () => {
      for (const key of request.result) transactions.delete(key);
      tx.objectStore('imports').delete(importId);
      resolve(request.result.length);
    };
    request.onerror = () => reject(request.error);
  }));
}
