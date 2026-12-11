// Obrazovka Platby: vyhľadávanie, filter podľa mesiaca a kategórie, zoznam po mesiacoch, detail a zmena kategórie.
import { h, icon, viewHeader, dialog, keyValueList } from '../ui.js';
import { formatMoney, formatMonth, capitalize } from '../format.js';
import { importButton } from '../import-flow.js';
import { transactionTitle, transactionDetails, countPayments } from '../transactions.js';
import { changeTransactionCategory } from '../category-flow.js';
import { CATEGORY_KINDS, loadCategories } from '../categories.js';
import { KIND_LABELS } from '../defaults.js';
import { filterPayments, NO_CATEGORY } from '../payment-filter.js';
import { monthGroups, newestFirst } from './payment-list.js';

const PAGE_SIZE = 150; // naraz sa zobrazí najviac toľko platieb, ďalšie po ťuknutí
const NO_FILTERS = { query: '', month: '', categoryId: '', focus: null };

// Filtre zostanú, kým je appka otvorená (aj keď prepneš na inú záložku a späť).
// `focus` = obchodník alebo druh pohybu z Prehľadu: { label, merchant } alebo { label, kind }.
const state = { ...NO_FILTERS, limit: PAGE_SIZE };

export function resetPaymentFilters() {
  Object.assign(state, NO_FILTERS, { limit: PAGE_SIZE });
}

/** Otvorí Platby s filtrom, napr. z Prehľadu: { month, categoryId } alebo { month, focus }. */
export function openPayments(app, filters = {}) {
  Object.assign(state, NO_FILTERS, filters, { limit: PAGE_SIZE });
  if (window.location.hash === '#/platby') app.refresh();
  else window.location.hash = '#/platby';
}

export async function renderPayments(app) {
  const [transactions, categories] = await Promise.all([app.db.getAll('transactions'), loadCategories(app.db)]);
  const page = h('div', { class: 'stack' }, viewHeader('Platby'));

  if (!transactions.length) {
    page.append(h('section', { class: 'card empty' },
      h('div', { class: 'empty-icon' }, icon('i-payments')),
      h('h2', {}, 'Zatiaľ žiadne platby'),
      h('p', {}, 'Importuj výpis z Tatra banky (PDF) a všetky platby sa zobrazia tu.'),
      importButton()));
    return page;
  }

  const categoriesById = new Map(categories.map((category) => [category.id, category]));
  const months = [...new Set(transactions.map((tx) => tx.month))].sort().reverse();
  // Filter, ktorý už nemá zmysel (odstránený výpis alebo kategória), sa zruší.
  if (state.month && !months.includes(state.month)) state.month = '';
  if (state.categoryId && state.categoryId !== NO_CATEGORY && !categoriesById.has(state.categoryId)) state.categoryId = '';

  const results = h('div', { class: 'stack' });
  const update = () => results.replaceChildren(...renderResults());
  let timer = null;

  const search = h('input', {
    class: 'field search-field',
    type: 'search',
    value: state.query,
    placeholder: 'Hľadať obchodníka, správu, sumu…',
    'aria-label': 'Hľadať v platbách',
    autocomplete: 'off',
    autocorrect: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    enterkeyhint: 'search',
  });
  search.addEventListener('input', () => {
    state.query = search.value;
    state.limit = PAGE_SIZE;
    clearTimeout(timer);
    timer = setTimeout(update, 150);
  });
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    search.blur(); // na iPhone schová klávesnicu
  });

  const monthSelect = h('select', { class: 'field filter-select', 'aria-label': 'Mesiac' },
    h('option', { value: '' }, 'Všetky mesiace'),
    months.map((month) => h('option', { value: month, selected: month === state.month }, capitalize(formatMonth(month)))));
  monthSelect.addEventListener('change', () => {
    state.month = monthSelect.value;
    state.limit = PAGE_SIZE;
    update();
  });

  const categorySelect = h('select', { class: 'field filter-select', 'aria-label': 'Kategória' },
    h('option', { value: '' }, 'Všetky kategórie'),
    h('option', { value: NO_CATEGORY, selected: state.categoryId === NO_CATEGORY }, '📥 Nezaradené'),
    CATEGORY_KINDS.map((kind) => {
      const items = categories.filter((category) => (category.kind || 'expense') === kind);
      return items.length
        ? h('optgroup', { label: KIND_LABELS[kind] }, items.map((category) => h('option',
          { value: category.id, selected: category.id === state.categoryId }, `${category.emoji} ${category.name}`)))
        : null;
    }));
  categorySelect.addEventListener('change', () => {
    state.categoryId = categorySelect.value;
    state.limit = PAGE_SIZE;
    update();
  });

  const clearFilters = () => {
    Object.assign(state, NO_FILTERS, { limit: PAGE_SIZE });
    search.value = '';
    monthSelect.value = '';
    categorySelect.value = '';
    update();
  };

  function renderResults() {
    const filtered = filterPayments(transactions, categoriesById, {
      query: state.query,
      month: state.month,
      categoryId: state.categoryId,
      merchant: state.focus?.merchant || null,
      kind: state.focus?.kind || null,
    });
    const active = Boolean(state.query.trim() || state.month || state.categoryId || state.focus);
    const out = [];

    if (state.focus) {
      out.push(h('div', { class: 'chips' }, h('button', {
        class: 'chip',
        type: 'button',
        'aria-label': `Zrušiť filter ${state.focus.label}`,
        onclick: () => {
          state.focus = null;
          state.limit = PAGE_SIZE;
          update();
        },
      }, h('span', {}, state.focus.label), icon('i-close', 'icon icon-small'))));
    }

    if (active) {
      const total = filtered.reduce((sum, tx) => sum + tx.amount, 0);
      out.push(h('div', { class: 'filter-summary' },
        h('span', { class: 'filter-count', role: 'status' }, filtered.length
          ? `${countPayments(filtered.length)} · spolu ${formatMoney(total, 'EUR', { signed: true })}`
          : 'Nič sa nenašlo'),
        h('button', { class: 'btn btn-plain btn-small', type: 'button', onclick: clearFilters }, 'Zrušiť filtre')));
    }

    if (!filtered.length) {
      out.push(h('section', { class: 'card empty' },
        h('div', { class: 'empty-icon' }, icon('i-search')),
        h('h2', {}, 'Žiadna platba nevyhovuje'),
        h('p', {}, 'Skús iné slovo alebo iný mesiac či kategóriu. Hľadať môžeš názov obchodníka, meno príjemcu, '
          + 'správu pre príjemcu alebo sumu (napr. 9,99).')));
      return out;
    }

    const sorted = [...filtered].sort(newestFirst);
    const shown = sorted.slice(0, state.limit);
    out.push(...monthGroups(shown, categoriesById, (tx) => showPayment(app, tx, categoriesById.get(tx.categoryId))));
    if (sorted.length > shown.length) {
      out.push(h('button', {
        class: 'btn btn-secondary btn-block',
        type: 'button',
        onclick: () => {
          state.limit += PAGE_SIZE;
          update();
        },
      }, `Zobraziť ďalšie (${sorted.length - shown.length})`));
    }
    if (!active) out.push(h('p', { class: 'hint' }, `Platieb v appke: ${transactions.length}.`));
    return out;
  }

  page.append(
    h('div', { class: 'filters' },
      h('label', { class: 'search' }, icon('i-search'), search),
      h('div', { class: 'filter-row' },
        h('label', { class: 'select-wrap' }, monthSelect, icon('i-chevron', 'icon icon-down')),
        h('label', { class: 'select-wrap' }, categorySelect, icon('i-chevron', 'icon icon-down')))),
    results,
  );
  update();
  return page;
}

async function showPayment(app, tx, category) {
  const choice = await dialog({
    title: transactionTitle(tx),
    content: keyValueList(transactionDetails(tx, category)),
    buttons: [
      { text: 'Zavrieť', value: null },
      { text: 'Zmeniť kategóriu', value: 'category', class: 'btn-primary' },
    ],
  });
  if (choice === 'category') await changeTransactionCategory(app, tx);
}
