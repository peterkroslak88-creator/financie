// Obrazovka Kategórie: nezaradené platby, kategórie (pridať, upraviť, odstrániť) a tvoje pravidlá.
import { h, icon, viewHeader, group, row } from '../ui.js';
import { KIND_LABELS } from '../defaults.js';
import { CATEGORY_KINDS, loadCategories } from '../categories.js';
import { addCategoryFlow, editCategoryFlow, showRuleFlow, ruleTitle, ruleScope } from '../category-flow.js';

export async function renderCategories(app) {
  const [categories, transactions, rules] = await Promise.all([
    loadCategories(app.db),
    app.db.getAll('transactions'),
    app.db.getAll('rules'),
  ]);

  const perCategory = new Map();
  const perRule = new Map();
  let uncategorized = 0;
  for (const tx of transactions) {
    if (tx.categoryId) perCategory.set(tx.categoryId, (perCategory.get(tx.categoryId) || 0) + 1);
    else uncategorized += 1;
    if (tx.ruleId) perRule.set(tx.ruleId, (perRule.get(tx.ruleId) || 0) + 1);
  }

  const page = h('div', { class: 'stack' }, viewHeader('Kategórie'));

  if (transactions.length) {
    page.append(group(null, [row({
      lead: uncategorized ? '📥' : '✅',
      title: 'Nezaradené platby',
      subtitle: uncategorized ? 'Ťukni a roztrieď ich do kategórií' : 'Všetky platby majú kategóriu',
      value: String(uncategorized),
      valueClass: uncategorized ? 'warning' : null,
      onClick: () => { window.location.hash = '#/nezaradene'; },
    })]));
  }

  for (const kind of CATEGORY_KINDS) {
    const items = categories.filter((category) => (category.kind || 'expense') === kind);
    if (!items.length) continue;
    page.append(group(KIND_LABELS[kind], items.map((category) => row({
      lead: category.emoji,
      title: category.name,
      value: perCategory.get(category.id) ? String(perCategory.get(category.id)) : null,
      onClick: () => editCategoryFlow(app, category),
    }))));
  }

  page.append(h('button', { class: 'btn btn-secondary btn-block', type: 'button', onclick: () => addCategoryFlow(app) },
    icon('i-plus'), 'Pridať kategóriu'));

  const sortedRules = [...rules].sort((a, b) => ruleTitle(a).localeCompare(ruleTitle(b), 'sk'));
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  page.append(group('Moje pravidlá',
    sortedRules.length
      ? sortedRules.map((rule) => {
        const category = categoryById.get(rule.categoryId);
        return row({
          lead: category?.emoji || '❔',
          title: ruleTitle(rule),
          subtitle: `${ruleScope(rule)} → ${category ? category.name : '–'}`,
          value: perRule.get(rule.id) ? String(perRule.get(rule.id)) : null,
          onClick: () => showRuleFlow(app, rule, { categories, covered: perRule.get(rule.id) || 0 }),
        });
      })
      : [row({ lead: '💡', title: 'Zatiaľ žiadne', subtitle: 'Pravidlo vznikne, keď platbe zmeníš kategóriu a zvolíš Zapamätať.' })],
    'Tvoje pravidlá majú prednosť pred vstavanými pravidlami appky pre bežné obchody a služby '
      + '(Tesco, Lidl, Billa, dm, Slovnaft, Bolt, O2, Netflix…). Ťuknutím na kategóriu ju premenuješ alebo odstrániš.'));

  if (transactions.length) page.append(h('p', { class: 'hint' }, `Zaradené platby: ${transactions.length - uncategorized} z ${transactions.length}.`));
  return page;
}
