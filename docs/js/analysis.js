// Výpočty pre Prehľad: súčty za mesiac, výdavky podľa kategórií, porovnanie s predchádzajúcim mesiacom,
// obchodníci, u ktorých míňaš najviac, a jednoduché postrehy. Všetko sa počíta priamo v zariadení (bez AI).
// Sumy sú v centoch. Výdavky sa vracajú ako kladné čísla.
//
// Čo sa počíta kam:
// - kategória typu „Neráta sa“ (napr. Prevody medzi vlastnými účtami) → ani výdavok, ani príjem,
// - kategória typu Príjem → príjem,
// - ostatné kategórie → výdavok; vrátenie peňazí na kartu znižuje výdavky svojej kategórie,
// - nezaradená platba → odchádzajúca je výdavok, prijatý prevod je príjem.

import { suggestMerchantKeyword, normalizeKeyword, displayKeyword } from './categorize.js';
import { addDays } from './import/text.js';

/** Postrehy: nárast výdavkov v kategórii aspoň o 20 € a zároveň aspoň o 25 %. */
export const INCREASE_MIN = 2000;
export const INCREASE_RATIO = 0.25;
/** Predplatné: suma sa môže líšiť najviac o 5 % (aspoň o 0,50 €), napr. pri platbe v cudzej mene. */
export const SUBSCRIPTION_TOLERANCE = 0.05;
export const SUBSCRIPTION_TOLERANCE_MIN = 50;
/** Opakované drobné platby: aspoň 3 platby do 15 € u rovnakého obchodníka v jednom mesiaci. */
export const SMALL_PAYMENT = 1500;
export const SMALL_REPEAT = 3;
export const TOP_MERCHANTS = 5;

// ---------- Mesiace ----------

/** "2026-01" posunuté o -1 → "2025-12". */
export function shiftMonth(yearMonth, delta) {
  const [y, m] = String(yearMonth).split('-').map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** Posledný deň mesiaca: "2026-02" → "2026-02-28". */
export function lastDayOfMonth(yearMonth) {
  const [y, m] = String(yearMonth).split('-').map(Number);
  return `${yearMonth}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

/** Mesiace, v ktorých je aspoň jedna platba – od najnovšieho. */
export function availableMonths(transactions) {
  return [...new Set(transactions.map((tx) => tx.month).filter(Boolean))].sort().reverse();
}

/**
 * Mesiace, ktoré importované výpisy pokrývajú celé (od 1. po posledný deň).
 * Platba z konca mesiaca sa často objaví až vo výpise za ďalší mesiac – mesiac pred prvým výpisom
 * tak má v appke len pár platieb a nedá sa s ním porovnávať.
 */
export function completeMonths(imports) {
  const ranges = imports
    .filter((record) => record.periodFrom && record.periodTo && record.periodFrom <= record.periodTo)
    .map((record) => [record.periodFrom, record.periodTo])
    .sort((a, b) => a[0].localeCompare(b[0]));
  const merged = [];
  for (const [from, to] of ranges) {
    const last = merged[merged.length - 1];
    if (last && from <= addDays(last[1], 1)) {
      if (to > last[1]) last[1] = to;
    } else {
      merged.push([from, to]);
    }
  }
  const months = new Set();
  for (const [from, to] of merged) {
    for (let month = from.slice(0, 7); month <= to.slice(0, 7); month = shiftMonth(month, 1)) {
      if (from <= `${month}-01` && to >= lastDayOfMonth(month)) months.add(month);
    }
  }
  return months;
}

// ---------- Súčty ----------

/** 'expense', 'income' alebo null (nepočíta sa). */
export function bucketOf(tx, category) {
  if (category) {
    if (category.kind === 'transfer') return null;
    return category.kind === 'income' ? 'income' : 'expense';
  }
  return tx.amount > 0 && tx.kind !== 'card' ? 'income' : 'expense';
}

/** Príjmy, výdavky, rozdiel a výdavky podľa kategórií za jeden mesiac. Nezaradené majú categoryId null. */
export function monthSummary(transactions, categoriesById, month) {
  const summary = {
    month,
    income: 0,
    expenses: 0,
    balance: 0,
    count: 0,
    uncategorized: 0,
    notCounted: { count: 0, amount: 0 },
    byCategory: new Map(),
  };
  for (const tx of transactions) {
    if (tx.month !== month) continue;
    summary.count += 1;
    const category = tx.categoryId ? categoriesById.get(tx.categoryId) : undefined;
    if (!category) summary.uncategorized += 1;
    const bucket = bucketOf(tx, category);
    if (bucket === null) {
      summary.notCounted.count += 1;
      summary.notCounted.amount += tx.amount;
    } else if (bucket === 'income') {
      summary.income += tx.amount;
    } else {
      summary.expenses -= tx.amount;
      const key = category ? category.id : null;
      let entry = summary.byCategory.get(key);
      if (!entry) {
        entry = { categoryId: key, category: category || null, amount: 0, count: 0 };
        summary.byCategory.set(key, entry);
      }
      entry.amount -= tx.amount;
      entry.count += 1;
    }
  }
  summary.balance = summary.income - summary.expenses;
  return summary;
}

const byName = (a, b) => (a.category?.name || '').localeCompare(b.category?.name || '', 'sk');

/** Výdavky podľa kategórií od najväčších. Pri porovnaní aj suma za predchádzajúci mesiac. */
export function categoryBreakdown(current, previous) {
  return [...current.byCategory.values()]
    .filter((entry) => entry.amount > 0)
    .map((entry) => ({
      ...entry,
      previousAmount: previous ? Math.max(0, previous.byCategory.get(entry.categoryId)?.amount ?? 0) : null,
    }))
    .sort((a, b) => b.amount - a.amount || byName(a, b));
}

/** Kategórie, v ktorých výdavky výrazne stúpli oproti predchádzajúcemu mesiacu (najväčší nárast prvý). */
export function bigIncreases(current, previous) {
  if (!previous) return [];
  return [...current.byCategory.values()]
    .filter((entry) => entry.categoryId !== null)
    .map((entry) => {
      const previousAmount = Math.max(0, previous.byCategory.get(entry.categoryId)?.amount ?? 0);
      return { ...entry, previousAmount, increase: entry.amount - previousAmount };
    })
    .filter((entry) => entry.increase >= INCREASE_MIN
      && (entry.previousAmount === 0 || entry.increase >= entry.previousAmount * INCREASE_RATIO))
    .sort((a, b) => b.increase - a.increase || byName(a, b));
}

// ---------- Obchodníci ----------

/**
 * Spoločný kľúč pre platby u rovnakého obchodníka alebo príjemcu:
 * „Lidl dakuje 123“ aj „LIDL 456“ → lidl, prevody podľa účtu protistrany. Výbery a poplatky nemajú obchodníka.
 */
export function merchantKey(tx) {
  if (tx.kind === 'card') {
    const name = tx.merchant || tx.place || '';
    const keyword = suggestMerchantKeyword(name) || normalizeKeyword(name);
    return keyword ? `m:${keyword}` : null;
  }
  if (tx.kind === 'transfer_out' || tx.kind === 'standing_order') {
    if (tx.counterpartyKey) return `c:${tx.counterpartyKey}`;
    const name = normalizeKeyword(tx.counterpartyName);
    return name ? `n:${name}` : null;
  }
  return null;
}

/** Slová písané len veľkými písmenami (aspoň 4) → „Slovnaft“; skratky ako OMV zostanú. */
export function tidyName(text) {
  return String(text ?? '').replace(/\p{L}+/gu, (word) => (
    word.length >= 4 && word === word.toLocaleUpperCase('sk') && word !== word.toLocaleLowerCase('sk')
      ? word.charAt(0) + word.slice(1).toLocaleLowerCase('sk')
      : word));
}

/** Názov obchodníka na zobrazenie: „Lidl dakuje 123“ → „Lidl“, „SLOVNAFT 1234“ → „Slovnaft“. */
export function merchantLabel(tx) {
  if (tx.kind === 'card') {
    const name = tx.merchant || tx.place || '';
    const keyword = suggestMerchantKeyword(name);
    return tidyName(keyword ? displayKeyword(keyword, name) : name) || 'Neznámy obchodník';
  }
  if (tx.counterpartyName) return tx.counterpartyName;
  return tx.counterpartyIbanLast4 ? `Účet •••• ${tx.counterpartyIbanLast4}` : 'Neznámy príjemca';
}

/** Platby po obchodníkoch (len výdavky). Názov a kategória sa berú z najnovšej platby. */
function merchantGroups(transactions, categoriesById, accept) {
  const groups = new Map();
  for (const tx of transactions) {
    const category = tx.categoryId ? categoriesById.get(tx.categoryId) : undefined;
    if (bucketOf(tx, category) !== 'expense' || !accept(tx)) continue;
    const key = merchantKey(tx);
    if (!key) continue;
    let group = groups.get(key);
    if (!group) {
      group = { key, label: '', category: null, amount: 0, count: 0, latest: null, payments: [] };
      groups.set(key, group);
    }
    group.amount -= tx.amount;
    if (tx.amount < 0) group.count += 1;
    group.payments.push(tx);
    if (!group.latest || tx.date > group.latest.date) {
      group.latest = tx;
      group.label = merchantLabel(tx);
      group.category = category || null;
    }
  }
  return [...groups.values()];
}

const publicGroup = ({ key, label, category, amount, count, latest }) => ({ key, label, category, kind: latest.kind, amount, count });

/** Obchodníci a príjemcovia, u ktorých si v mesiaci minul najviac. */
export function topMerchants(transactions, categoriesById, month, limit = TOP_MERCHANTS) {
  return merchantGroups(transactions, categoriesById, (tx) => tx.month === month)
    .filter((group) => group.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label, 'sk'))
    .slice(0, limit)
    .map(publicGroup);
}

// ---------- Postrehy ----------

function similarAmounts(payments) {
  const first = payments[0];
  if (first.origCurrency && payments.every((tx) => tx.origCurrency === first.origCurrency && tx.origAmount === first.origAmount)) {
    return true; // rovnaká suma v cudzej mene, v eurách sa líši len kurz
  }
  const amounts = payments.map((tx) => Math.abs(tx.amount));
  const max = Math.max(...amounts);
  return max - Math.min(...amounts) <= Math.max(max * SUBSCRIPTION_TOLERANCE, SUBSCRIPTION_TOLERANCE_MIN);
}

/**
 * Pravdepodobné predplatné: rovnaký obchodník a podobná suma (platba kartou) aspoň 2 mesiace po sebe,
 * každý mesiac práve raz, naposledy vo zvolenom alebo predchádzajúcom mesiaci. Ročný súčet = 12 × posledná suma.
 */
export function likelySubscriptions(transactions, categoriesById, month) {
  const groups = merchantGroups(transactions, categoriesById,
    (tx) => tx.kind === 'card' && tx.amount < 0 && tx.month <= month);
  const found = [];
  for (const group of groups) {
    const byMonth = new Map();
    for (const tx of group.payments) {
      if (!byMonth.has(tx.month)) byMonth.set(tx.month, []);
      byMonth.get(tx.month).push(tx);
    }
    const end = byMonth.has(month) ? month : shiftMonth(month, -1);
    const run = [];
    for (let m = end; byMonth.has(m); m = shiftMonth(m, -1)) run.push(byMonth.get(m));
    if (run.length < 2 || run.some((payments) => payments.length !== 1)) continue;
    const payments = run.map(([tx]) => tx); // od najnovšej
    if (!similarAmounts(payments)) continue;
    const latest = payments[0];
    found.push({
      key: group.key,
      label: merchantLabel(latest),
      category: (latest.categoryId && categoriesById.get(latest.categoryId)) || null,
      monthly: -latest.amount,
      yearly: -latest.amount * 12,
      months: run.length,
      lastDate: latest.date,
    });
  }
  return found.sort((a, b) => b.yearly - a.yearly || a.label.localeCompare(b.label, 'sk'));
}

/** Opakované drobné platby kartou v mesiaci (napr. dobíjanie, parkovanie) a ich súčet. */
export function repeatedSmallPayments(transactions, categoriesById, month) {
  return merchantGroups(transactions, categoriesById,
    (tx) => tx.month === month && tx.kind === 'card' && tx.amount < 0 && -tx.amount <= SMALL_PAYMENT)
    .filter((group) => group.count >= SMALL_REPEAT)
    .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label, 'sk'))
    .map(publicGroup);
}

/** Výbery z bankomatu v mesiaci – appka nevie, na čo sa hotovosť minula. */
export function cashWithdrawals(transactions, categoriesById, month) {
  const result = { count: 0, amount: 0 };
  for (const tx of transactions) {
    if (tx.month !== month || tx.kind !== 'atm' || tx.amount >= 0) continue;
    const category = tx.categoryId ? categoriesById.get(tx.categoryId) : undefined;
    if (bucketOf(tx, category) !== 'expense') continue;
    result.count += 1;
    result.amount -= tx.amount;
  }
  return result;
}

// ---------- Všetko pre obrazovku Prehľad ----------

/**
 * Zostaví prehľad za mesiac (ak `month` chýba alebo v appke nie je, vyberie posledný celý mesiac).
 * Porovnáva sa len vtedy, keď sú zvolený aj predchádzajúci mesiac v appke celé.
 */
export function buildOverview({ transactions, categories, imports = [], month = null }) {
  const categoriesById = new Map(categories.map((category) => [category.id, category]));
  const months = availableMonths(transactions);
  if (!months.length) return null;
  const complete = completeMonths(imports);
  const selected = months.includes(month) ? month : (months.find((m) => complete.has(m)) || months[0]);
  const previousMonth = shiftMonth(selected, -1);
  const current = monthSummary(transactions, categoriesById, selected);
  const comparable = complete.has(selected) && complete.has(previousMonth) && months.includes(previousMonth);
  const previous = comparable ? monthSummary(transactions, categoriesById, previousMonth) : null;

  return {
    months: months.map((m) => ({ month: m, complete: complete.has(m) })),
    month: selected,
    complete: complete.has(selected),
    previousMonth,
    previousInApp: months.includes(previousMonth),
    previousComplete: complete.has(previousMonth),
    comparable,
    current,
    previous,
    categories: categoryBreakdown(current, previous),
    merchants: topMerchants(transactions, categoriesById, selected),
    increases: bigIncreases(current, previous),
    subscriptions: likelySubscriptions(transactions, categoriesById, selected),
    smallPayments: repeatedSmallPayments(transactions, categoriesById, selected),
    cash: cashWithdrawals(transactions, categoriesById, selected),
  };
}
