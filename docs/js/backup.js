// Záloha a obnova: všetky dáta appky v jednom súbore (JSON) a ich návrat späť. Bez DOM –
// súbor vytvára, ukladá a vyberá backup-flow.js.
//
// Záloha nie je zaheslovaná (tak to chce používateľ). Obsahuje však len to, čo je v databáze:
// z účtov a kariet len posledné 4 číslice a odtlačky, žiadne meno, adresu ani číslo klienta.
// Časti databázy sa berú tak, ako sú v nej – keď vo verzii 2 pribudnú napr. rozpočty, záloha ich
// bude obsahovať sama a staršia záloha sa dá obnoviť aj do novšej appky.

import { DB_VERSION } from './db.js';
import { defaultCategoryRecords } from './defaults.js';
import { CATEGORY_KINDS } from './categories.js';
import { todayIso } from './format.js';

export const BACKUP_APP = 'financny-analytik';
export const BACKUP_FORMAT = 1;
/** Pripomienka zálohy, keď je posledná záloha staršia ako toľko dní (alebo žiadna nie je). */
export const BACKUP_REMINDER_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Kľúče v časti „meta“, ktoré patria tomuto zariadeniu: do zálohy sa nedávajú a obnova ich nemení.
export const DEVICE_META_KEYS = ['createdAt', 'persistFirstRequestedAt', 'persistLastResult', 'lastBackupAt'];

// Časti, ktoré musí mať každá záloha (verzia 1). Kľúč záznamov je `key` v „meta“, inde `id`.
const REQUIRED_STORES = ['meta', 'categories', 'transactions', 'imports', 'rules', 'accounts'];

// Úprava staršej zálohy na novšiu verziu databázy: kľúč = verzia, na ktorú sa záloha zdvihne,
// hodnota = funkcia (data) => void, ktorá upraví záznamy rovnako ako migrácia v db.js.
// Keď nová migrácia mení existujúce záznamy, tú istú zmenu treba doplniť sem. Nové prázdne
// časti (napr. rozpočty) úpravu nepotrebujú – po obnove staršej zálohy zostanú prázdne.
export const BACKUP_UPGRADES = {};

export class BackupError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'BackupError';
    this.code = code;
  }
}

/** Názov súboru zálohy s dnešným dátumom, napr. "financie-zaloha-2026-12-11.json". */
export function backupFileName(now = new Date()) {
  return `financie-zaloha-${todayIso(now)}.json`;
}

/** Prečíta všetky dáta naraz (v jednej transakcii, aby záloha nezachytila polovicu zmeny). */
export async function createBackup(db, { now = new Date(), appVersion = '' } = {}) {
  const connection = await db.connection();
  const storeNames = Array.from(connection.objectStoreNames);
  const contents = await db.run(storeNames, 'readonly', (tx) => Promise.all(
    storeNames.map((name) => requestResult(tx.objectStore(name).getAll())),
  ));
  const data = {};
  storeNames.forEach((name, index) => {
    data[name] = contents[index];
  });
  data.meta = data.meta.filter((entry) => !DEVICE_META_KEYS.includes(entry.key));
  return {
    app: BACKUP_APP,
    format: BACKUP_FORMAT,
    dbVersion: connection.version,
    appVersion,
    createdAt: now.toISOString(),
    data,
  };
}

export function serializeBackup(backup) {
  return `${JSON.stringify(backup, null, 2)}\n`;
}

/** Základný prehľad o záznamoch zálohy (na potvrdenie pred obnovou). */
export function backupSummary(data) {
  const dates = data.transactions.map((tx) => tx.date).sort();
  return {
    transactions: data.transactions.length,
    imports: data.imports.length,
    rules: data.rules.length,
    categories: data.categories.length,
    firstDate: dates[0] || null,
    lastDate: dates[dates.length - 1] || null,
  };
}

/**
 * Prečíta a skontroluje súbor zálohy. Vráti { createdAt, appVersion, dbVersion, data, summary }
 * alebo vyhodí BackupError so zrozumiteľným vysvetlením. Nič neukladá.
 */
export function parseBackup(text, { currentDbVersion = DB_VERSION } = {}) {
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new BackupError('unreadable', 'Súbor sa nedá prečítať. Vyber súbor zálohy, ktorý vytvorila táto appka (financie-zaloha-….json).');
  }
  if (!isPlainObject(backup) || backup.app !== BACKUP_APP) {
    throw new BackupError('not-backup', 'Toto nie je záloha z appky Finančný analytik. Vyber súbor financie-zaloha-….json.');
  }
  if (!Number.isInteger(backup.format) || backup.format < 1 || !Number.isInteger(backup.dbVersion) || backup.dbVersion < 1) {
    throw damaged('chýba verzia zálohy');
  }
  if (backup.format > BACKUP_FORMAT || backup.dbVersion > currentDbVersion) {
    throw new BackupError('newer', 'Záloha je z novšej verzie appky. Najprv appku aktualizuj a potom zálohu obnov.');
  }
  const createdAt = typeof backup.createdAt === 'string' && !Number.isNaN(Date.parse(backup.createdAt)) ? backup.createdAt : null;
  if (!createdAt) throw damaged('chýba dátum zálohy');
  if (!isPlainObject(backup.data)) throw damaged('chýbajú dáta');

  const data = {};
  for (const [name, records] of Object.entries(backup.data)) {
    if (!Array.isArray(records)) throw damaged(`časť ${name} nie je zoznam`);
    data[name] = records;
  }
  for (const name of REQUIRED_STORES) {
    if (!data[name]) throw damaged(`chýba časť ${name}`);
  }
  for (let version = backup.dbVersion + 1; version <= currentDbVersion; version += 1) {
    BACKUP_UPGRADES[version]?.(data);
  }

  for (const [name, records] of Object.entries(data)) {
    const keyPath = name === 'meta' ? 'key' : 'id';
    records.forEach((record, index) => {
      if (!isPlainObject(record) || typeof record[keyPath] !== 'string' || !record[keyPath]) {
        throw damaged(`${name}: záznam č. ${index + 1} nemá ${keyPath}`);
      }
    });
  }
  data.transactions.forEach((tx, index) => {
    if (!Number.isInteger(tx.amount) || !ISO_DATE.test(String(tx.date))) {
      throw damaged(`platba č. ${index + 1} má nesprávnu sumu alebo dátum`);
    }
    tx.month = tx.date.slice(0, 7);
  });
  data.categories.forEach((category, index) => {
    if (typeof category.name !== 'string' || !CATEGORY_KINDS.includes(category.kind)) {
      throw damaged(`kategória č. ${index + 1} nemá názov alebo druh`);
    }
  });

  // Odkazy na kategóriu, ktorá v zálohe nie je (napr. ručne upravený súbor): platba bude nezaradená,
  // pravidlo sa vynechá – rovnako, ako keby sa kategória v appke odstránila.
  const categoryIds = new Set(data.categories.map((category) => category.id));
  data.transactions = data.transactions.map((tx) => (
    tx.categoryId == null || categoryIds.has(tx.categoryId) ? tx : { ...tx, categoryId: null, categorySource: null, ruleId: null }
  ));
  data.rules = data.rules.filter((rule) => categoryIds.has(rule.categoryId));

  return {
    createdAt,
    appVersion: typeof backup.appVersion === 'string' ? backup.appVersion : '',
    dbVersion: backup.dbVersion,
    data,
    summary: backupSummary(data),
  };
}

/**
 * Nahradí všetky dáta v appke dátami zo zálohy (z parseBackup). Beží v jednej transakcii:
 * keby sa čokoľvek nepodarilo, v appke zostanú pôvodné dáta bez zmeny.
 */
export async function restoreBackup(db, backup) {
  const connection = await db.connection();
  const storeNames = Array.from(connection.objectStoreNames);
  const deviceMeta = (await db.getAll('meta'))
    .filter((entry) => DEVICE_META_KEYS.includes(entry.key) && entry.key !== 'lastBackupAt');
  const meta = [
    ...backup.data.meta.filter((entry) => !DEVICE_META_KEYS.includes(entry.key)),
    ...deviceMeta,
    // Dáta v appke sú teraz rovnaké ako v zálohe.
    { key: 'lastBackupAt', value: backup.createdAt },
  ];
  await db.run(storeNames, 'readwrite', (tx) => {
    for (const name of storeNames) {
      const store = tx.objectStore(name);
      store.clear();
      for (const record of name === 'meta' ? meta : backup.data[name] || []) store.put(record);
    }
  });
}

/** Vymaže všetky dáta a vráti appku do stavu po prvom spustení (s predvolenými kategóriami). */
export async function wipeAllData(db, { now = new Date() } = {}) {
  const connection = await db.connection();
  const storeNames = Array.from(connection.objectStoreNames);
  const nowIso = now.toISOString();
  await db.run(storeNames, 'readwrite', (tx) => {
    for (const name of storeNames) tx.objectStore(name).clear();
    const categories = tx.objectStore('categories');
    for (const category of defaultCategoryRecords(nowIso)) categories.put(category);
    tx.objectStore('meta').put({ key: 'createdAt', value: nowIso });
  });
}

export function markBackedUp(db, now = new Date()) {
  return db.setMeta('lastBackupAt', now.toISOString());
}

/**
 * Treba pripomenúť zálohu? null = netreba; { kind: 'never' } = žiadna záloha;
 * { kind: 'old', days } = posledná záloha je staršia ako BACKUP_REMINDER_DAYS dní.
 */
export function backupReminder({ lastBackupAt, hasData, now = new Date() }) {
  if (!hasData) return null;
  const last = lastBackupAt ? new Date(lastBackupAt) : null;
  if (!last || Number.isNaN(last.getTime())) return { kind: 'never' };
  const days = Math.floor((now.getTime() - last.getTime()) / DAY_MS);
  return days > BACKUP_REMINDER_DAYS ? { kind: 'old', days } : null;
}

function damaged(detail) {
  return new BackupError('damaged', `Záloha je poškodená alebo neúplná (${detail}). Skús inú zálohu.`);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
