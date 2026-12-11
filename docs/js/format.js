// Formátovanie súm a dátumov po slovensky: 1 234,56 € a 30.11.2026.
// Sumy sa v appke ukladajú v centoch (celé čísla), aby nevznikali chyby zaokrúhľovania.

const NBSP = ' '; // nezlomiteľná medzera – suma sa nerozdelí na dva riadky
export const MINUS = '−';

/** Centy → "1 234,56" (bez znamienka). */
export function formatNumber(cents) {
  const abs = Math.abs(Math.round(Number(cents) || 0));
  const whole = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, '0');
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  return `${grouped},${fraction}`;
}

/** Centy → "−1 234,56 €". Pri `signed: true` dostanú kladné sumy znamienko "+". */
export function formatMoney(cents, currency = 'EUR', { signed = false } = {}) {
  const value = Math.round(Number(cents) || 0);
  const symbol = currency === 'EUR' ? '€' : currency;
  const sign = value < 0 ? MINUS : signed && value > 0 ? '+' : '';
  return `${sign}${formatNumber(value)}${NBSP}${symbol}`;
}

/** "2026-11-30" → "30.11.2026" */
export function formatDate(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = String(isoDate).split('-');
  return `${d}.${m}.${y}`;
}

/** Čas uloženia (ISO reťazec alebo Date) → "10.12.2026 14:05" podľa miestneho času. */
export function formatDateTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return `${formatDate(todayIso(date))} ${time}`;
}

export const MONTH_NAMES = [
  'január', 'február', 'marec', 'apríl', 'máj', 'jún',
  'júl', 'august', 'september', 'október', 'november', 'december',
];

/** "2026-11" → "november 2026" */
export function formatMonth(yearMonth) {
  const [y, m] = String(yearMonth).split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/** "2026-10" → "október"; rok sa pridá, len ak je iný ako pri mesiaci `relativeTo` ("december 2025"). */
export function formatMonthRelative(yearMonth, relativeTo) {
  const [y, m] = String(yearMonth).split('-').map(Number);
  return String(relativeTo).slice(0, 4) === String(y) ? MONTH_NAMES[m - 1] : `${MONTH_NAMES[m - 1]} ${y}`;
}

/** Slovenské tvary podľa počtu: plural(2, 'výber', 'výbery', 'výberov') → "2 výbery". */
export function plural(count, one, few, many) {
  if (count === 1) return `1 ${one}`;
  if (count >= 2 && count <= 4) return `${count} ${few}`;
  return `${count} ${many}`;
}

/** Bajty → "1,2 MB" */
export function formatBytes(bytes) {
  const units = ['B', 'kB', 'MB', 'GB'];
  let value = Math.max(0, Number(bytes) || 0);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const text = unit === 0 ? String(Math.round(value)) : value.toFixed(1).replace('.', ',');
  return `${text}${NBSP}${units[unit]}`;
}

/** Dnešný dátum ako "2026-12-09" (podľa miestneho času v zariadení). */
export function todayIso(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** "november 2026" → "November 2026" */
export function capitalize(text) {
  const s = String(text);
  return s.charAt(0).toLocaleUpperCase('sk') + s.slice(1);
}
