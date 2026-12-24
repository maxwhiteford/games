// Shared helpers for the ages 10+ games (the hub, Sudoku, Nonogram, Chess).
// Plain ES module, no build step. Pairs with shared/ui.css.

import { saveAllGames } from './offline.js';

// ---------- Elements ----------

// h('button.btn.primary#go', { onclick, 'aria-label': 'Go' }, 'Go', icon('play'))
// Attributes: on* → event listeners, html → innerHTML, style → object or
// string, true → empty attribute, false/null/undefined → left out.
export function h(spec, attrs, ...children) {
  if (attrs == null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) {
    children.unshift(attrs);
    attrs = {};
  }
  const [, tag = 'div', rest = ''] = spec.match(/^([a-z0-9-]*)(.*)$/i);
  const el = document.createElement(tag || 'div');
  for (const part of rest.match(/[.#][^.#]+/g) || []) {
    if (part[0] === '.') el.classList.add(part.slice(1));
    else el.id = part.slice(1);
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [prop, val] of Object.entries(v)) {
        if (prop.startsWith('--')) el.style.setProperty(prop, val);
        else el.style[prop] = val;
      }
    }
    else if (k === 'class') el.classList.add(...String(v).split(/\s+/).filter(Boolean));
    else if (k in el && typeof v !== 'string' && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? (k.startsWith('aria-') ? 'true' : '') : v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false || c === true) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : String(c));
  }
}

// ---------- Icons ----------
// 24×24 stroke icons drawn for this site.

const PATHS = {
  back: '<path d="M15 18l-6-6 6-6"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  erase: '<path d="M20 20H9"/><path d="M4.3 14.7l9-9a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L11 20H8.6l-4.3-4.3a.7.7 0 0 1 0-1z"/><path d="M9 10l5 5"/>',
  pencil: '<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/><path d="M14.5 5.5l3 3"/>',
  hint: '<path d="M9 18h6"/><path d="M10 21.5h4"/><path d="M12 2.5a6.5 6.5 0 0 0-3.8 11.8c.6.5.8 1.1.8 1.7h6c0-.6.2-1.2.8-1.7A6.5 6.5 0 0 0 12 2.5z"/>',
  pause: '<path d="M9 5v14"/><path d="M15 5v14"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  settings: '<path d="M4 7h9"/><path d="M17 7h3"/><circle cx="15" cy="7" r="2"/><path d="M4 17h3"/><path d="M11 17h9"/><circle cx="9" cy="17" r="2"/>',
  stats: '<path d="M3 20.5h18"/><path d="M6.5 17v-5"/><path d="M12 17V6"/><path d="M17.5 17v-8"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12"/><path d="M18 6L6 18"/>',
  restart: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 3.5v5h5"/>',
  more: '<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.8"/><circle cx="12" cy="17.2" r=".6" fill="currentColor"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  square: '<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/>',
  cross: '<path d="M7 7l10 10"/><path d="M17 7L7 17"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4"/><path d="M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4"/><path d="M8.5 20.5h7"/><path d="M10 17h4"/>',
  people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 5.2a3.2 3.2 0 0 1 0 5.8"/><path d="M17.5 14.7c2 .6 3.5 2.4 3.5 4.8"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M10 10h4v4h-4z"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
  wifiOff: '<path d="M3 3l18 18"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M5 12.6a10 10 0 0 1 4.3-2.4"/><path d="M19 12.6a10 10 0 0 0-3-2"/><path d="M2 8.8a15 15 0 0 1 4.2-2.6"/><path d="M22 8.8A15 15 0 0 0 11 5"/><circle cx="12" cy="20" r=".8" fill="currentColor"/>',
};

export function icon(name, size = 20) {
  const span = document.createElement('span');
  span.className = 'icon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${PATHS[name] || ''}</svg>`;
  return span;
}

// ---------- Toasts ----------

let toastHost;
export function toast(message, { action, onAction, duration = 2600 } = {}) {
  if (!toastHost) {
    toastHost = h('div.toasts', { role: 'status', 'aria-live': 'polite' });
    document.body.append(toastHost);
  }
  const el = h('div.toast', h('span', message));
  let timer;
  const close = () => { clearTimeout(timer); el.remove(); };
  if (action) {
    el.append(h('button.btn.sm', { type: 'button', onclick: () => { close(); onAction?.(); } }, action));
  }
  toastHost.append(el);
  if (duration) timer = setTimeout(close, duration);
  return close;
}

// ---------- Dialogs ----------

// Shows a modal sheet and resolves with the value of the button pressed, or
// null if it was dismissed. `body` may be a string, a Node or an array.
// actions: [{ label (text or Node), value, primary, danger, className, disabled }]
export function sheet({ title, body, actions = [{ label: 'OK', value: true, primary: true }], dismissible = true, stack = false, className = '' } = {}) {
  return new Promise((resolve) => {
    const dlg = h('dialog.sheet', { class: className, 'aria-label': title });
    let result = null;
    const finish = (value) => { result = value; dlg.close(); };
    const head = h('div.sheet-head',
      h('h2', title),
      dismissible && h('button.icon-btn', { type: 'button', 'aria-label': 'Close', onclick: () => finish(null) }, icon('x')));
    const content = typeof body === 'string' ? h('p', body) : body;
    const buttons = actions.map((a) => h(`button.btn${a.primary ? '.primary' : ''}${a.danger ? '.danger' : ''}`,
      { type: 'button', class: a.className, disabled: a.disabled, onclick: () => finish(a.value) }, a.label));
    dlg.append(head, h('div.sheet-body', content), buttons.length ? h(`div.sheet-actions${stack ? '.stack' : ''}`, buttons) : null);
    dlg.addEventListener('cancel', (e) => { if (!dismissible) e.preventDefault(); });
    dlg.addEventListener('click', (e) => { if (dismissible && e.target === dlg) finish(null); });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
    document.body.append(dlg);
    dlg.showModal();
    (buttons.find((b) => b.classList.contains('primary')) || buttons[0])?.focus();
  });
}

export function confirm(title, message, { ok = 'OK', danger = false } = {}) {
  return sheet({
    title, body: message,
    actions: [{ label: 'Cancel', value: false }, { label: ok, value: true, primary: true, danger }],
  }).then(Boolean);
}

// ---------- Saving ----------

// Small wrapper around localStorage that never throws (private browsing,
// storage full) and keeps every game's keys under its own prefix.
export function storage(prefix) {
  const key = (k) => `${prefix}.${k}`;
  return {
    get(k, fallback = null) {
      try {
        const raw = localStorage.getItem(key(k));
        return raw == null ? fallback : JSON.parse(raw);
      } catch { return fallback; }
    },
    set(k, value) {
      try { localStorage.setItem(key(k), JSON.stringify(value)); return true; } catch { return false; }
    },
    remove(k) {
      try { localStorage.removeItem(key(k)); } catch { /* ignore */ }
    },
  };
}

// ---------- Time ----------

export function formatTime(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

// ---------- Offline support ----------

// Registers a game's service worker, then every other game's (see
// offline.js). When a new version of this game has been downloaded it offers
// a reload instead of swapping files under a game in progress.
export function registerServiceWorker(url = './sw.js', { scope = './', name = 'the game' } = {}) {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register(url, { scope });
      let accepted = false;
      const offer = (worker) => toast(`A new version of ${name} is ready.`, {
        action: 'Update', duration: 0,
        onAction: () => { accepted = true; worker.postMessage({ type: 'SKIP_WAITING' }); },
      });
      // Only a worker replacing an older version of this game is an update.
      // (The page may be run by another game's worker, such as the hub's,
      // while this game saves itself for the first time.)
      if (reg.waiting && reg.active) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        const replacing = !!reg.active;
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed' && replacing) offer(w);
        });
      });
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (accepted) location.reload();
      });
      reg.update().catch(() => {});
      saveAllGames(reg).catch(() => {});
    } catch { /* offline support unavailable; the game still works online */ }
  });
}
