// Kategórie, tvoje pravidlá a zaradenie platieb – všetko sa ukladá len v zariadení.
import { createCategorizer, CATEGORIZER_VERSION } from './categorize.js';
import { randomId } from './hash.js';
import { fold } from './import/text.js';

export const CATEGORY_KINDS = ['expense', 'income', 'transfer'];
export const NAME_MAX = 40;
export const DEFAULT_EMOJI = '🏷️';

export class CategoryError extends Error {}

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.name).localeCompare(String(b.name), 'sk');

export async function loadCategories(db) {
  return (await db.getAll('categories')).sort(byOrder);
}

export async function loadCategorizer(db) {
  const [rules, categories] = await Promise.all([db.getAll('rules'), db.getAll('categories')]);
  return createCategorizer({ rules, categories });
}

function sameAssignment(tx, next) {
  return (tx.categoryId ?? null) === next.categoryId
    && (tx.categorySource ?? null) === next.categorySource
    && (tx.ruleId ?? null) === next.ruleId;
}

/** Znova roztriedi všetky platby okrem ručne zaradených. Vráti počet platieb, ktoré sa zmenili. */
export async function recategorizeAll(db) {
  const [categorize, transactions] = await Promise.all([loadCategorizer(db), db.getAll('transactions')]);
  const changed = [];
  for (const tx of transactions) {
    if (tx.categorySource === 'manual') continue;
    const next = categorize(tx);
    if (!sameAssignment(tx, next)) changed.push({ ...tx, ...next });
  }
  if (changed.length) await db.putMany('transactions', changed);
  return changed.length;
}

/** Po aktualizácii vstavaných pravidiel (alebo pri prvom spustení tejto verzie) platby znova roztriedi. */
export async function ensureCategorized(db) {
  if ((await db.getMeta('categorizerVersion')) === CATEGORIZER_VERSION) return 0;
  const changed = await recategorizeAll(db);
  await db.setMeta('categorizerVersion', CATEGORIZER_VERSION);
  return changed;
}

/** Ručná zmena kategórie jednej platby – appka ju potom sama nikdy nezmení. */
export async function setManualCategory(db, txId, categoryId) {
  const tx = await db.get('transactions', txId);
  if (!tx) return null;
  const updated = { ...tx, categoryId, categorySource: 'manual', ruleId: null };
  await db.put('transactions', updated);
  return updated;
}

function sameTarget(rule, input) {
  if (rule.type !== input.type) return false;
  if (rule.type === 'merchant') return rule.pattern === input.pattern;
  return input.key ? rule.key === input.key : !rule.key && rule.name === input.name;
}

/** Uloží pravidlo. Ak už pravidlo pre rovnakého obchodníka alebo účet existuje, len mu zmení kategóriu. */
export async function saveRule(db, input, { now = new Date() } = {}) {
  const stamp = now.toISOString();
  const existing = (await db.getAll('rules')).find((rule) => sameTarget(rule, input));
  const rule = existing
    ? { ...existing, categoryId: input.categoryId, label: input.label || existing.label, updatedAt: stamp }
    : {
      id: randomId('rule'),
      type: input.type,
      pattern: input.type === 'merchant' ? input.pattern : null,
      key: input.type === 'counterparty' ? input.key || null : null,
      name: input.type === 'counterparty' && !input.key ? input.name || null : null,
      label: input.label || input.pattern || '',
      ibanLast4: input.ibanLast4 || null,
      categoryId: input.categoryId,
      createdAt: stamp,
      updatedAt: stamp,
    };
  await db.put('rules', rule);
  return rule;
}

/**
 * „Zapamätať“: vytvorí pravidlo z platby a podľa neho zaradí aj ostatné platby (okrem ručne zaradených).
 * Vráti pravidlo a počet platieb, ktoré teraz zaraďuje.
 */
export async function rememberCategory(db, txId, proposal, categoryId, { now = new Date() } = {}) {
  const rule = await saveRule(db, { ...proposal, categoryId }, { now });
  const tx = await db.get('transactions', txId);
  if (tx?.categorySource === 'manual') await db.put('transactions', { ...tx, categorySource: null, ruleId: null });
  await recategorizeAll(db);
  const after = await db.get('transactions', txId);
  if (after && after.categoryId !== categoryId) {
    // Pravidlo na túto platbu nesedí (napr. iný text) – platba aspoň dostane zvolenú kategóriu.
    await db.put('transactions', { ...after, categoryId, categorySource: 'manual', ruleId: null });
  }
  const covered = (await db.getAll('transactions')).filter((item) => item.ruleId === rule.id).length;
  return { rule, covered };
}

export async function updateRuleCategory(db, ruleId, categoryId, { now = new Date() } = {}) {
  const rule = await db.get('rules', ruleId);
  if (!rule) return null;
  const updated = { ...rule, categoryId, updatedAt: now.toISOString() };
  await db.put('rules', updated);
  await recategorizeAll(db);
  return updated;
}

/** Odstráni pravidlo; jeho platby appka roztriedi znova (vstavanými pravidlami, inak zostanú nezaradené). */
export async function deleteRule(db, ruleId) {
  await db.delete('rules', ruleId);
  return recategorizeAll(db);
}

// ---------- Kategórie: pridať, upraviť, odstrániť ----------

/** Prvý znak (aj zložený emoji, napr. 👨‍👩‍👧). */
export function firstGrapheme(text) {
  const value = String(text ?? '').trim();
  if (!value) return '';
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    for (const { segment } of new Intl.Segmenter('sk', { granularity: 'grapheme' }).segment(value)) return segment;
  }
  return Array.from(value)[0];
}

const cleanName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim();

/** Chyba v názve kategórie (alebo null, ak je v poriadku). */
export function validateCategoryName(name, categories, exceptId = null) {
  const clean = cleanName(name);
  if (!clean) return 'Zadaj názov kategórie.';
  if (clean.length > NAME_MAX) return `Názov môže mať najviac ${NAME_MAX} znakov.`;
  const key = fold(clean);
  if (categories.some((category) => category.id !== exceptId && fold(cleanName(category.name)) === key)) {
    return 'Kategória s takým názvom už existuje.';
  }
  return null;
}

function cleanInput({ name, emoji, kind }) {
  return {
    name: cleanName(name),
    emoji: firstGrapheme(emoji) || DEFAULT_EMOJI,
    kind: CATEGORY_KINDS.includes(kind) ? kind : 'expense',
  };
}

export async function addCategory(db, input, { now = new Date() } = {}) {
  const categories = await db.getAll('categories');
  const error = validateCategoryName(input.name, categories);
  if (error) throw new CategoryError(error);
  const stamp = now.toISOString();
  const category = {
    id: randomId('kat'),
    ...cleanInput(input),
    order: Math.max(-1, ...categories.map((item) => item.order ?? 0)) + 1,
    builtIn: false,
    createdAt: stamp,
    updatedAt: stamp,
  };
  await db.put('categories', category);
  return category;
}

export async function updateCategory(db, id, input, { now = new Date() } = {}) {
  const categories = await db.getAll('categories');
  const existing = categories.find((category) => category.id === id);
  if (!existing) throw new CategoryError('Kategória už neexistuje.');
  const error = validateCategoryName(input.name, categories, id);
  if (error) throw new CategoryError(error);
  const updated = { ...existing, ...cleanInput(input), updatedAt: now.toISOString() };
  await db.put('categories', updated);
  return updated;
}

/** Koľko platieb a pravidiel patrí do kategórie (na otázku pred odstránením). */
export async function categoryUsage(db, id) {
  const [transactions, rules] = await Promise.all([db.getAll('transactions'), db.getAllFromIndex('rules', 'categoryId', id)]);
  return { payments: transactions.filter((tx) => tx.categoryId === id).length, rules: rules.length };
}

/** Odstráni kategóriu a jej pravidlá. Jej platby sa nevymažú – appka ich roztriedi znova alebo zostanú nezaradené. */
export async function deleteCategory(db, id) {
  const [transactions, rules] = await Promise.all([db.getAll('transactions'), db.getAllFromIndex('rules', 'categoryId', id)]);
  const ruleIds = new Set(rules.map((rule) => rule.id));
  const affected = transactions
    .filter((tx) => tx.categoryId === id || (tx.ruleId && ruleIds.has(tx.ruleId)))
    .map((tx) => ({ ...tx, categoryId: null, categorySource: null, ruleId: null }));
  await db.run(['categories', 'rules', 'transactions'], 'readwrite', (tx) => {
    tx.objectStore('categories').delete(id);
    const ruleStore = tx.objectStore('rules');
    for (const rule of rules) ruleStore.delete(rule.id);
    const transactionStore = tx.objectStore('transactions');
    for (const item of affected) transactionStore.put(item);
  });
  await recategorizeAll(db);
  return { payments: affected.length, rules: rules.length };
}
