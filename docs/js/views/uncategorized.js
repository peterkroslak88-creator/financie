// Obrazovka Nezaradené: platby bez kategórie na rýchle roztriedenie.
// Ťuknutie na platbu hneď otvorí výber kategórie a otázku „Zapamätať“.
import { h, icon, viewHeader } from '../ui.js';
import { changeTransactionCategory } from '../category-flow.js';
import { monthGroups } from './payment-list.js';

export async function renderUncategorized(app) {
  const [transactions, categoryList] = await Promise.all([app.db.getAll('transactions'), app.db.getAll('categories')]);
  const items = transactions.filter((tx) => !tx.categoryId);
  const page = h('div', { class: 'stack' },
    h('a', { class: 'back-link', href: '#/kategorie' }, icon('i-chevron', 'icon icon-back'), 'Kategórie'),
    viewHeader('Nezaradené'));

  if (!items.length) {
    page.append(h('section', { class: 'card empty' },
      h('div', { class: 'empty-icon' }, icon('i-check')),
      h('h2', {}, transactions.length ? 'Všetko je zaradené' : 'Zatiaľ žiadne platby'),
      h('p', {}, transactions.length
        ? 'Každá platba má kategóriu. Nové nezaradené platby sa tu objavia po ďalšom importe.'
        : 'Po importe výpisu tu nájdeš platby, ktoré appka nevedela zaradiť sama.'),
      h('a', { class: 'btn btn-secondary btn-block', href: transactions.length ? '#/platby' : '#/prehlad' },
        transactions.length ? 'Zobraziť platby' : 'Prejsť na Prehľad')));
    return page;
  }

  const categories = new Map(categoryList.map((category) => [category.id, category]));
  page.append(
    h('p', { class: 'lead-text' }, 'Ťukni na platbu a vyber kategóriu. Keď zvolíš Zapamätať, appka zaradí aj ďalšie platby '
      + 'od rovnakého obchodníka alebo s rovnakým účtom – aj v budúcich výpisoch.'),
    ...monthGroups(items, categories, (tx) => changeTransactionCategory(app, tx)),
  );
  return page;
}
