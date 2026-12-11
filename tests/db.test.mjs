// Testy databázy: verzie, migrácie a to, že sa pri aktualizácii appky nestratia dáta.
import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Database, MIGRATIONS, DB_VERSION } from '../docs/js/db.js';
import { DEFAULT_CATEGORIES } from '../docs/js/defaults.js';

let counter = 0;
const freshName = () => `test-${process.pid}-${(counter += 1)}`;

test('nová databáza má všetky časti a 21 predvolených kategórií v správnom poradí', async () => {
  const db = new Database({ name: freshName() });
  const raw = await db.connection();
  assert.equal(raw.version, DB_VERSION);
  for (const store of ['meta', 'categories', 'transactions', 'imports', 'rules', 'accounts']) {
    assert.ok(raw.objectStoreNames.contains(store), `chýba časť ${store}`);
  }
  const categories = (await db.getAll('categories')).sort((a, b) => a.order - b.order);
  assert.deepEqual(
    categories.map((c) => c.name),
    [
      'Potraviny', 'Jedlo mimo domu', 'Drogéria', 'Bývanie a energie', 'Doprava a palivo', 'Parkovanie', 'Taxi',
      'Telefón a internet', 'Zdravie a lekáreň', 'Oblečenie a obuv', 'Elektronika a e-shopy', 'Zábava a predplatné',
      'Šport a fitness', 'Darčeky a prevody rodine', 'Splátky', 'Poplatky banke', 'Pošta', 'Výber hotovosti', 'Príjem',
      'Prevody medzi vlastnými účtami', 'Ostatné',
    ],
  );
  assert.equal(categories.find((c) => c.id === 'prijem').kind, 'income');
  assert.equal(categories.find((c) => c.id === 'vlastne-ucty').kind, 'transfer');
  assert.ok(await db.getMeta('createdAt'));
  await db.close();
});

test('pri aktualizácii databázy na novú verziu sa dáta nestratia', async () => {
  const name = freshName();
  const v1 = new Database({ name });
  await v1.put('transactions', { id: 't1', date: '2026-11-02', month: '2026-11', amount: -1340, categoryId: 'posta' });
  await v1.put('categories', { id: 'c-moja', name: 'Moja kategória', emoji: '⭐', kind: 'expense', order: 99, builtIn: false });
  await v1.put('categories', { ...(await v1.get('categories', 'taxi')), name: 'Taxík' }); // premenovaná
  await v1.setMeta('lastBackupAt', '2026-12-01T10:00:00.000Z');
  await v1.close();

  // Simulácia budúcej verzie 2: nová časť pre rozpočty + úprava existujúcich platieb.
  const withVersion2 = [
    ...MIGRATIONS,
    (db, tx) => {
      db.createObjectStore('budgets', { keyPath: 'id' });
      tx.objectStore('transactions').openCursor().onsuccess = (event) => {
        const cursor = event.target.result;
        if (!cursor) return;
        cursor.update({ ...cursor.value, note: '' });
        cursor.continue();
      };
    },
  ];
  const v2 = new Database({ name, migrations: withVersion2 });
  const raw = await v2.connection();
  assert.equal(raw.version, DB_VERSION + 1);
  assert.ok(raw.objectStoreNames.contains('budgets'));

  const t1 = await v2.get('transactions', 't1');
  assert.equal(t1.amount, -1340);
  assert.equal(t1.categoryId, 'posta');
  assert.equal(t1.note, '');
  assert.equal((await v2.get('categories', 'c-moja')).name, 'Moja kategória');
  assert.equal((await v2.get('categories', 'taxi')).name, 'Taxík', 'premenovanie zostalo');
  assert.equal((await v2.getAll('categories')).length, DEFAULT_CATEGORIES.length + 1, 'predvolené kategórie sa nepridali druhýkrát');
  assert.equal(await v2.getMeta('lastBackupAt'), '2026-12-01T10:00:00.000Z');
  await v2.close();
});

test('ak nová migrácia zlyhá, dáta zostanú nedotknuté v pôvodnej verzii', async () => {
  const name = freshName();
  const v1 = new Database({ name });
  await v1.put('transactions', { id: 't1', date: '2026-11-03', month: '2026-11', amount: -500 });
  await v1.close();

  const broken = new Database({
    name,
    migrations: [
      ...MIGRATIONS,
      (db) => {
        db.createObjectStore('budgets', { keyPath: 'id' });
        throw new Error('chyba v migrácii');
      },
    ],
  });
  await assert.rejects(broken.connection(), /chyba v migrácii/);

  const again = new Database({ name });
  const raw = await again.connection();
  assert.equal(raw.version, DB_VERSION);
  assert.ok(!raw.objectStoreNames.contains('budgets'));
  assert.equal((await again.get('transactions', 't1')).amount, -500);
  await again.close();
});

test('ak práca v transakcii zlyhá uprostred, neuloží sa nič z nej', async () => {
  const db = new Database({ name: freshName() });
  await db.put('transactions', { id: 'stara', date: '2026-11-01', month: '2026-11', amount: -100 });
  await assert.rejects(
    db.run(['transactions'], 'readwrite', (tx) => {
      const store = tx.objectStore('transactions');
      store.clear();
      store.put({ id: 'nova', date: '2026-11-02', month: '2026-11', amount: -200 });
      throw new Error('chyba uprostred práce');
    }),
    /chyba uprostred práce/,
  );
  assert.deepEqual((await db.getAll('transactions')).map((t) => t.id), ['stara']);
  await db.close();
});

test('základné operácie: uloženie, čítanie, počet, mazanie a nastavenia', async () => {
  const db = new Database({ name: freshName() });
  await db.putMany('transactions', [
    { id: 'a', date: '2026-11-02', month: '2026-11', amount: -50 },
    { id: 'b', date: '2026-10-30', month: '2026-10', amount: -1340 },
  ]);
  assert.equal(await db.count('transactions'), 2);
  assert.deepEqual((await db.getAllFromIndex('transactions', 'month', '2026-11')).map((t) => t.id), ['a']);
  await db.delete('transactions', 'a');
  assert.equal(await db.count('transactions'), 1);
  assert.equal(await db.getMeta('nic', 'predvolené'), 'predvolené');
  await db.setMeta('lastBackupAt', null);
  assert.equal(await db.getMeta('lastBackupAt', 'x'), null);
  await db.close();
});
