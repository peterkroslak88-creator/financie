// Obrazovka Prehľad: za vybraný mesiac príjmy, výdavky a rozdiel, porovnanie s predchádzajúcim mesiacom,
// graf výdavkov podľa kategórií, obchodníci, u ktorých míňaš najviac, a postrehy (počítané priamo v appke).
// Nižšie účty a importované výpisy.
import { h, icon, viewHeader, note, group, row, dialog, confirmDialog, toast, keyValueList } from '../ui.js';
import {
  formatMoney, formatDate, formatDateTime, formatMonth, formatMonthRelative, capitalize, plural,
} from '../format.js';
import { importButton } from '../import-flow.js';
import { chooseBackupFile } from '../backup-flow.js';
import { isIos, isStandalone } from '../storage.js';
import { deleteImport } from '../import/importer.js';
import { countPayments, KIND_INFO } from '../transactions.js';
import { loadCategories } from '../categories.js';
import { buildOverview, INCREASE_MIN, INCREASE_RATIO, SMALL_PAYMENT, SMALL_REPEAT } from '../analysis.js';
import { NO_CATEGORY } from '../payment-filter.js';
import { openPayments } from './payments.js';

const BULLETS = '••••';

// Ručne vybraný mesiac. Kým nie je vybraný žiadny, ukazuje sa posledný celý mesiac.
let chosenMonth = null;

export function resetOverviewMonth() {
  chosenMonth = null;
}

export async function renderOverview(app) {
  const [transactions, imports, accounts, categories] = await Promise.all([
    app.db.getAll('transactions'),
    app.db.getAll('imports'),
    app.db.getAll('accounts'),
    loadCategories(app.db),
  ]);
  const page = h('div', { class: 'stack' }, viewHeader('Prehľad'));
  if (isIos() && !isStandalone()) page.append(installNote());

  if (!transactions.length) {
    page.append(
      h('section', { class: 'card empty' },
        h('img', { class: 'empty-art', src: 'icons/icon.svg', alt: '', width: '88', height: '88' }),
        h('h2', {}, 'Vitaj vo Finančnom analytikovi'),
        h('p', {}, 'Nahraj mesačný výpis z Tatra banky (PDF) a appka ti ukáže, kam idú tvoje peniaze.'),
        importButton(),
        h('p', { class: 'hint' }, 'Výpis si stiahneš v Internet bankingu Tatra banky. Na iPhone ho vyberieš v appke Súbory.'),
        // Po výmene telefónu alebo vymazaní ikony je appka prázdna – dáta sa vrátia zo zálohy.
        h('button', { class: 'btn btn-plain btn-block empty-restore', type: 'button', onclick: chooseBackupFile },
          icon('i-upload'), 'Obnoviť zo zálohy')),
      privacyNote(),
    );
    return page;
  }

  const overview = buildOverview({ transactions, categories, imports, month: chosenMonth });
  const uncategorized = transactions.filter((tx) => !tx.categoryId).length;

  page.append(monthSwitcher(app, overview));
  if (!overview.complete) {
    page.append(note({
      tone: 'warning',
      iconName: 'i-warning',
      title: `${capitalize(formatMonth(overview.month))} nie je v appke celý`,
      text: 'Chýba výpis za tento mesiac alebo jeho časť. Sú tu len platby, ktoré banka zaúčtovala až v ďalšom výpise, '
        + 'preto súčty nie sú úplné a mesiac sa neporovnáva.',
    }));
  }
  page.append(summaryCard(overview));
  if (uncategorized) {
    page.append(group(null, [row({
      lead: '📥',
      title: 'Nezaradené platby',
      subtitle: 'Ťukni a roztrieď ich – prehľad bude presnejší',
      value: String(uncategorized),
      valueClass: 'warning',
      onClick: () => { window.location.hash = '#/nezaradene'; },
    })]));
  }
  page.append(categoryChart(app, overview));
  const merchants = merchantsGroup(app, overview);
  if (merchants) page.append(merchants);
  page.append(...insights(app, overview, categories));

  imports.sort((a, b) => (b.periodTo || '').localeCompare(a.periodTo || '') || b.importedAt.localeCompare(a.importedAt));
  // Účet, ktorého všetky výpisy boli odstránené, sa už nezobrazuje.
  const activeAccounts = accounts.filter((account) => imports.some((record) => record.accountId === account.id));
  page.append(h('h2', { class: 'section-title' }, 'Výpisy a účty'));
  if (activeAccounts.length) page.append(group('Účty', activeAccounts.map((account) => accountRow(account, imports))));
  page.append(
    group('Importované výpisy', imports.map((record) => row({
      lead: '📄',
      title: periodLabel(record),
      subtitle: `Výpis č. ${record.statementNumber ?? '?'} · ${countPayments(record.added)} · ${checkShort(record.checkStatus)}`,
      onClick: () => showImportDetail(app, record),
    })), 'Ťukni na výpis, ak chceš vidieť podrobnosti alebo ho z appky odstrániť.'),
    importButton('Importovať ďalší výpis'),
    privacyNote(),
  );
  return page;
}

// ---------- Výber mesiaca ----------

function monthSwitcher(app, overview) {
  const months = overview.months; // od najnovšieho
  const index = months.findIndex((entry) => entry.month === overview.month);
  const older = months[index + 1]?.month || null;
  const newer = index > 0 ? months[index - 1].month : null;
  const go = (month) => {
    if (!month || month === overview.month) return;
    chosenMonth = month;
    app.refresh();
  };
  return h('div', { class: 'month-switch' },
    h('button', {
      class: 'month-step', type: 'button', disabled: !older, onclick: () => go(older),
      'aria-label': older ? `Predchádzajúci mesiac: ${formatMonth(older)}` : 'Predchádzajúci mesiac',
    }, icon('i-chevron', 'icon icon-back')),
    h('label', { class: 'month-current' },
      h('span', { class: 'month-name' }, capitalize(formatMonth(overview.month))),
      icon('i-chevron', 'icon icon-down'),
      h('select', { class: 'month-select', 'aria-label': 'Vybrať mesiac', onchange: (event) => go(event.target.value) },
        months.map(({ month, complete }) => h('option', { value: month, selected: month === overview.month },
          `${capitalize(formatMonth(month))}${complete ? '' : ' (neúplný)'}`)))),
    h('button', {
      class: 'month-step', type: 'button', disabled: !newer, onclick: () => go(newer),
      'aria-label': newer ? `Nasledujúci mesiac: ${formatMonth(newer)}` : 'Nasledujúci mesiac',
    }, icon('i-chevron')));
}

// ---------- Súčty a porovnanie ----------

function previousName(overview) {
  return formatMonthRelative(overview.previousMonth, overview.month);
}

/** Prečo sa mesiac nedá porovnať s predchádzajúcim (alebo null, ak sa dá). */
function noComparisonReason(overview) {
  if (overview.comparable) return null;
  if (!overview.complete) return `${capitalize(formatMonth(overview.month))} nie je v appke celý.`;
  const name = previousName(overview);
  if (!overview.previousInApp) return `Výpis za ${name} v appke nie je – porovnanie pribudne po jeho importe.`;
  return `${capitalize(name)} nie je v appke celý – porovnanie pribudne po importe jeho výpisu.`;
}

function summaryCard(overview) {
  const { current, previous } = overview;
  const name = previousName(overview);
  const balanceTone = current.balance > 0 ? 'positive' : current.balance < 0 ? 'negative' : '';
  return h('section', { class: 'card summary' },
    h('p', { class: 'summary-label' }, 'Výdavky'),
    h('p', { class: 'summary-hero' }, formatMoney(current.expenses)),
    expenseComparison(overview),
    h('div', { class: 'summary-grid' },
      stat('Príjmy', formatMoney(current.income), previous ? `za ${name} ${formatMoney(previous.income)}` : null),
      stat('Rozdiel', formatMoney(current.balance, 'EUR', { signed: true }),
        previous ? `za ${name} ${formatMoney(previous.balance, 'EUR', { signed: true })}` : null, balanceTone)),
    current.notCounted.count
      ? h('p', { class: 'summary-foot' }, `Nerátajú sa (prevody medzi vlastnými účtami a pod.): ${countPayments(current.notCounted.count)}, `
        + `${formatMoney(current.notCounted.amount, 'EUR', { signed: true })}.`)
      : null);
}

function expenseComparison(overview) {
  const { current, previous } = overview;
  if (!overview.comparable) {
    return overview.complete ? h('p', { class: 'delta' }, noComparisonReason(overview)) : null;
  }
  const name = previousName(overview);
  const diff = current.expenses - previous.expenses;
  if (diff === 0) return h('p', { class: 'delta' }, `Rovnako ako za ${name}.`);
  const more = diff > 0;
  return h('p', { class: `delta ${more ? 'delta-bad' : 'delta-good'}` },
    `${more ? '▲' : '▼'} o ${formatMoney(Math.abs(diff))} ${more ? 'viac' : 'menej'} ako za ${name} (${formatMoney(previous.expenses)})`);
}

function stat(label, value, sub, tone) {
  return h('div', { class: 'stat' },
    h('span', { class: 'stat-label' }, label),
    h('span', { class: `stat-value${tone ? ` ${tone}` : ''}` }, value),
    sub ? h('span', { class: 'stat-sub' }, sub) : null);
}

// ---------- Graf výdavkov podľa kategórií ----------

function categoryChart(app, overview) {
  const title = 'Výdavky podľa kategórií';
  const entries = overview.categories;
  if (!entries.length) {
    return group(title, [row({ lead: '🎉', title: 'Žiadne výdavky', subtitle: 'V tomto mesiaci appka nenašla žiadne výdavky.' })]);
  }
  const max = entries[0].amount;
  const name = previousName(overview);
  return group(title, entries.map((entry) => barRow({
    lead: entry.category ? entry.category.emoji : '📥',
    name: entry.category ? entry.category.name : 'Nezaradené',
    value: formatMoney(entry.amount),
    share: entry.amount / max,
    other: !entry.category,
    note: [changeText(entry.amount, entry.previousAmount, name), countPayments(entry.count)].filter(Boolean).join(' · '),
    onClick: () => openPayments(app, { month: overview.month, categoryId: entry.categoryId ?? NO_CATEGORY }),
  })), overview.comparable
    ? `Dĺžka pruhu ukazuje sumu. Pod ním je porovnanie s mesiacom ${name}. Ťukni na kategóriu a uvidíš jej platby.`
    : 'Dĺžka pruhu ukazuje sumu. Ťukni na kategóriu a uvidíš jej platby.');
}

function changeText(amount, previousAmount, name) {
  if (previousAmount === null || previousAmount === undefined) return null;
  if (previousAmount === 0) return `za ${name} nič`;
  const diff = amount - previousAmount;
  if (diff === 0) return `rovnako ako za ${name}`;
  return `o ${formatMoney(Math.abs(diff))} ${diff > 0 ? 'viac' : 'menej'} ako za ${name}`;
}

/** Riadok grafu: názov a suma, pod nimi vodorovný pruh (dĺžka = suma) a porovnanie. */
function barRow({ lead, name, value, share, other, note: noteText, onClick }) {
  const fill = h('span', { class: `bar-fill${other ? ' bar-other' : ''}` });
  fill.style.width = `${Math.max(1, Math.round(share * 1000) / 10)}%`; // šírka cez CSSOM (CSP nepovoľuje atribút style)
  return h('button', { class: 'row row-button has-lead bar-row', type: 'button', onclick: onClick },
    h('span', { class: 'row-lead', 'aria-hidden': 'true' }, lead),
    h('span', { class: 'row-main' },
      h('span', { class: 'bar-head' },
        h('span', { class: 'row-title' }, name),
        h('span', { class: 'bar-value' }, value)),
      h('span', { class: 'bar-track', 'aria-hidden': 'true' }, fill),
      noteText ? h('span', { class: 'row-subtitle' }, noteText) : null));
}

// ---------- Obchodníci ----------

function merchantsGroup(app, overview) {
  if (!overview.merchants.length) return null;
  return group('Kde míňaš najviac', overview.merchants.map((merchant) => row({
    lead: merchant.category?.emoji || KIND_INFO[merchant.kind]?.emoji || '💳',
    title: merchant.label,
    subtitle: `${countPayments(merchant.count)} · ${merchant.category ? merchant.category.name : 'Nezaradené'}`,
    value: formatMoney(merchant.amount),
    valueClass: 'amount',
    onClick: () => openPayments(app, { month: overview.month, focus: { label: merchant.label, merchant: merchant.key } }),
  })), 'Obchodníci a príjemcovia, ktorým v tomto mesiaci odišlo najviac peňazí.');
}

// ---------- Postrehy ----------

function insights(app, overview, categories) {
  return [
    h('h2', { class: 'section-title' }, 'Postrehy'),
    increasesGroup(app, overview),
    subscriptionsGroup(app, overview),
    smallPaymentsGroup(app, overview),
    cashGroup(app, overview, categories),
  ];
}

function increasesGroup(app, overview) {
  const title = 'Výdavky výrazne stúpli';
  const rule = `Ukazujú sa kategórie, kde výdavky stúpli aspoň o ${formatMoney(INCREASE_MIN)} a zároveň o ${Math.round(INCREASE_RATIO * 100)} %.`;
  if (!overview.comparable) {
    return group(title, [row({ iconName: 'i-info', title: 'Zatiaľ sa nedá porovnať', subtitle: noComparisonReason(overview) })]);
  }
  const name = previousName(overview);
  if (!overview.increases.length) {
    return group(title, [row({ lead: '👍', title: 'Žiadna kategória výrazne nestúpla', subtitle: `V porovnaní s mesiacom ${name}.` })], rule);
  }
  return group(title, overview.increases.map((entry) => row({
    lead: entry.category.emoji,
    title: entry.category.name,
    subtitle: `za ${name} ${entry.previousAmount ? formatMoney(entry.previousAmount) : 'nič'} → teraz ${formatMoney(entry.amount)}`,
    value: formatMoney(entry.increase, 'EUR', { signed: true }),
    valueClass: 'amount',
    onClick: () => openPayments(app, { month: overview.month, categoryId: entry.categoryId }),
  })), rule);
}

function subscriptionsGroup(app, overview) {
  const title = 'Pravdepodobné predplatné';
  const found = overview.subscriptions;
  if (!found.length) {
    return group(title, [row({
      lead: '🔍',
      title: 'Zatiaľ žiadne',
      subtitle: 'Predplatné appka spozná, keď u rovnakého obchodníka platíš podobnú sumu aspoň 2 mesiace po sebe.',
    })]);
  }
  const yearly = found.reduce((sum, item) => sum + item.yearly, 0);
  return group(title, found.map((item) => row({
    lead: item.category?.emoji || '🔁',
    title: item.label,
    subtitle: `${formatMoney(item.monthly)} mesačne · ${plural(item.months, 'mesiac', 'mesiace', 'mesiacov')} po sebe`,
    value: [formatMoney(item.yearly), h('span', { class: 'row-value-sub' }, 'ročne')],
    valueClass: 'amount',
    onClick: () => openPayments(app, { focus: { label: item.label, merchant: item.key } }),
  })), `Spolu ročne ${formatMoney(yearly)} (12 × posledná platba). Rovnaký obchodník a podobná suma každý mesiac – `
    + 'over si, či ide naozaj o predplatné.');
}

function smallPaymentsGroup(app, overview) {
  const title = 'Opakované drobné platby';
  const found = overview.smallPayments;
  const rule = `Aspoň ${SMALL_REPEAT} platby do ${formatMoney(SMALL_PAYMENT)} u rovnakého obchodníka v jednom mesiaci (napr. dobíjanie, parkovanie, káva).`;
  if (!found.length) {
    return group(title, [row({ lead: '✅', title: 'Žiadne v tomto mesiaci', subtitle: rule })]);
  }
  const total = found.reduce((sum, item) => sum + item.amount, 0);
  return group(title, found.map((item) => row({
    lead: item.category?.emoji || KIND_INFO[item.kind]?.emoji || '🪙',
    title: item.label,
    subtitle: `${countPayments(item.count)} do ${formatMoney(SMALL_PAYMENT)}`,
    value: formatMoney(item.amount),
    valueClass: 'amount',
    onClick: () => openPayments(app, { month: overview.month, focus: { label: item.label, merchant: item.key } }),
  })), `Spolu ${formatMoney(total)} za mesiac. ${rule}`);
}

function cashGroup(app, overview) {
  const title = 'Výbery hotovosti';
  const { cash, current } = overview;
  if (!cash.count) {
    return group(title, [row({ lead: '✅', title: 'Žiadne výbery z bankomatu', subtitle: 'V tomto mesiaci nebol žiadny výber hotovosti z účtu.' })]);
  }
  const share = current.expenses > 0 ? Math.round((cash.amount / current.expenses) * 100) : null;
  return group(title, [row({
    lead: '💶',
    title: plural(cash.count, 'výber z bankomatu', 'výbery z bankomatu', 'výberov z bankomatu'),
    subtitle: share !== null ? `${share} % výdavkov v tomto mesiaci` : null,
    value: formatMoney(cash.amount),
    valueClass: 'amount',
    onClick: () => openPayments(app, { month: overview.month, focus: { label: 'Výbery z bankomatu', kind: 'atm' } }),
  })], 'Na čo sa hotovosť minula, appka nevie – tieto peniaze ďalej nerozdelí.');
}

// ---------- Výpisy a účty ----------

/**
 * Appka otvorená na iPhone v prehliadači, nie z plochy: ako ju pridať na plochu. Dáta v prehliadači a v appke
 * na ploche sú na iPhone oddelené a prehliadač ich môže po čase vymazať – preto importovať až v appke na ploche.
 */
function installNote() {
  return h('div', { class: 'note note-warning install-note' },
    icon('i-warning'),
    h('div', {},
      h('strong', {}, 'Pridaj si appku na plochu'),
      h('ol', {},
        h('li', {}, 'Ťukni na ', icon('i-share', 'icon icon-inline'), ' Zdieľať (v novšom iOS je v ponuke •••).'),
        h('li', {}, 'Vyber Pridať na plochu a ťukni na Pridať.'),
        h('li', {}, 'Appku potom otváraj ikonou Financie na ploche.')),
      h('p', {}, 'Výpisy importuj až v appke na ploche. Dáta tu v prehliadači sú od nej oddelené a prehliadač ich môže po čase vymazať.')));
}

function privacyNote() {
  return note({
    iconName: 'i-shield',
    title: 'Tvoje dáta zostávajú v tomto zariadení',
    text: 'Výpis sa číta priamo v telefóne. Appka nič neodosiela, nemá server ani sledovanie a nikdy nežiada prihlasovacie údaje do banky.',
  });
}

function accountRow(account, imports) {
  const latest = imports.find((record) => record.accountId === account.id && record.closingBalance !== null && record.closingBalance !== undefined);
  return row({
    lead: '🏦',
    title: account.type || 'Účet',
    subtitle: `${account.bank} · ${BULLETS} ${account.last4 || '????'}`,
    value: latest
      ? [formatMoney(latest.closingBalance, latest.currency), h('span', { class: 'row-value-sub' }, `k ${formatDate(latest.periodTo)}`)]
      : null,
    valueClass: 'amount',
  });
}

/** "Október 2026", ak výpis pokrýva jeden mesiac, inak "01.10.2026 – 15.11.2026". */
function periodLabel(record) {
  const { periodFrom: from, periodTo: to } = record;
  if (from && to && from.slice(0, 7) === to.slice(0, 7) && from.endsWith('-01')) return capitalize(formatMonth(to.slice(0, 7)));
  if (from && to) return `${formatDate(from)} – ${formatDate(to)}`;
  return to ? `Výpis k ${formatDate(to)}` : 'Výpis';
}

function checkShort(status) {
  if (status === 'ok') return 'súčty sedia ✓';
  if (status === 'missing') return 'bez kontroly súčtov';
  return 'súčty nesedia ⚠︎';
}

function checkLong(record) {
  if (record.checkStatus === 'ok') return '✓ sedí';
  if (record.checkStatus === 'missing') return 'súhrn vo výpise chýbal';
  return '⚠︎ nesedela – importované aj tak';
}

async function showImportDetail(app, record) {
  const choice = await dialog({
    title: `Výpis č. ${record.statementNumber ?? '?'}`,
    content: keyValueList([
      ['Obdobie', record.periodFrom ? `${formatDate(record.periodFrom)} – ${formatDate(record.periodTo)}` : formatDate(record.periodTo)],
      ['Účet', `${BULLETS} ${record.accountLast4 || '????'}`],
      ['Platby z tohto importu', String(record.added)],
      record.duplicates ? ['Preskočené (už boli v appke)', String(record.duplicates)] : null,
      ['Kontrola so súhrnom SPOLU', checkLong(record)],
      record.closingBalance !== null && record.closingBalance !== undefined
        ? ['Zostatok na účte', formatMoney(record.closingBalance, record.currency)] : null,
      ['Importované', formatDateTime(record.importedAt)],
    ]),
    buttons: [
      { text: 'Odstrániť', value: 'delete', class: 'btn-danger-plain' },
      { text: 'Zavrieť', value: null, class: 'btn-primary' },
    ],
  });
  if (choice !== 'delete') return;

  const confirmed = await confirmDialog({
    title: 'Odstrániť tento výpis z appky?',
    message: `Platby z tohto importu sa z appky vymažú (${countPayments(record.added)}). Výpis môžeš neskôr importovať znova.`,
    confirmText: 'Odstrániť',
    danger: true,
  });
  if (!confirmed) return;
  const removed = await deleteImport(app.db, record.id);
  toast(`Výpis je odstránený (${countPayments(removed)}).`);
  app.refresh();
}
