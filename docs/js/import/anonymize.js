// Štruktúra výpisu bez osobných údajov – na hľadanie chyby, keď sa výpis nenačíta správne.
// Všetky písmená sa nahradia „x“, číslice „9“. Zostanú len medzery, interpunkcia a bežné
// popisy z výpisu (napr. „Dátum sprac.“, „Číslo karty:“), takže je vidieť rozloženie,
// ale nie mená, čísla účtov, sumy ani obchodníci.

import { fold } from './text.js';

const KEEP = new Set([
  'datum', 'sprac', 'popis', 'zuct', 'suma', 'cislo', 'karty', 'drzitel', 'miesto', 'platby', 'vyberu',
  'cas', 'orig', 'kurz', 'odoslana', 'prijata', 'platba', 'tpp', 'referencia', 'banky', 'platitela',
  'valuta', 'banka', 'prijemcu', 'prijemca', 'platitel', 'detail', 'poplatok', 'za', 'ucet', 'uctu',
  'spolu', 'db', 'cr', 'zostatok', 'na', 'ku', 'dnu', 'vystavenia', 'vypisu', 'nepovolene',
  'precerpanie', 'sporenie', 'k', 'posledny', 'vypis', 'strana', 'mena', 'eur', 'usd', 'czk', 'gbp',
  'huf', 'pln', 'chf', 'ap', 'nakup', 'pos', 'e', 'comm', 'zahr', 'mobile', 'app', 'int', 'vyber', 'z',
  'bankomatu', 'iban', 'bic', 'swift', 'osobny', 'majitel', 'trvalym', 'prikazom', 'pobocka', 'branch',
  'id', 'klienta', 'pre', 'modru', 'planetu', 'tymto', 'potvrdzujeme', 'vklad', 'je', 'chraneny',
]);

export function anonymizeLine(line) {
  return String(line)
    .replace(/\p{L}+/gu, (word) => (KEEP.has(fold(word)) ? word : word.replace(/\p{Lu}/gu, 'X').replace(/\p{L}/gu, 'x')))
    .replace(/\p{N}/gu, '9');
}

/** Všetky strany ako jeden text s označením strán. */
export function anonymizePages(pages) {
  return (pages || [])
    .map((lines, index) => [`--- strana ${index + 1} ---`, ...lines.map(anonymizeLine)].join('\n'))
    .join('\n');
}
