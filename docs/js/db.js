// Úložisko dát priamo v zariadení (IndexedDB). Nič sa neposiela von.
//
// Databáza má verzie. Keď nová verzia appky potrebuje inú štruktúru dát, na KONIEC poľa
// MIGRATIONS sa pridá nová migrácia, ktorá existujúce dáta bezpečne prenesie.
// Existujúce migrácie sa NIKDY nemenia. Celá migrácia beží v jednej transakcii:
// ak by zlyhala, prehliadač všetky jej zmeny zahodí a dáta zostanú v pôvodnej verzii.

import { DEFAULT_CATEGORIES } from './defaults.js';

export const DB_NAME = 'financny-analytik';

export const MIGRATIONS = [
  // Verzia 1 – základ appky.
  function createVersion1(db, tx) {
    // Stav appky a nastavenia (kľúč → hodnota), napr. dátum poslednej zálohy.
    db.createObjectStore('meta', { keyPath: 'key' });

    // Kategórie: { id, name, emoji, kind: 'expense' | 'income' | 'transfer', order, builtIn }
    const categories = db.createObjectStore('categories', { keyPath: 'id' });

    // Platby: { id (odtlačok pohybu), date, month, amount (centy), currency, kind,
    //           merchant, categoryId, importId, ... }
    const transactions = db.createObjectStore('transactions', { keyPath: 'id' });
    transactions.createIndex('month', 'month');
    transactions.createIndex('date', 'date');
    transactions.createIndex('importId', 'importId');

    // História importov výpisov (obdobie, počty, výsledok kontroly so súčtom SPOLU).
    db.createObjectStore('imports', { keyPath: 'id' });

    // Pravidlá triedenia vytvorené používateľom (predvolené pravidlá sú priamo v kóde).
    const rules = db.createObjectStore('rules', { keyPath: 'id' });
    rules.createIndex('categoryId', 'categoryId');

    // Vlastné účty: len posledné 4 číslice a odtlačok IBAN-u na porovnávanie.
    db.createObjectStore('accounts', { keyPath: 'id' });

    const now = new Date().toISOString();
    DEFAULT_CATEGORIES.forEach((category, order) => {
      categories.put({ ...category, order, builtIn: true, createdAt: now, updatedAt: now });
    });
    tx.objectStore('meta').put({ key: 'createdAt', value: now });
  },

  // Verzia 2 (plán): rozpočty ('budgets'), sporiace ciele ('goals') a pravidelné platby
  // ('recurring') pribudnú ako nové časti databázy – existujúce dáta zostanú bez zmeny.
];

export const DB_VERSION = MIGRATIONS.length;

/** Otvorí databázu a podľa potreby spustí chýbajúce migrácie. */
export function openDatabase({ name = DB_NAME, migrations = MIGRATIONS, indexedDB = globalThis.indexedDB } = {}) {
  return new Promise((resolve, reject) => {
    if (!indexedDB) {
      reject(new Error('Tento prehliadač nepodporuje ukladanie dát v zariadení (IndexedDB).'));
      return;
    }
    let migrationError = null;
    const request = indexedDB.open(name, migrations.length);

    request.onupgradeneeded = (event) => {
      const db = request.result;
      const tx = request.transaction;
      try {
        for (let version = event.oldVersion; version < migrations.length; version += 1) {
          migrations[version](db, tx, { oldVersion: event.oldVersion });
        }
      } catch (err) {
        migrationError = err;
        tx.abort(); // zahodí všetky zmeny – dáta zostanú v pôvodnej verzii
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      if (migrationError) reject(migrationError);
      else if (request.error?.name === 'VersionError') {
        reject(new Error('Dáta pochádzajú z novšej verzie appky. Zatvor appku a otvor ju znova.'));
      } else reject(request.error);
    };
    request.onblocked = () => {
      // Iná otvorená karta s appkou drží starú verziu databázy – počkáme, kým ju uvoľní.
    };
  });
}

/** Jednoduché rozhranie nad IndexedDB s automatickým obnovením spojenia (iOS ho občas zavrie). */
export class Database {
  constructor(options = {}) {
    this.options = options;
    this.connectionPromise = null;
  }

  connection() {
    if (!this.connectionPromise) {
      this.connectionPromise = openDatabase(this.options).then(
        (db) => {
          db.onversionchange = () => {
            db.close();
            this.connectionPromise = null;
          };
          db.onclose = () => {
            this.connectionPromise = null;
          };
          return db;
        },
        (err) => {
          this.connectionPromise = null;
          throw err;
        },
      );
    }
    return this.connectionPromise;
  }

  async ready() {
    await this.connection();
    return this;
  }

  async close() {
    const pending = this.connectionPromise;
    this.connectionPromise = null;
    const db = pending ? await pending.catch(() => null) : null;
    db?.close();
  }

  /** Spustí prácu v jednej transakcii. `work(tx)` môže vrátiť Promise s výsledkom. */
  async run(storeNames, mode, work) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const db = await this.connection();
        const tx = db.transaction(storeNames, mode);
        const done = transactionDone(tx);
        let result;
        try {
          result = Promise.resolve(work(tx));
        } catch (err) {
          // Chyba uprostred práce: transakcia sa zruší, takže sa neuloží nič z toho, čo už stihla urobiť.
          done.catch(() => {});
          try {
            tx.abort();
          } catch { /* transakcia už skončila */ }
          throw err;
        }
        result.catch(() => {}); // chybu ohlási transakcia
        await done;
        return await result;
      } catch (err) {
        if (attempt < 2 && isLostConnection(err)) {
          this.connectionPromise = null;
          continue;
        }
        throw err;
      }
    }
  }

  get(store, key) {
    return this.run(store, 'readonly', (tx) => requestResult(tx.objectStore(store).get(key)));
  }

  getAll(store) {
    return this.run(store, 'readonly', (tx) => requestResult(tx.objectStore(store).getAll()));
  }

  getAllKeys(store) {
    return this.run(store, 'readonly', (tx) => requestResult(tx.objectStore(store).getAllKeys()));
  }

  getAllFromIndex(store, index, query) {
    return this.run(store, 'readonly', (tx) => requestResult(tx.objectStore(store).index(index).getAll(query)));
  }

  count(store) {
    return this.run(store, 'readonly', (tx) => requestResult(tx.objectStore(store).count()));
  }

  put(store, value) {
    return this.run(store, 'readwrite', (tx) => {
      tx.objectStore(store).put(value);
    });
  }

  putMany(store, values) {
    return this.run(store, 'readwrite', (tx) => {
      const objectStore = tx.objectStore(store);
      for (const value of values) objectStore.put(value);
    });
  }

  delete(store, key) {
    return this.run(store, 'readwrite', (tx) => {
      tx.objectStore(store).delete(key);
    });
  }

  async getMeta(key, fallback = undefined) {
    const entry = await this.get('meta', key);
    return entry === undefined ? fallback : entry.value;
  }

  setMeta(key, value) {
    return this.put('meta', { key, value });
  }
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new DOMException('Transakcia bola prerušená.', 'AbortError'));
  });
}

function isLostConnection(err) {
  return Boolean(err) && (err.name === 'InvalidStateError' || err.name === 'UnknownError' || /connection/i.test(err.message || ''));
}
