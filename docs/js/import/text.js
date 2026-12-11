// Pomocné funkcie na čítanie textu výpisu: diakritika, sumy, dátumy.
// Nezávisia od prehliadača, takže ich overujú aj automatické testy.

/**
 * Odstráni diakritiku a zmení text na malé písmená: "Číslo karty" → "cislo karty".
 * Dĺžka textu zostane rovnaká (jeden znak za jeden znak), aby sedeli pozície stĺpcov.
 */
export function fold(text) {
  let out = '';
  for (const ch of String(text ?? '')) {
    if (ch.length > 1) {
      out += '?'.repeat(ch.length); // zriedkavý znak mimo bežnej sady
      continue;
    }
    const lower = ch.normalize('NFD').charAt(0).toLowerCase();
    out += lower.length === 1 ? lower : '?';
  }
  return out;
}

/** Zlúči viacnásobné medzery do jednej a oreže okraje. */
export function collapse(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

/** Vzor sumy vo výpise: 53.18-  870.28  1 234.56  (mínus môže byť vpredu aj vzadu). */
export const AMOUNT_PATTERN = String.raw`[-+]?\d{1,3}(?:[ ,.']\d{3})+[.,]\d{2}(?: ?-)?|[-+]?\d+[.,]\d{2}(?: ?-)?`;

/** "53.18-" → -5318 (centy), "1 234.56" → 123456. Nerozpoznaný text → null. */
export function parseAmount(raw) {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).replace(/[\s  ']/g, '').replace(/−/g, '-');
  let negative = false;
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  if (s.endsWith('-')) {
    negative = true;
    s = s.slice(0, -1);
  }
  const m = /^(\d{1,3}(?:([.,])\d{3})+|\d+)([.,])(\d{2})$/.exec(s);
  if (!m || (m[2] && m[2] === m[3])) return null;
  const cents = Number(m[1].replace(/[.,]/g, '')) * 100 + Number(m[4]);
  return negative && cents !== 0 ? -cents : cents;
}

/** Deň, mesiac a rok (aj dvojciferný) → "2026-11-30". Neplatný dátum → null. */
export function isoDate(day, month, year) {
  const y = Number(String(year).length === 2 ? `20${year}` : year);
  const mo = Number(month);
  const d = Number(day);
  if (!(y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCMonth() !== mo - 1) return null; // napr. 31.02.
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** "2026-10-31" + 1 deň → "2026-11-01" */
export function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}
