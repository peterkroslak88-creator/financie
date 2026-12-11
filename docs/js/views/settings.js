// Obrazovka Nastavenia: záloha a obnova, upozornenie pri mazaní ikony, súkromie, úložisko,
// vymazanie všetkých dát a verzia appky.
import { h, icon, viewHeader, group, row, note, toast } from '../ui.js';
import { storageStatus, requestPersistentStorage, isStandalone } from '../storage.js';
import { formatBytes, formatDateTime } from '../format.js';
import { backupReminder, BACKUP_REMINDER_DAYS } from '../backup.js';
import { startBackup, chooseBackupFile, startWipe } from '../backup-flow.js';

export async function renderSettings(app) {
  const [status, lastBackupAt, transactionCount] = await Promise.all([
    storageStatus(),
    app.db.getMeta('lastBackupAt', null),
    app.db.count('transactions'),
  ]);

  return h('div', { class: 'stack' },
    viewHeader('Nastavenia'),
    backupSection(app, lastBackupAt, transactionCount),
    note({
      tone: 'warning',
      iconName: 'i-warning',
      title: 'Pozor pri mazaní ikony',
      text: 'Ak vymažeš ikonu appky z plochy, iPhone vymaže aj všetky jej dáta. Predtým si urob zálohu.',
    }),
    group('Súkromie', [
      row({
        iconName: 'i-shield',
        title: 'Dáta sú len v tomto zariadení',
        subtitle: 'Appka nemá server, nič neodosiela a nesleduje ťa. Prehliadač má navyše zakázané akékoľvek spojenie mimo adresy appky.',
      }),
    ]),
    storageSection(app, status),
    h('section', { class: 'group-block' },
      h('h2', { class: 'group-title' }, 'Vymazanie dát'),
      h('button', { class: 'btn btn-danger-soft btn-block', type: 'button', onclick: () => startWipe(app) },
        icon('i-trash'), 'Vymazať všetky dáta'),
      h('p', { class: 'group-footer' },
        'Vymaže z tohto zariadenia platby, výpisy, kategórie aj pravidlá. Súbory záloh uložené v Súboroch zostanú.')),
    group('O appke', [
      row({ title: 'Verzia', value: `${app.version.app} (${app.version.build})` }),
      row({ title: 'Verzia databázy', value: String(app.version.db) }),
      row({ title: 'Spustená z plochy', value: isStandalone() ? 'Áno' : 'Nie' }),
    ]));
}

function backupSection(app, lastBackupAt, transactionCount) {
  const reminder = backupReminder({ lastBackupAt, hasData: transactionCount > 0 });
  const subtitle = reminder?.kind === 'old'
    ? `Je staršia ako ${BACKUP_REMINDER_DAYS} dní – urob novú.`
    : reminder?.kind === 'never' ? 'Dáta v appke zatiaľ nie sú zálohované.' : null;

  return h('div', { class: 'stack' },
    group('Záloha', [
      row({
        iconName: reminder ? 'i-warning' : 'i-check',
        title: 'Posledná záloha',
        subtitle,
        value: lastBackupAt ? formatDateTime(lastBackupAt) : 'Žiadna',
        valueClass: reminder ? 'warning' : null,
      }),
    ], 'Záloha je jeden súbor so všetkými dátami appky. Na iPhone ho ulož cez „Uložiť do Súborov“, najlepšie na iCloud Drive. '
      + 'Súbor nie je zaheslovaný a sú v ňom tvoje platby, preto ho nikomu neposielaj.'),
    h('div', { class: 'button-stack' },
      h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => startBackup(app) },
        icon('i-download'), 'Zálohovať'),
      h('button', { class: 'btn btn-secondary btn-block', type: 'button', onclick: chooseBackupFile },
        icon('i-upload'), 'Obnoviť zo zálohy')));
}

function storageSection(app, status) {
  const persistValue = status.persisted ? 'Zapnuté' : status.supported ? 'Nepovolené' : 'Nepodporované';
  const storageFooter = status.persisted
    ? 'Zariadenie tvoje dáta samo od seba nevymaže.'
    : 'Bez trvalého úložiska môže zariadenie pri nedostatku miesta dáta zmazať. Na iPhone pomáha mať appku pridanú na ploche a pravidelne zálohovať.';

  const askButton = !status.persisted && status.supported
    ? h('button', {
      class: 'btn btn-secondary btn-block',
      type: 'button',
      onclick: async () => {
        const granted = await requestPersistentStorage(app.db).catch(() => false);
        toast(granted ? 'Trvalé úložisko je zapnuté.' : 'Zariadenie zatiaľ trvalé úložisko nepovolilo.');
        app.refresh();
      },
    }, 'Požiadať o trvalé úložisko')
    : null;

  return h('div', { class: 'stack' },
    group('Úložisko', [
      row({ title: 'Trvalé úložisko', value: persistValue, valueClass: status.persisted ? 'positive' : 'warning' }),
      row({ title: 'Využité miesto', value: status.usage === null ? '–' : formatBytes(status.usage) }),
    ], storageFooter),
    askButton);
}
