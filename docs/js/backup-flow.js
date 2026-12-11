// Zálohovanie, obnova zo zálohy, pripomienka zálohy a vymazanie všetkých dát – okná a súbory.
// Na iPhone sa záloha ukladá cez Zdieľať → Uložiť do Súborov (napr. na iCloud Drive). Prehliadač,
// ktorý súbory zdieľať nevie (napr. na počítači), súbor stiahne. Appka ho nikam inam neposiela.

import { h, dialog, busy, toast, keyValueList, showBanner, hideBanner } from './ui.js';
import { formatDate, formatDateTime, formatBytes } from './format.js';
import { countPayments } from './transactions.js';
import { ensureCategorized } from './categories.js';
import {
  createBackup, serializeBackup, backupFileName, backupSummary, parseBackup, restoreBackup, wipeAllData,
  markBackedUp, backupReminder, BackupError,
} from './backup.js';

const MAX_BACKUP_SIZE = 200 * 1024 * 1024;
// Pripomienka zavretá krížikom sa ukáže znova pri ďalšom spustení appky alebo pri návrate do nej po 12 hodinách.
const REMINDER_SNOOZE_MS = 12 * 60 * 60 * 1000;
let fileInput = null;
let running = false;
let reminderClosedAt = null;

/** Pripraví skryté políčko na výber súboru zálohy (na iPhone otvorí appku Súbory). */
export function setupBackup(app) {
  fileInput = h('input', {
    type: 'file',
    id: 'backup-file',
    class: 'visually-hidden',
    accept: '.json,application/json',
    tabindex: '-1',
    'aria-hidden': 'true',
  });
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (file) restoreFromFile(app, file);
  });
  document.body.append(fileInput);
}

export function chooseBackupFile() {
  if (!running) fileInput?.click();
}

/** Zálohovanie: pripraví súbor, ukáže, čo v ňom je, a po ťuknutí ho uloží. */
export async function startBackup(app) {
  if (running) return;
  running = true;
  const progress = busy('Pripravujem zálohu…');
  try {
    const now = new Date();
    const backup = await createBackup(app.db, { now, appVersion: `${app.version.app} (${app.version.build})` });
    const file = new File([serializeBackup(backup)], backupFileName(now), { type: 'application/json' });
    const summary = backupSummary(backup.data);
    const share = canShareFile(file);
    progress.close();

    let saving = null;
    const choice = await dialog({
      title: 'Záloha je pripravená',
      message: share
        ? 'Ťukni na Uložiť zálohu a v ponuke vyber „Uložiť do Súborov“ – najlepšie na iCloud Drive. Tam ju nájdeš aj po výmene telefónu.'
        : 'Súbor zálohy sa stiahne do tohto zariadenia (zvyčajne do priečinka Stiahnuté súbory).',
      content: keyValueList([
        ['Súbor', file.name],
        ['Veľkosť', formatBytes(file.size)],
        ['Platby', countPayments(summary.transactions)],
        ['Výpisy', String(summary.imports)],
        ['Tvoje pravidlá', String(summary.rules)],
      ]),
      buttons: [
        { text: 'Zrušiť', value: null },
        {
          text: 'Uložiť zálohu',
          value: 'save',
          class: 'btn-primary',
          // Zdieľanie musí začať priamo pri ťuknutí – neskôr by ho iPhone zablokoval.
          onClick: () => {
            saving = saveFile(file, share);
          },
        },
      ],
    });
    if (choice !== 'save' || !saving) return;

    const outcome = await saving;
    if (outcome === 'cancelled') {
      toast('Záloha sa neuložila.');
      return;
    }
    await markBackedUp(app.db, now);
    hideBanner('backup');
    toast(outcome === 'shared' ? 'Záloha je uložená.' : 'Záloha je stiahnutá.');
    app.refresh();
  } catch (err) {
    progress.close();
    console.error(err);
    await showError('Zálohu sa nepodarilo vytvoriť', err);
  } finally {
    progress.close();
    running = false;
  }
}

function canShareFile(file) {
  try {
    return typeof navigator.share === 'function' && Boolean(navigator.canShare?.({ files: [file] }));
  } catch {
    return false;
  }
}

/** Uloží súbor: cez Zdieľať, inak stiahnutím. Vráti 'shared' | 'downloaded' | 'cancelled'. */
function saveFile(file, share) {
  if (!share) {
    downloadFile(file);
    return Promise.resolve('downloaded');
  }
  return navigator.share({ files: [file] }).then(
    () => 'shared',
    (err) => {
      if (err?.name === 'AbortError') return 'cancelled';
      console.warn('Zdieľanie zálohy sa nepodarilo, súbor sa stiahne:', err);
      downloadFile(file);
      return 'downloaded';
    },
  );
}

function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const link = h('a', { href: url, download: file.name, class: 'visually-hidden' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Obnova: prečíta a skontroluje zálohu, ukáže jej obsah a po potvrdení nahradí dáta v appke. */
async function restoreFromFile(app, file) {
  if (running) return;
  running = true;
  const progress = busy('Čítam zálohu…');
  try {
    if (file.size > MAX_BACKUP_SIZE) throw new BackupError('too-big', 'Súbor je na zálohu príliš veľký.');
    const backup = parseBackup(await file.text());
    const current = await app.db.count('transactions');
    progress.close();

    const { summary } = backup;
    const range = summary.firstDate ? ` (${formatDate(summary.firstDate)} – ${formatDate(summary.lastDate)})` : '';
    const confirmed = await dialog({
      title: 'Obnoviť dáta zo zálohy?',
      message: current
        ? `Všetko, čo je teraz v appke (${countPayments(current)}, kategórie aj pravidlá), sa nahradí obsahom zálohy. Toto sa nedá vrátiť späť.`
        : 'Do appky sa nahrajú dáta zo zálohy.',
      content: keyValueList([
        ['Záloha z', formatDateTime(backup.createdAt)],
        ['Platby', `${countPayments(summary.transactions)}${range}`],
        ['Výpisy', String(summary.imports)],
        ['Kategórie', String(summary.categories)],
        ['Tvoje pravidlá', String(summary.rules)],
      ]),
      initialFocus: cancelButton,
      buttons: [
        { text: 'Zrušiť', value: false },
        { text: 'Obnoviť', value: true, class: current ? 'btn-danger' : 'btn-primary' },
      ],
    });
    if (confirmed !== true) return;

    const working = busy('Obnovujem dáta…');
    try {
      await restoreBackup(app.db, backup);
    } finally {
      working.close();
    }
    // Ak je záloha zo staršej verzie appky, platby sa roztriedia podľa súčasných pravidiel (ručné zostanú).
    await ensureCategorized(app.db).catch((err) => console.warn('Triedenie platieb:', err));
    hideBanner('backup');
    showOverview(app);
    toast('Dáta sú obnovené zo zálohy.');
  } catch (err) {
    progress.close();
    if (!(err instanceof BackupError)) console.error(err);
    await showError('Zálohu sa nepodarilo obnoviť', err, 'Dáta v appke zostali bez zmeny.');
  } finally {
    progress.close();
    running = false;
  }
}

/** Vymazanie všetkých dát – s dvojitým potvrdením a ponukou najprv zálohovať. */
export async function startWipe(app) {
  if (running) return;
  const first = await dialog({
    title: 'Vymazať všetky dáta?',
    message: 'Z tohto zariadenia sa vymažú všetky platby, výpisy, kategórie a pravidlá. Ak si ich chceš nechať, najprv si urob zálohu.',
    buttons: [
      { text: 'Pokračovať', value: 'continue', class: 'btn-danger' },
      { text: 'Najprv zálohovať', value: 'backup', class: 'btn-primary' },
      { text: 'Zrušiť', value: null },
    ],
  });
  if (first === 'backup') {
    await startBackup(app);
    return;
  }
  if (first !== 'continue') return;

  const second = await dialog({
    title: 'Naozaj vymazať všetko?',
    message: 'Toto sa nedá vrátiť späť. Dáta sa potom dajú vrátiť už len zo zálohy.',
    initialFocus: cancelButton,
    buttons: [
      { text: 'Zrušiť', value: null },
      { text: 'Vymazať všetko', value: 'wipe', class: 'btn-danger' },
    ],
  });
  if (second !== 'wipe') return;

  running = true;
  const progress = busy('Mažem dáta…');
  try {
    await wipeAllData(app.db);
    hideBanner('backup');
    showOverview(app);
    toast('Všetky dáta sú vymazané.');
  } catch (err) {
    progress.close();
    console.error(err);
    await showError('Dáta sa nepodarilo vymazať', err);
  } finally {
    progress.close();
    running = false;
  }
}

/** Pri otvorení appky (aj pri návrate do nej): pripomienka, ak záloha nie je alebo je staršia ako 30 dní. */
export async function remindBackup(app) {
  const snoozed = () => reminderClosedAt !== null && Date.now() - reminderClosedAt < REMINDER_SNOOZE_MS;
  if (running || snoozed()) return;
  const [count, lastBackupAt] = await Promise.all([app.db.count('transactions'), app.db.getMeta('lastBackupAt', null)]);
  if (running || snoozed()) return; // medzitým sa začalo zálohovať alebo bola pripomienka zavretá
  const reminder = backupReminder({ lastBackupAt, hasData: count > 0 });
  if (!reminder) {
    hideBanner('backup');
    return;
  }
  showBanner({
    id: 'backup',
    tone: 'warning',
    iconName: 'i-warning',
    text: reminder.kind === 'never' ? 'Zatiaľ nemáš žiadnu zálohu dát.' : `Posledná záloha je stará ${reminder.days} dní.`,
    actionText: 'Zálohovať',
    onAction: () => startBackup(app),
    closeLabel: 'Pripomenúť neskôr',
    onClose: () => {
      reminderClosedAt = Date.now();
      hideBanner('backup');
    },
  });
}

function showOverview(app) {
  app.resetViews?.();
  if (window.location.hash === '#/prehlad') app.refresh();
  else window.location.hash = '#/prehlad';
}

const cancelButton = (box) => box.querySelector('.dialog-buttons button');

async function showError(title, err, extra = '') {
  const text = err instanceof BackupError ? err.message : `Nastala neočakávaná chyba: ${err?.message || err}`;
  await dialog({
    title,
    message: extra ? `${text} ${extra}` : text,
    buttons: [{ text: 'Zavrieť', value: null, class: 'btn-primary' }],
  });
}
