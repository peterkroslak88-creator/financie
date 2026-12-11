// Automatické triedenie platieb do kategórií – počíta sa priamo v zariadení, bez internetu a bez AI.
//
// Poradie (vyhráva prvé, čo sedí):
//  1. výber z bankomatu → Výber hotovosti, poplatok banke → Poplatky banke (podľa typu pohybu),
//  2. tvoje pravidlá („Zapamätať“) – podľa obchodníka alebo podľa účtu príjemcu či platiteľa,
//  3. vstavané pravidlá pre bežné obchody a služby (Tesco, Lidl, dm, Slovnaft, Bolt…),
//  4. prijatá platba → Príjem.
// Platbu s ručne zmenenou kategóriou appka sama nikdy nezmení.

import { fold } from './import/text.js';

/** Zvýš pri zmene vstavaných pravidiel – appka potom pri spustení platby znova roztriedi. */
export const CATEGORIZER_VERSION = 1;

/** Typ pohybu, ktorý určuje kategóriu vždy (napr. bankomat pri obchode BILLA je stále výber hotovosti). */
const TYPE_CATEGORIES = { atm: 'hotovost', fee: 'poplatky' };

/**
 * Vstavané pravidlá: text v názve obchodníka (pri prevodoch v mene príjemcu) → kategória.
 * Porovnávajú sa celé slová bez diakritiky; pri viacerých zhodách vyhráva dlhší text
 * (napr. „Bolt Food“ → Jedlo mimo domu, ale „Bolt“ → Taxi).
 */
const BUILTIN = {
  potraviny: ['Tesco', 'Lidl', 'Billa', 'Kaufland', 'COOP Jednota', 'Jednota', 'Terno', 'Brio', 'Supermarket',
    'Hypermarket', 'Potraviny', 'Penny', 'CBA', 'Yeme', 'Bolt Market'],
  'jedlo-mimo-domu': ['Bolt Food', 'Uber Eats', 'Wolt', 'Foodora', 'McDonald', "McDonald's", 'KFC', 'Burger King',
    'Starbucks', 'Costa Coffee', 'Subway', 'Bistro', 'Reštaurácia', 'Restaurant', 'Pizzeria', 'Pizza', 'Kaviareň',
    'Cafe', 'Coffee', 'Bagetéria', 'Kebab', 'Sushi'],
  drogeria: ['dm', 'dm drogerie markt', 'Teta', 'Drogéria', 'Drogerie', 'Rossmann', 'Notino', 'Douglas', 'Marionnaud'],
  byvanie: ['IKEA', 'Hornbach', 'JYSK', 'ZSE', 'SPP', 'VSE', 'SSE', 'Energetika', 'Plynárenský', 'Vodárenská', 'Teplárne'],
  doprava: ['Slovnaft', 'OMV', 'Shell', 'MOL', 'Orlen', 'Lukoil', 'ZSSK', 'RegioJet', 'Slovak Lines', 'FlixBus',
    'Leo Express', 'Arriva', 'DPB', 'IMHD', 'Dopravný podnik', 'eznamka', 'Diaľničná známka', 'Ryanair', 'Wizz Air', 'Wizzair'],
  parkovanie: ['ParkDots', 'Parking', 'Parkovanie', 'Parkovisko', 'EasyPark'],
  taxi: ['Bolt', 'Uber', 'Hopin', 'Liftago', 'Taxi'],
  telefon: ['O2', 'O2 Slovakia', 'O2.sk', '02.sk', 'Orange', 'Telekom', 'Slovak Telekom', '4ka', 'SWAN', 'Dobíjanie',
    'UPC', 'Vodafone'],
  zdravie: ['Dr.Max', 'DrMax', 'Benu', 'Lekáreň', 'Lekárne', 'Pharmacy', 'Apotheke', 'Nemocnica', 'Poliklinika', 'Ambulancia'],
  oblecenie: ['Zara', 'H&M', 'Reserved', 'Deichmann', 'CCC', 'About You', 'Zalando', 'New Yorker', 'Sinsay', 'Bershka',
    'Pull&Bear', 'Stradivarius', 'Mango', 'Lindex', 'Primark', 'Takko', 'Humanic'],
  elektronika: ['Alza', 'Datart', 'NAY', 'Planeo', 'Amazon', 'AliExpress', 'Temu', 'Mall.sk', 'eBay', 'iStyle'],
  zabava: ['Spotify', 'Netflix', 'HBO', 'Disney', 'YouTube', 'Apple.com/bill', 'iCloud', 'Google Play', 'Steam',
    'Blizzard', 'PlayStation', 'Xbox', 'Nintendo', 'Epic Games', 'Cinema City', 'Kino', 'Ticketportal',
    'Ticketmaster', 'Predpredaj', 'Voyo'],
  sport: ['Decathlon', 'Sportisimo', 'Intersport', 'Hervis', 'Fitness', 'Gym', 'Posilňovňa', 'Aquapark', 'Plaváreň'],
  splatky: ['Home Credit', 'Cofidis'],
  posta: ['Pošta', 'Slovenská pošta', 'Packeta', 'Zásielkovňa'],
};

/** Text na porovnávanie: bez diakritiky, malé písmená, len písmená a číslice oddelené medzerou, s medzerou na okrajoch. */
export function matchText(text) {
  const plain = String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return plain ? ` ${plain} ` : '';
}

/** "Bolt Food" → "bolt food", "Dr.Max" → "dr max", "H&M" → "h m". */
export function normalizeKeyword(text) {
  return matchText(text).trim();
}

export const BUILTIN_KEYWORDS = Object.entries(BUILTIN)
  .flatMap(([categoryId, words]) => words.map((word) => ({ categoryId, keyword: normalizeKeyword(word) })))
  .filter((entry) => entry.keyword)
  .map((entry) => ({ ...entry, needle: ` ${entry.keyword} ` }))
  .sort((a, b) => b.needle.length - a.needle.length);

const uncategorized = () => ({ categoryId: null, categorySource: null, ruleId: null });
const result = (categoryId, categorySource, ruleId = null) => ({ categoryId, categorySource, ruleId });

/** Platí tvoje pravidlo pre túto platbu? Výbery z bankomatu a poplatky sa riadia len typom pohybu. */
export function ruleMatches(rule, tx) {
  if (!rule || !tx || TYPE_CATEGORIES[tx.kind]) return false;
  if (rule.type === 'merchant') {
    return Boolean(rule.pattern) && matchText(tx.merchant).includes(` ${rule.pattern} `);
  }
  if (rule.type === 'counterparty') {
    if (rule.key) return tx.counterpartyKey === rule.key;
    return Boolean(rule.name) && Boolean(tx.counterpartyName) && normalizeKeyword(tx.counterpartyName) === rule.name;
  }
  return false;
}

/** Text, v ktorom hľadajú vstavané pravidlá: obchodník pri kartách, príjemca pri odoslaných platbách. */
function builtinText(tx) {
  if (tx.merchant) return matchText(tx.merchant);
  if (tx.kind === 'transfer_in') return ''; // prijaté platby idú do Príjmu (napr. výplata od firmy Tesco nie sú potraviny)
  return matchText(tx.counterpartyName);
}

/** Pravidlo podľa účtu je presnejšie ako podľa textu; dlhší text je presnejší ako kratší. */
function specificity(rule) {
  return rule.type === 'counterparty' ? 10000 : String(rule.pattern || '').length;
}

/**
 * Pripraví triedenie podľa tvojich pravidiel a existujúcich kategórií.
 * Vráti funkciu: platba → { categoryId, categorySource: 'auto' | 'rule' | null, ruleId }.
 */
export function createCategorizer({ rules = [], categories = [] } = {}) {
  const usable = new Set(categories.map((category) => category.id));
  const userRules = rules
    .filter((rule) => usable.has(rule.categoryId))
    .sort((a, b) => specificity(b) - specificity(a) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  const builtin = BUILTIN_KEYWORDS.filter((entry) => usable.has(entry.categoryId));

  return function categorize(tx) {
    const typeCategory = TYPE_CATEGORIES[tx.kind];
    if (typeCategory) return usable.has(typeCategory) ? result(typeCategory, 'auto') : uncategorized();

    const rule = userRules.find((candidate) => ruleMatches(candidate, tx));
    if (rule) return result(rule.categoryId, 'rule', rule.id);

    const text = builtinText(tx);
    const hit = text ? builtin.find((entry) => text.includes(entry.needle)) : null;
    if (hit) return result(hit.categoryId, 'auto');

    if (tx.kind === 'transfer_in' && usable.has('prijem')) return result('prijem', 'auto');
    return uncategorized();
  };
}

// Slová, ktoré nie sú názvom obchodníka (adresa webu, právna forma, platobná brána…).
const IGNORED_WORDS = new Set(['www', 'http', 'https', 'com', 'sk', 'cz', 'eu', 'net', 'org', 'de', 'at', 'hu', 'uk',
  'sro', 'spol', 'as', 'the', 'and', 'pos', 'eur', 'sumup', 'zettle', 'izettle', 'paypal', 'pp', 'sq', 'gopay', 'comgate']);

// Všeobecné slová, ktoré samy osebe neurčujú obchodník (pravidlo „cafe“ by chytilo každú kaviareň).
const GENERIC_WORDS = new Set(['potraviny', 'supermarket', 'hypermarket', 'market', 'minimarket', 'obchod', 'predajna',
  'shop', 'store', 'eshop', 'bistro', 'restauracia', 'restaurant', 'pizzeria', 'pizza', 'kaviaren', 'cafe', 'coffee',
  'bar', 'pub', 'bageteria', 'kebab', 'sushi', 'cukraren', 'pekaren', 'drogeria', 'drogerie', 'lekaren', 'lekarne',
  'pharmacy', 'apotheke', 'parking', 'parkovanie', 'parkovisko', 'taxi', 'kino', 'fitness', 'gym', 'posilnovna',
  'hotel', 'penzion', 'cerpacia', 'stanica']);

/**
 * Návrh textu pre pravidlo podľa obchodníka:
 * "1234 TERNO" → "terno", "Lidl dakuje 123" → "lidl", "Uber Eats" → "uber eats" (nie „uber“ – to sú taxíky),
 * "Dr.Max 112" → "dr max", "CAFE MLYN" → "cafe mlyn".
 */
export function suggestMerchantKeyword(merchant) {
  const words = normalizeKeyword(merchant).split(' ').filter(Boolean);
  const meaningful = (word) => word.length >= 2 && !/^\d+$/.test(word) && !IGNORED_WORDS.has(word);
  const start = words.findIndex(meaningful);
  if (start < 0) return words.find((word) => word.length >= 2 && !/^\d+$/.test(word)) || '';

  // Známa viacslovná značka, ktorá začína týmto slovom (Uber Eats, Bolt Food, COOP Jednota, Dr.Max…).
  const rest = ` ${words.slice(start).join(' ')} `;
  const brand = BUILTIN_KEYWORDS.find((entry) => entry.keyword.startsWith(`${words[start]} `) && rest.startsWith(entry.needle));
  if (brand) return brand.keyword;

  // Všeobecné slovo na začiatku: pridá sa nasledujúce slovo názvu („Pizzeria Napoli“).
  if (GENERIC_WORDS.has(words[start])) {
    const next = words.findIndex((word, index) => index > start && meaningful(word));
    if (next > 0) return words.slice(start, next + 1).join(' ');
  }
  return words[start];
}

/** Ako je text pravidla napísaný v pôvodnom názve: ("lidl", "Lidl dakuje 123") → "Lidl". */
export function displayKeyword(pattern, original) {
  const words = String(pattern || '').split(' ').filter(Boolean);
  const source = String(original || '');
  if (!words.length) return '';
  const folded = fold(source);
  const escaped = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const match = new RegExp(`(^|[^a-z0-9])(${escaped.join('[^a-z0-9]+')})(?=$|[^a-z0-9])`).exec(folded);
  if (!match) return pattern;
  const start = match.index + match[1].length;
  return source.slice(start, start + match[2].length);
}

/** Aké pravidlo sa dá z platby vytvoriť (alebo null, napr. pri bankomate a poplatku). */
export function ruleProposal(tx) {
  if (!tx || TYPE_CATEGORIES[tx.kind]) return null;
  if (tx.merchant) {
    const pattern = suggestMerchantKeyword(tx.merchant);
    if (pattern) return { type: 'merchant', pattern, label: displayKeyword(pattern, tx.merchant) };
  }
  if (tx.counterpartyKey || tx.counterpartyName) {
    return {
      type: 'counterparty',
      key: tx.counterpartyKey || null,
      name: tx.counterpartyKey ? null : normalizeKeyword(tx.counterpartyName),
      label: tx.counterpartyName || `Účet •••• ${tx.counterpartyIbanLast4 || '????'}`,
      ibanLast4: tx.counterpartyIbanLast4 || null,
    };
  }
  return null;
}
