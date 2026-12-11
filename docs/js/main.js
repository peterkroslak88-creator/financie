// Spustenie appky: otvorí databázu, zobrazí obrazovky a zapne offline režim.

import { Database, DB_VERSION } from './db.js';
import { APP_VERSION, BUILD_ID } from './version.js';
import { h, icon, showBanner } from './ui.js';
import { registerServiceWorker } from './sw-register.js';
import { requestPersistentStorage } from './storage.js';
import { setupImport } from './import-flow.js';
import { setupBackup, remindBackup } from './backup-flow.js';
import { ensureCategorized } from './categories.js';
import { renderOverview, resetOverviewMonth } from './views/overview.js';
import { renderPayments, resetPaymentFilters } from './views/payments.js';
import { renderCategories } from './views/categories.js';
import { renderUncategorized } from './views/uncategorized.js';
import { renderSettings } from './views/settings.js';

// `tab` = ktorá záložka v spodnej navigácii svieti (pre obrazovky, ktoré nemajú vlastnú záložku).
const ROUTES = {
  prehlad: { title: 'Prehľad', render: renderOverview },
  platby: { title: 'Platby', render: renderPayments },
  kategorie: { title: 'Kategórie', render: renderCategories },
  nezaradene: { title: 'Nezaradené platby', render: renderUncategorized, tab: 'kategorie' },
  nastavenia: { title: 'Nastavenia', render: renderSettings },
};
const DEFAULT_ROUTE = 'prehlad';

const app = {
  db: null,
  version: { app: APP_VERSION, build: BUILD_ID, db: DB_VERSION },
  refresh: () => render({ keepScroll: true }),
  // Po obnove zo zálohy alebo vymazaní dát: zabudne vybraný mesiac a filtre platieb.
  resetViews: () => {
    resetOverviewMonth();
    resetPaymentFilters();
  },
};

function currentRouteName() {
  const name = window.location.hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  return Object.prototype.hasOwnProperty.call(ROUTES, name) ? name : DEFAULT_ROUTE;
}

let renderTicket = 0;

async function render({ keepScroll = false } = {}) {
  const ticket = (renderTicket += 1);
  const name = currentRouteName();
  const route = ROUTES[name];

  for (const tab of document.querySelectorAll('.tab')) {
    if (tab.dataset.route === (route.tab || name)) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  document.title = `${route.title} – Finančný analytik`;

  let content;
  try {
    content = await route.render(app);
  } catch (err) {
    console.error(err);
    content = errorCard(err);
  }
  if (ticket !== renderTicket) return; // medzitým sa otvorila iná obrazovka
  document.getElementById('view').replaceChildren(content);
  if (!keepScroll) window.scrollTo(0, 0);
}

function errorCard(err) {
  return h('section', { class: 'card empty' },
    h('div', { class: 'empty-icon warning' }, icon('i-warning')),
    h('h2', {}, 'Niečo sa nepodarilo'),
    h('p', {}, err?.message || String(err)),
    h('button', { class: 'btn btn-secondary btn-block', type: 'button', onclick: () => render() }, 'Skúsiť znova'));
}

function showFatal(err) {
  document.getElementById('view').replaceChildren(
    h('section', { class: 'card empty' },
      h('div', { class: 'empty-icon warning' }, icon('i-warning')),
      h('h2', {}, 'Appku sa nepodarilo spustiť'),
      h('p', {}, err?.message || String(err)),
      h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => window.location.reload() }, 'Skúsiť znova')),
  );
}

async function start() {
  try {
    app.db = new Database();
    await app.db.ready();
  } catch (err) {
    console.error(err);
    showFatal(err);
    return;
  }

  // Po aktualizácii appky (napr. nové vstavané pravidlá) sa platby roztriedia znova; ručné zaradenie zostane.
  await ensureCategorized(app.db).catch((err) => console.warn('Triedenie platieb:', err));

  setupImport(app);
  setupBackup(app);
  window.addEventListener('hashchange', () => render());
  await render();

  // Pripomienka zálohy pri otvorení appky (žiadna záloha alebo staršia ako 30 dní). iPhone appku z plochy
  // často nespustí odznova, len ju prebudí z pozadia – preto sa to skontroluje aj pri návrate do appky.
  const checkBackup = () => remindBackup(app).catch((err) => console.warn('Pripomienka zálohy:', err));
  checkBackup();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkBackup();
  });

  requestPersistentStorage(app.db).catch((err) => console.warn('Trvalé úložisko:', err));

  registerServiceWorker({
    onUpdateReady(applyUpdate) {
      showBanner({
        id: 'update',
        iconName: 'i-refresh',
        text: 'Je pripravená nová verzia appky. Tvoje dáta zostanú zachované.',
        actionText: 'Aktualizovať',
        onAction: applyUpdate,
      });
    },
  }).catch((err) => console.warn('Offline režim sa nepodarilo zapnúť:', err));
}

start();
