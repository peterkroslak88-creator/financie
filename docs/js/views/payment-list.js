// Spoločný zoznam platieb po mesiacoch (obrazovky Platby a Nezaradené).
import { h, row, group } from '../ui.js';
import { formatMoney, formatMonth, capitalize } from '../format.js';
import { countPayments, transactionTitle, transactionSubtitle, transactionEmoji } from '../transactions.js';

export function newestFirst(a, b) {
  return b.date.localeCompare(a.date)
    || (b.processedDate || '').localeCompare(a.processedDate || '')
    || (b.importedAt || '').localeCompare(a.importedAt || '')
    || (b.order ?? 0) - (a.order ?? 0);
}

export function paymentRow(tx, category, onClick) {
  const foreign = tx.origCurrency && tx.origCurrency !== tx.currency
    ? h('span', { class: 'row-value-sub' }, formatMoney(tx.origAmount, tx.origCurrency, { signed: true }))
    : null;
  return row({
    lead: transactionEmoji(tx, category),
    title: transactionTitle(tx),
    subtitle: transactionSubtitle(tx, category),
    value: [formatMoney(tx.amount, tx.currency, { signed: true }), foreign],
    valueClass: tx.amount > 0 ? 'amount positive' : 'amount',
    onClick: () => onClick(tx),
  });
}

/** Platby zoradené od najnovších, rozdelené po mesiacoch: [skupina, …]. */
export function monthGroups(transactions, categories, onClick) {
  const months = new Map();
  for (const tx of [...transactions].sort(newestFirst)) {
    if (!months.has(tx.month)) months.set(tx.month, []);
    months.get(tx.month).push(tx);
  }
  return [...months].map(([month, items]) => group(
    `${capitalize(formatMonth(month))} · ${countPayments(items.length)}`,
    items.map((tx) => paymentRow(tx, categories.get(tx.categoryId), onClick)),
  ));
}
