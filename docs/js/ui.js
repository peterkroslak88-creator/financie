// Malé pomocné funkcie na tvorbu rozhrania (bez knižníc).
// Texty sa vkladajú vždy ako text, nikdy ako HTML – aj keby výpis obsahoval zvláštne znaky.

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Vytvorí HTML prvok: h('button', { class: 'btn', onclick }, 'Text') */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') el.className = value;
      else if (key === 'text') el.textContent = value;
      else if (key === 'dataset') Object.assign(el.dataset, value);
      else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
      else if (value === true) el.setAttribute(key, '');
      else el.setAttribute(key, String(value));
    }
  }
  appendChildren(el, children);
  return el;
}

function appendChildren(el, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === true) continue;
    if (Array.isArray(child)) appendChildren(el, child);
    else el.append(child instanceof Node ? child : String(child));
  }
}

/** Ikona zo zoznamu v index.html, napr. icon('i-upload'). */
export function icon(name, className = 'icon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#${name}`);
  svg.append(use);
  return svg;
}

export function viewHeader(title, ...actions) {
  const visibleActions = actions.filter(Boolean);
  return h('header', { class: 'view-header' },
    h('h1', { class: 'view-title' }, title),
    visibleActions.length ? h('div', { class: 'view-actions' }, visibleActions) : null);
}

/** Skupina riadkov s nadpisom (ako v Nastaveniach iPhonu). */
export function group(title, rows, footer) {
  return h('section', { class: 'group-block' },
    title ? h('h2', { class: 'group-title' }, title) : null,
    h('div', { class: 'group' }, rows),
    footer ? (typeof footer === 'string' ? h('p', { class: 'group-footer' }, footer) : footer) : null);
}

export function row({ lead, iconName, title, subtitle, value, valueClass, onClick }) {
  const hasLead = Boolean(lead || iconName);
  return h(onClick ? 'button' : 'div', {
    class: ['row', hasLead && 'has-lead', onClick && 'row-button'].filter(Boolean).join(' '),
    type: onClick ? 'button' : null,
    onclick: onClick || null,
  },
  hasLead ? h('span', { class: 'row-lead', 'aria-hidden': 'true' }, iconName ? icon(iconName) : lead) : null,
  h('span', { class: 'row-main' },
    h('span', { class: 'row-title' }, title),
    subtitle ? h('span', { class: 'row-subtitle' }, subtitle) : null),
  value !== undefined && value !== null ? h('span', { class: `row-value${valueClass ? ` ${valueClass}` : ''}` }, value) : null);
}

export function note({ tone = 'info', iconName = 'i-info', title, text }) {
  return h('div', { class: `note note-${tone}` },
    icon(iconName),
    h('div', {}, title ? h('strong', {}, title) : null, text));
}

/** Krátke hlásenie v spodnej časti obrazovky. */
export function toast(message, { duration = 3200 } = {}) {
  const root = document.getElementById('overlays');
  const el = h('div', { class: 'toast', role: 'status' }, message);
  root.append(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, duration);
}

/** Pruh s oznamom nad obsahom (napr. nová verzia appky). S `onClose` má aj tlačidlo × na zavretie. */
export function showBanner({ id, text, actionText, onAction, onClose, closeLabel = 'Zavrieť', tone = 'info', iconName = 'i-info' }) {
  const root = document.getElementById('banners');
  hideBanner(id);
  const el = h('div', { class: `banner banner-${tone}`, dataset: { banner: id }, role: 'status' },
    icon(iconName),
    h('div', { class: 'banner-text' }, text),
    actionText ? h('button', { class: 'btn btn-small btn-primary', type: 'button', onclick: () => onAction?.() }, actionText) : null,
    onClose ? h('button', { class: 'banner-close', type: 'button', 'aria-label': closeLabel, onclick: () => onClose() }, icon('i-close')) : null);
  root.append(el);
  return el;
}

export function hideBanner(id) {
  document.querySelector(`#banners [data-banner="${id}"]`)?.remove();
}

/**
 * Dialógové okno. Vráti hodnotu stlačeného tlačidla (alebo null pri zatvorení).
 * `content` môže byť aj funkcia `(close) => prvok` – napr. zoznam, v ktorom ťuknutie hneď zavrie okno s hodnotou.
 * `initialFocus` – prvok (alebo funkcia `(okno) => prvok`), ktorý dostane kurzor; `enterValue` – hodnota pri stlačení Enter v políčku.
 * `stacked` – tlačidlá pod sebou (pri viac ako dvoch tlačidlách vždy).
 * Tlačidlo môže mať `onClick` – spustí sa hneď pri ťuknutí, ešte pred zavretím okna
 * (napr. zdieľanie súboru, ktoré iPhone dovolí len priamo po ťuknutí).
 */
export function dialog({ title, message, content, buttons, className, initialFocus, enterValue, stacked = false }) {
  return new Promise((resolve) => {
    const root = document.getElementById('overlays');
    const previousFocus = document.activeElement;
    const onKey = (event) => {
      if (event.key === 'Escape') close(null);
      else if (event.key === 'Enter' && enterValue !== undefined && event.target instanceof HTMLInputElement) {
        event.preventDefault();
        close(enterValue);
      }
    };
    const close = (value) => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
      previousFocus?.focus?.();
      resolve(value);
    };
    const box = h('div', { class: `dialog${className ? ` ${className}` : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dialog-title' },
      h('h2', { class: 'dialog-title', id: 'dialog-title' }, title),
      message ? h('p', { class: 'dialog-message' }, message) : null,
      (typeof content === 'function' ? content(close) : content) || null,
      h('div', { class: `dialog-buttons${stacked || buttons.length > 2 ? ' stacked' : ''}` },
        buttons.map((b) => h('button', {
          class: `btn ${b.class || 'btn-secondary'}`,
          type: 'button',
          onclick: () => {
            b.onClick?.();
            close(b.value);
          },
        }, b.text))));
    const backdrop = h('div', { class: 'backdrop', onclick: (event) => { if (event.target === backdrop) close(null); } }, box);
    root.append(backdrop);
    document.addEventListener('keydown', onKey);
    const focusTarget = typeof initialFocus === 'function' ? initialFocus(box) : initialFocus;
    (focusTarget || box.querySelector('.dialog-buttons button:last-child'))?.focus();
  });
}

/** Zoznam „popis: hodnota“ (napr. súhrn importu alebo detail platby). Prázdne riadky sa vynechajú. */
export function keyValueList(pairs) {
  return h('dl', { class: 'kv' },
    pairs.filter(Boolean).map(([label, value]) => h('div', { class: 'kv-row' }, h('dt', {}, label), h('dd', {}, value))));
}

/** Okienko „Pracujem…“ počas dlhšej činnosti (napr. čítania PDF). */
export function busy(text) {
  const root = document.getElementById('overlays');
  const label = h('p', { class: 'busy-text' }, text);
  const el = h('div', { class: 'backdrop busy', role: 'status', 'aria-live': 'polite' },
    h('div', { class: 'busy-box' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), label));
  root.append(el);
  return {
    update(next) { label.textContent = next; },
    hide() { el.hidden = true; },
    show() { el.hidden = false; },
    close() { el.remove(); },
  };
}

export async function confirmDialog({ title, message, confirmText = 'Potvrdiť', cancelText = 'Zrušiť', danger = false }) {
  const result = await dialog({
    title,
    message,
    buttons: [
      { text: cancelText, value: false },
      { text: confirmText, value: true, class: danger ? 'btn-danger' : 'btn-primary' },
    ],
  });
  return result === true;
}
