// Ako sa platba zobrazuje: názov, druh, ikonka a podrobnosti.
import { formatMoney, formatDate } from './format.js';

const BULLETS = '••••';

export const KIND_INFO = {
  card: { label: 'Platba kartou', emoji: '💳' },
  atm: { label: 'Výber z bankomatu', emoji: '🏧' },
  transfer_out: { label: 'Odoslaná platba', emoji: '↗️' },
  transfer_in: { label: 'Prijatá platba', emoji: '↙️' },
  standing_order: { label: 'Trvalý príkaz', emoji: '🔁' },
  fee: { label: 'Poplatok banke', emoji: '🏦' },
  other: { label: 'Iný pohyb', emoji: '📄' },
};

/** Slovenské tvary: 1 platba, 2 platby, 5 platieb. */
export function countPayments(count) {
  if (count === 1) return '1 platba';
  if (count >= 2 && count <= 4) return `${count} platby`;
  return `${count} platieb`;
}

export function kindLabel(tx) {
  if (tx.kind === 'card' && tx.amount > 0) return 'Vrátené na kartu';
  return KIND_INFO[tx.kind]?.label || tx.typeText || 'Pohyb';
}

/** Hlavný názov platby: obchodník, príjemca/platiteľ alebo typ pohybu. */
export function transactionTitle(tx) {
  if (tx.kind === 'card' || tx.kind === 'atm') return tx.merchant || tx.place || tx.typeText || kindLabel(tx);
  if (tx.counterpartyName) return tx.counterpartyName;
  if (tx.kind === 'fee') return tx.typeText || kindLabel(tx);
  if (tx.message) return tx.message;
  if (tx.counterpartyIbanLast4) return `Účet ${BULLETS} ${tx.counterpartyIbanLast4}`;
  return tx.typeText || kindLabel(tx);
}

/** Druhý riadok v zozname: dátum, kategória (alebo „Nezaradená“) a správa pre príjemcu. */
export function transactionSubtitle(tx, category) {
  const parts = [formatDate(tx.date), category ? category.name : 'Nezaradená'];
  if (tx.kind === 'card' && tx.amount > 0) parts.push('vrátené na kartu');
  if (tx.message && tx.message !== transactionTitle(tx)) parts.push(tx.message);
  return parts.join(' · ');
}

const SOURCE_LABELS = {
  auto: 'automaticky',
  rule: 'podľa tvojho pravidla',
  manual: 'ručne',
};

export function transactionEmoji(tx, category) {
  return category?.emoji || KIND_INFO[tx.kind]?.emoji || '📄';
}

/** Podrobnosti platby ako dvojice [popis, hodnota]. */
export function transactionDetails(tx, category) {
  const incoming = tx.amount > 0;
  return [
    ['Suma', formatMoney(tx.amount, tx.currency, { signed: true })],
    tx.origCurrency ? ['Pôvodná suma', formatMoney(tx.origAmount, tx.origCurrency, { signed: true })] : null,
    tx.origCurrency && tx.rate ? ['Kurz', String(tx.rate).replace('.', ',')] : null,
    ['Dátum platby', `${formatDate(tx.date)}${tx.time ? `, ${tx.time}` : ''}`],
    tx.processedDate && tx.processedDate !== tx.date ? ['Spracované bankou', formatDate(tx.processedDate)] : null,
    tx.settledDate ? ['Zúčtované', formatDate(tx.settledDate)] : null,
    ['Druh', kindLabel(tx)],
    tx.typeText && tx.typeText !== kindLabel(tx) ? ['Typ vo výpise', tx.typeText] : null,
    tx.merchant ? ['Obchodník', tx.merchant] : null,
    tx.place ? ['Miesto', tx.place] : null,
    tx.cardLast4 ? ['Karta', `${BULLETS} ${tx.cardLast4}`] : null,
    tx.counterpartyName ? [incoming ? 'Platiteľ' : 'Príjemca', tx.counterpartyName] : null,
    tx.counterpartyIbanLast4 ? ['Účet', `${BULLETS} ${tx.counterpartyIbanLast4}`] : null,
    tx.message ? ['Správa', tx.message] : null,
    ['Kategória', category ? `${category.emoji} ${category.name}` : 'Nezaradená'],
    category && SOURCE_LABELS[tx.categorySource] ? ['Zaradená', SOURCE_LABELS[tx.categorySource]] : null,
  ];
}
