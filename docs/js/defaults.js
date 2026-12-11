// Predvolené kategórie.
// `id` sa nikdy nemení (ani keď kategóriu premenuješ) – platby a pravidlá sa naň odkazujú.
// kind: 'expense' = výdavok, 'income' = príjem,
//       'transfer' = nepočíta sa ani do výdavkov, ani do príjmov (presun medzi vlastnými účtami).

export const DEFAULT_CATEGORIES = [
  { id: 'potraviny', name: 'Potraviny', emoji: '🛒', kind: 'expense' },
  { id: 'jedlo-mimo-domu', name: 'Jedlo mimo domu', emoji: '🍽️', kind: 'expense' },
  { id: 'drogeria', name: 'Drogéria', emoji: '🧴', kind: 'expense' },
  { id: 'byvanie', name: 'Bývanie a energie', emoji: '🏠', kind: 'expense' },
  { id: 'doprava', name: 'Doprava a palivo', emoji: '⛽', kind: 'expense' },
  { id: 'parkovanie', name: 'Parkovanie', emoji: '🅿️', kind: 'expense' },
  { id: 'taxi', name: 'Taxi', emoji: '🚕', kind: 'expense' },
  { id: 'telefon', name: 'Telefón a internet', emoji: '📱', kind: 'expense' },
  { id: 'zdravie', name: 'Zdravie a lekáreň', emoji: '💊', kind: 'expense' },
  { id: 'oblecenie', name: 'Oblečenie a obuv', emoji: '👕', kind: 'expense' },
  { id: 'elektronika', name: 'Elektronika a e-shopy', emoji: '💻', kind: 'expense' },
  { id: 'zabava', name: 'Zábava a predplatné', emoji: '🎬', kind: 'expense' },
  { id: 'sport', name: 'Šport a fitness', emoji: '🏋️', kind: 'expense' },
  { id: 'darceky', name: 'Darčeky a prevody rodine', emoji: '🎁', kind: 'expense' },
  { id: 'splatky', name: 'Splátky', emoji: '🏦', kind: 'expense' },
  { id: 'poplatky', name: 'Poplatky banke', emoji: '🧾', kind: 'expense' },
  { id: 'posta', name: 'Pošta', emoji: '📮', kind: 'expense' },
  { id: 'hotovost', name: 'Výber hotovosti', emoji: '💶', kind: 'expense' },
  { id: 'prijem', name: 'Príjem', emoji: '💰', kind: 'income' },
  { id: 'vlastne-ucty', name: 'Prevody medzi vlastnými účtami', emoji: '🔁', kind: 'transfer' },
  { id: 'ostatne', name: 'Ostatné', emoji: '📦', kind: 'expense' },
];

/** Záznamy predvolených kategórií (rovnaké, ako vytvorí prvé spustenie) – napr. po vymazaní všetkých dát. */
export function defaultCategoryRecords(now) {
  return DEFAULT_CATEGORIES.map((category, order) => ({ ...category, order, builtIn: true, createdAt: now, updatedAt: now }));
}

export const KIND_LABELS = {
  expense: 'Výdavky',
  income: 'Príjmy',
  transfer: 'Nerátajú sa do výdavkov ani príjmov',
};
