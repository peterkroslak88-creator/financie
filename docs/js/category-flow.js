// Okná na zaraďovanie platieb: výber kategórie, otázka „Zapamätať pre všetky platby od …?“,
// pridanie, úprava a odstránenie kategórie a úprava tvojich pravidiel.
import { h, row, dialog, confirmDialog, toast, keyValueList } from './ui.js';
import { KIND_LABELS } from './defaults.js';
import { formatMoney, formatDate, formatDateTime } from './format.js';
import { countPayments, transactionTitle } from './transactions.js';
import { ruleProposal, ruleMatches, normalizeKeyword, displayKeyword } from './categorize.js';
import {
  CATEGORY_KINDS, NAME_MAX, DEFAULT_EMOJI, loadCategories, setManualCategory, rememberCategory,
  addCategory, updateCategory, deleteCategory, categoryUsage, validateCategoryName, updateRuleCategory, deleteRule,
} from './categories.js';

const BULLETS = '••••';
const KIND_NAMES = { expense: 'Výdavok', income: 'Príjem', transfer: 'Neráta sa' };

/** Zoznam kategórií v okne. Vráti id zvolenej kategórie alebo null. */
export function pickCategory({ categories, currentId = null, title = 'Vyber kategóriu', message }) {
  const option = (category, close) => {
    const el = row({
      lead: category.emoji,
      title: category.name,
      value: category.id === currentId ? '✓' : null,
      valueClass: 'positive',
      onClick: () => close(category.id),
    });
    if (category.id === currentId) el.setAttribute('aria-current', 'true');
    return el;
  };
  return dialog({
    title,
    message,
    className: 'dialog-picker',
    content: (close) => h('div', { class: 'picker' },
      CATEGORY_KINDS.map((kind) => {
        const items = categories.filter((category) => (category.kind || 'expense') === kind);
        if (!items.length) return null;
        return h('section', { class: 'picker-section' },
          h('h3', { class: 'picker-title' }, KIND_LABELS[kind]),
          h('div', { class: 'group' }, items.map((category) => option(category, close))));
      })),
    // Okno sa otvorí na začiatku zoznamu, prípadne pri doterajšej kategórii (nie dole pri tlačidle Zrušiť).
    initialFocus: (box) => box.querySelector('.picker [aria-current]') || box.querySelector('.picker .row-button'),
    buttons: [{ text: 'Zrušiť', value: null }],
  });
}

/** Zmena kategórie platby: výber kategórie, potom otázka, či si to zapamätať pre ďalšie platby. */
export async function changeTransactionCategory(app, tx) {
  const categories = await loadCategories(app.db);
  const chosen = await pickCategory({
    categories,
    currentId: tx.categoryId,
    title: transactionTitle(tx),
    message: `${formatDate(tx.date)} · ${formatMoney(tx.amount, tx.currency, { signed: true })}`,
  });
  if (!chosen) return false;
  const category = categories.find((item) => item.id === chosen);

  const proposal = ruleProposal(tx);
  if (proposal) {
    const answer = await askRemember(app.db, tx, proposal, category);
    if (answer.remember) {
      const { covered } = await rememberCategory(app.db, tx.id, answer.proposal, chosen);
      toast(covered
        ? `Zapamätané: ${category.emoji} ${category.name} – ${countPayments(covered)}.`
        : `Zaradené: ${category.emoji} ${category.name}. Pravidlo sa zatiaľ netýka žiadnej platby.`);
      app.refresh();
      return true;
    }
  }
  await setManualCategory(app.db, tx.id, chosen);
  toast(`Zaradené: ${category.emoji} ${category.name}.`);
  app.refresh();
  return true;
}

/** Koľko platieb by pravidlo zaradilo (ručne zaradené okrem práve menenej platby sa nerátajú). */
function countCovered(transactions, rule, currentId) {
  return transactions.filter((item) => (item.id === currentId || item.categorySource !== 'manual') && ruleMatches(rule, item)).length;
}

async function askRemember(db, tx, proposal, category) {
  const transactions = await db.getAll('transactions');
  const target = `${category.emoji} ${category.name}`;
  const buttons = [{ text: 'Zapamätať', value: 'remember', class: 'btn-primary' }, { text: 'Len túto platbu', value: 'once' }];

  if (proposal.type === 'counterparty') {
    const covered = countCovered(transactions, proposal, tx.id);
    const who = proposal.key
      ? `s účtom ${BULLETS} ${proposal.ibanLast4 || '????'}`
      : `s menom „${proposal.label}“`;
    const choice = await dialog({
      title: `Zapamätať pre všetky platby s „${proposal.label}“?`,
      message: `Appka zaradí do ${target} všetky odoslané aj prijaté platby ${who} – aj z budúcich výpisov. `
        + `Teraz sa to týka: ${countPayments(Math.max(covered, 1))}.`,
      buttons,
      stacked: true,
    });
    return { remember: choice === 'remember', proposal };
  }

  // Pravidlo podľa obchodníka: text, ktorý musí byť v názve obchodníka, sa dá upraviť.
  let text = proposal.label || proposal.pattern;
  let retry = false;
  for (;;) {
    const field = h('input', {
      class: 'field',
      type: 'text',
      value: text,
      autocomplete: 'off',
      autocapitalize: 'off',
      autocorrect: 'off',
      spellcheck: 'false',
      enterkeyhint: 'done',
      'aria-label': 'Text v názve obchodníka',
    });
    const info = h('p', { class: 'field-hint', 'aria-live': 'polite' });
    const refresh = () => {
      const pattern = normalizeKeyword(field.value);
      const tooShort = pattern.length < 2;
      info.className = tooShort ? 'field-error' : 'field-hint';
      if (tooShort) {
        info.textContent = 'Zadaj aspoň 2 písmená alebo číslice.';
        return;
      }
      const covered = countCovered(transactions, { type: 'merchant', pattern }, tx.id);
      info.textContent = covered ? `Teraz sa to týka: ${countPayments(covered)}.` : 'Na túto platbu sa tento text nehodí.';
    };
    field.addEventListener('input', refresh);
    refresh();

    const choice = await dialog({
      title: `Zapamätať pre všetky platby od „${proposal.label || proposal.pattern}“?`,
      message: `Appka zaradí do ${target} všetky platby kartou, v ktorých názve obchodníka je tento text – aj z budúcich výpisov:`,
      content: h('div', { class: 'dialog-field' }, field, info),
      initialFocus: retry ? field : null,
      enterValue: 'remember',
      buttons,
      stacked: true,
    });
    text = field.value;
    if (choice !== 'remember') return { remember: false };
    const pattern = normalizeKeyword(text);
    if (pattern.length >= 2) {
      return { remember: true, proposal: { ...proposal, pattern, label: displayKeyword(pattern, tx.merchant) } };
    }
    retry = true; // príliš krátky text – okno sa otvorí znova s kurzorom v políčku
  }
}

// ---------- Kategórie ----------

function kindPicker(selected) {
  const name = `kind-${Math.random().toString(36).slice(2, 8)}`;
  const el = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Druh kategórie' },
    CATEGORY_KINDS.map((kind) => h('label', { class: 'segment' },
      h('input', { type: 'radio', name, value: kind, checked: kind === selected }),
      h('span', {}, KIND_NAMES[kind]))));
  return { el, value: () => el.querySelector('input:checked')?.value || 'expense' };
}

/** Okno s názvom, ikonou a druhom kategórie. Vráti { action: 'save', values } | { action: 'delete' } | null. */
async function categoryForm({ category = null, categories }) {
  let values = { name: category?.name || '', emoji: category?.emoji || '', kind: category?.kind || 'expense' };
  let error = null;
  for (;;) {
    const nameField = h('input', {
      class: 'field', type: 'text', id: 'category-name', value: values.name, maxlength: String(NAME_MAX),
      autocomplete: 'off', enterkeyhint: 'done',
    });
    const emojiField = h('input', {
      class: 'field field-emoji', type: 'text', id: 'category-emoji', value: values.emoji, placeholder: DEFAULT_EMOJI,
      autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done',
    });
    const kind = kindPicker(values.kind);
    const errorText = error ? h('p', { class: 'field-error', role: 'alert' }, error) : null;
    nameField.addEventListener('input', () => errorText?.remove()); // po oprave názvu stará chyba zmizne
    const content = h('div', { class: 'form' },
      h('label', { class: 'field-label', for: 'category-name' }, 'Názov'),
      nameField,
      errorText,
      h('label', { class: 'field-label', for: 'category-emoji' }, 'Ikona (emoji)'),
      emojiField,
      h('span', { class: 'field-label' }, 'Druh'),
      kind.el,
      h('p', { class: 'field-hint' }, '„Neráta sa“ je pre presuny medzi vlastnými účtami – nepočítajú sa do výdavkov ani príjmov.'));

    const choice = await dialog({
      title: category ? 'Upraviť kategóriu' : 'Nová kategória',
      content,
      initialFocus: error || !category ? nameField : null,
      enterValue: 'save',
      buttons: category
        ? [
          { text: 'Uložiť', value: 'save', class: 'btn-primary' },
          { text: 'Odstrániť kategóriu', value: 'delete', class: 'btn-danger-plain' },
          { text: 'Zrušiť', value: null },
        ]
        : [{ text: 'Zrušiť', value: null }, { text: 'Pridať', value: 'save', class: 'btn-primary' }],
    });
    values = { name: nameField.value, emoji: emojiField.value, kind: kind.value() };
    if (choice === 'delete') return { action: 'delete' };
    if (choice !== 'save') return null;
    error = validateCategoryName(values.name, categories, category?.id ?? null);
    if (!error) return { action: 'save', values };
  }
}

export async function addCategoryFlow(app) {
  const categories = await loadCategories(app.db);
  const answer = await categoryForm({ categories });
  if (!answer) return;
  const category = await addCategory(app.db, answer.values);
  toast(`Pridaná kategória ${category.emoji} ${category.name}.`);
  app.refresh();
}

export async function editCategoryFlow(app, category) {
  const categories = await loadCategories(app.db);
  const answer = await categoryForm({ category, categories });
  if (!answer) return;
  if (answer.action === 'delete') {
    await deleteCategoryFlow(app, category);
    return;
  }
  const updated = await updateCategory(app.db, category.id, answer.values);
  toast(`Uložené: ${updated.emoji} ${updated.name}.`);
  app.refresh();
}

async function deleteCategoryFlow(app, category) {
  const usage = await categoryUsage(app.db, category.id);
  const consequences = [
    usage.payments ? `Platby v tejto kategórii (${countPayments(usage.payments)}) appka znova roztriedi alebo zostanú nezaradené.` : null,
    usage.rules ? `Tvoje pravidlá pre túto kategóriu (${usage.rules}) sa odstránia.` : null,
    'Platby z appky nezmiznú.',
  ].filter(Boolean);
  const confirmed = await confirmDialog({
    title: `Odstrániť kategóriu ${category.emoji} ${category.name}?`,
    message: consequences.join(' '),
    confirmText: 'Odstrániť',
    danger: true,
  });
  if (!confirmed) return;
  await deleteCategory(app.db, category.id);
  toast('Kategória je odstránená.');
  app.refresh();
}

// ---------- Tvoje pravidlá ----------

export function ruleTitle(rule) {
  return rule.label || rule.pattern || 'Pravidlo';
}

export function ruleScope(rule) {
  if (rule.type === 'merchant') return `Platby kartou, kde obchodník obsahuje „${rule.pattern}“`;
  return rule.ibanLast4
    ? `Odoslané aj prijaté platby s účtom ${BULLETS} ${rule.ibanLast4}`
    : `Odoslané aj prijaté platby s „${rule.label}“`;
}

export async function showRuleFlow(app, rule, { categories, covered }) {
  const category = categories.find((item) => item.id === rule.categoryId);
  const choice = await dialog({
    title: ruleTitle(rule),
    content: keyValueList([
      ['Platí pre', ruleScope(rule)],
      ['Kategória', category ? `${category.emoji} ${category.name}` : '–'],
      ['Zaradené platby', String(covered)],
      ['Vytvorené', formatDateTime(rule.createdAt)],
    ]),
    buttons: [
      { text: 'Zmeniť kategóriu', value: 'change', class: 'btn-primary' },
      { text: 'Odstrániť pravidlo', value: 'delete', class: 'btn-danger-plain' },
      { text: 'Zavrieť', value: null },
    ],
  });

  if (choice === 'change') {
    const chosen = await pickCategory({ categories, currentId: rule.categoryId, title: `Kategória pre „${ruleTitle(rule)}“` });
    if (!chosen || chosen === rule.categoryId) return;
    await updateRuleCategory(app.db, rule.id, chosen);
    const next = categories.find((item) => item.id === chosen);
    toast(`Pravidlo teraz zaraďuje do ${next.emoji} ${next.name}.`);
    app.refresh();
  } else if (choice === 'delete') {
    const confirmed = await confirmDialog({
      title: 'Odstrániť pravidlo?',
      message: 'Platby, ktoré pravidlo zaradilo, appka roztriedi znova podľa vstavaných pravidiel – niektoré môžu zostať nezaradené.',
      confirmText: 'Odstrániť',
      danger: true,
    });
    if (!confirmed) return;
    await deleteRule(app.db, rule.id);
    toast('Pravidlo je odstránené.');
    app.refresh();
  }
}
