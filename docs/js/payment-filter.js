// Vyhľadávanie a filtre v zozname platieb (obrazovka Platby).
// Nezávisí od prehliadača, takže to overujú aj automatické testy.
import { fold } from './import/text.js';
import { formatDate } from './format.js';
import { transactionTitle } from './transactions.js';
import { merchantKey } from './analysis.js';

/** Hodnota filtra kategórie pre platby bez kategórie. */
export const NO_CATEGORY = '-';

/** Centy → "1234,56" (bez znamienka a bez medzier). */
function plainAmount(cents) {
  const abs = Math.abs(Math.round(Number(cents) || 0));
  return `${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

/** Text, v ktorom sa hľadá: názov, obchodník, miesto, protistrana, správa, kategória, suma a dátum platby. */
export function searchText(tx, category) {
  const amount = plainAmount(tx.amount);
  const [whole, fraction] = amount.split(',');
  return fold([
    transactionTitle(tx),
    tx.merchant,
    tx.place,
    tx.counterpartyName,
    tx.message,
    tx.typeText,
    category ? category.name : 'Nezaradená',
    amount,
    amount.replace(',', '.'),
    `${whole.replace(/\B(?=(\d{3})+$)/g, ' ')},${fraction}`,
    tx.origCurrency ? `${plainAmount(tx.origAmount)} ${tx.origCurrency}` : null,
    formatDate(tx.date),
  ].filter(Boolean).join(' | '));
}

/** Hľadané slová bez diakritiky; znak € a znamienko pred sumou sa ignorujú ("−9,99 €" → ["9,99"]). */
export function queryWords(query) {
  return fold(String(query ?? '').replace(/€/g, ' ').trim())
    .split(/\s+/)
    .map((word) => word.replace(/^[-+−]+(?=\d)/, ''))
    .filter(Boolean);
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Slovo sa nájde kdekoľvek v texte; číslo len na začiatku čísla – "9,99" nenájde "19,99". */
export function containsWord(text, word) {
  if (!/^\d/.test(word)) return text.includes(word);
  return new RegExp(`(?:^|[^0-9])${escapeRegExp(word)}`).test(text);
}

/**
 * Platby, ktoré vyhovujú filtru. Všetky hľadané slová sa musia nájsť (v ľubovoľnom poradí).
 * `month` "YYYY-MM", `categoryId` id kategórie alebo NO_CATEGORY, `merchant` kľúč obchodníka, `kind` druh pohybu.
 */
export function filterPayments(transactions, categoriesById, { query = '', month = '', categoryId = '', merchant = null, kind = null } = {}) {
  const words = queryWords(query);
  return transactions.filter((tx) => {
    if (month && tx.month !== month) return false;
    if (kind && tx.kind !== kind) return false;
    const category = tx.categoryId ? categoriesById.get(tx.categoryId) : undefined;
    if (categoryId === NO_CATEGORY) {
      if (category) return false;
    } else if (categoryId && tx.categoryId !== categoryId) {
      return false;
    }
    if (merchant && merchantKey(tx) !== merchant) return false;
    if (words.length) {
      const text = searchText(tx, category);
      if (!words.every((word) => containsWord(text, word))) return false;
    }
    return true;
  });
}
