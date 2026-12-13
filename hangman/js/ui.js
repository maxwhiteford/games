// Small DOM helpers. User text (names, words) only ever goes in as text nodes.

import { PLAYER_COLORS } from './store.js';

/** h('button.btn.primary', { onclick }, 'Go') */
export function h(tag, attrs, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (attrs != null && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    children.unshift(attrs);
    attrs = null;
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = [el.className, v].filter(Boolean).join(' ');
    else if (k === 'style' && typeof v === 'object') {
      for (const [prop, val] of Object.entries(v)) {
        if (prop.startsWith('--')) el.style.setProperty(prop, val);
        else el.style[prop] = val;
      }
    }
    else if (k === 'html') el.innerHTML = v; // trusted, static markup only (icons, art)
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** Static inline SVG icon (decorative). */
export function icon(name, size = 24, cls = '') {
  const span = document.createElement('span');
  span.className = `icon ${cls}`.trim();
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = ICONS[name](size);
  return span;
}

const stroke = (size, body, w = 2.5) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const STAR_PATH = 'M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z';

const ICONS = {
  back: (s) => stroke(s, '<path d="M15 5l-7 7 7 7"/>', 3),
  next: (s) => stroke(s, '<path d="M5 12h14M13 5l7 7-7 7"/>', 3),
  chevron: (s) => stroke(s, '<path d="M9 5l7 7-7 7"/>', 3.5),
  close: (s) => stroke(s, '<path d="M6 6l12 12M18 6L6 18"/>', 3),
  plus: (s) => stroke(s, '<path d="M12 5v14M5 12h14"/>', 3),
  check: (s) => stroke(s, '<path d="M4 12l5 5L20 6"/>', 3.5),
  person: (s) => stroke(s, '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>'),
  people: (s) => `<svg width="${s}" height="${s}" viewBox="0 0 26 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><circle cx="18" cy="9" r="3"/><path d="M2 21c1-4 3.5-5.5 7-5.5s6 1.5 7 5.5"/><path d="M17 15c3 0 6 1.5 7 5"/></svg>`,
  help: (s) => stroke(s, '<circle cx="12" cy="12" r="9.5"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>'),
  gear: (s) => stroke(s, '<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2.6"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>', 2.4),
  pause: (s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="4" width="5" height="16" rx="1.5"/><rect x="14" y="4" width="5" height="16" rx="1.5"/></svg>`,
  play: (s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12-7.5z"/></svg>`,
  trophy: (s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10v5a5 5 0 0 1-10 0z" fill="#FFD23F"/><path d="M7 6H4c0 3 1.5 4.5 3.5 4.5M17 6h3c0 3-1.5 4.5-3.5 4.5M12 14v4M8.5 20h7" fill="none"/></svg>`,
  lock: (s) => stroke(s, '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', 2.6),
  pencil: (s) => stroke(s, '<path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/>'),
  search: (s) => stroke(s, '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>'),
  eye: (s) => stroke(s, '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', 2.4),
  eyesClosed: (s) => stroke(s, '<path d="M3 10c2.5 3 5.5 4.5 9 4.5s6.5-1.5 9-4.5"/><path d="M6 13.5l-1.5 2.5M12 14.5v3M18 13.5l1.5 2.5"/>', 2.4),
  dice: (s) => stroke(s, '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 8.5h.01M15.5 15.5h.01M12 12h.01"/>', 2.4),
  sound: (s) => stroke(s, '<path d="M4 9.5h4l5-4v13l-5-4H4z"/><path d="M16.5 9a4 4 0 0 1 0 6"/>', 2.4),
  exit: (s) => stroke(s, '<path d="M14 4h5v16h-5"/><path d="M10 8l-4 4 4 4M6 12h10"/>', 2.6),
  bin: (s) => stroke(s, '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/><path d="M10 11v5M14 11v5"/>', 2.4),
  restore: (s) => stroke(s, '<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/><path d="M12 8v4l3 2"/>', 2.6),
  phone: (s) => stroke(s, '<rect x="6" y="3" width="12" height="18" rx="2.5"/><path d="M11 18h2"/>', 2.6),
  star: (s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24"><path d="${STAR_PATH}" fill="#FFD23F" stroke="#1D2B53" stroke-width="2" stroke-linejoin="round"/></svg>`,
  starEmpty: (s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24"><path d="${STAR_PATH}" fill="#EEF3FA" stroke="#1D2B53" stroke-width="2" stroke-linejoin="round"/></svg>`,
  flame: (s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24"><path d="M12 2.5c1 4 5 5.5 5 10.5a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 .3 2 1.3 3 2.3 3.2C11 8.5 11 5.5 12 2.5z" fill="#FF9F43" stroke="#1D2B53" stroke-width="2" stroke-linejoin="round"/></svg>`,
  share: (s) => stroke(s, '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>', 2.4),
};

export function playerColor(p) {
  return PLAYER_COLORS[p?.color ?? 0] || PLAYER_COLORS[0];
}

export function initial(name) {
  return (String(name || '?').trim()[0] || '?').toUpperCase();
}

export function avatar(p, size = 44, cls = '') {
  const c = playerColor(p);
  return h(`span.avatar${cls ? '.' + cls : ''}`, {
    'aria-hidden': 'true',
    style: { background: c.bg, color: c.ink, width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.46)}px` },
  }, initial(p?.name));
}

export function toggle({ label, sub, on, onchange }) {
  const btn = h('button.toggle-row', { type: 'button', 'aria-pressed': String(on) },
    h('span.toggle-text', h('span.toggle-label', label), sub && h('span.toggle-sub', sub)),
    h('span.switch', h('span.knob')),
  );
  btn.addEventListener('click', () => {
    const next = btn.getAttribute('aria-pressed') !== 'true';
    btn.setAttribute('aria-pressed', String(next));
    onchange(next);
  });
  return btn;
}

export function backButton(onclick, label = 'Back') {
  return h('button.icon-btn', { type: 'button', 'aria-label': label, onclick }, icon('back', 22));
}

export function header(title, onBack, extra) {
  return h('div.screen-head', onBack && backButton(onBack), h('h1.title', { tabindex: '-1' }, title), extra);
}

export function stars(n, total = 6, size = 30) {
  return h('div.star-row', { role: 'img', 'aria-label': `${n} of ${total} stars` },
    Array.from({ length: total }, (_, i) => icon(i < n ? 'star' : 'starEmpty', size)));
}

export function tiles(word, foundLetters = null) {
  return h('div.tiles', { role: 'img', 'aria-label': `The word was ${word}` },
    [...word].map((l) => h('span.tile', { class: foundLetters && !foundLetters.includes(l) ? 'missed' : '' }, l)));
}

export function listNames(names) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

export function possessive(name) {
  return /s$/i.test(name) ? `${name}’` : `${name}’s`;
}

export function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

export function cloud(cls) {
  return h('span.cloud', { class: cls, 'aria-hidden': 'true', html: '<svg viewBox="0 0 120 50"><g fill="#fff"><ellipse cx="30" cy="34" rx="26" ry="16"/><ellipse cx="60" cy="24" rx="26" ry="22"/><ellipse cx="90" cy="34" rx="26" ry="16"/></g></svg>' });
}

export function confetti() {
  const colors = ['#FF6B57', '#3DDC97', '#FFD23F', '#7B5CF0', '#4EA8FF', '#FF8FD0'];
  return h('div.confetti', { 'aria-hidden': 'true' },
    Array.from({ length: 18 }, (_, i) => h('span', {
      style: { left: `${(i * 53) % 100}%`, background: colors[i % colors.length], animationDelay: `${(i % 6) * 0.12}s`, transform: `rotate(${(i * 37) % 360}deg)` },
    })));
}

// ----- Dates, in friendly words -----

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** "today", "yesterday", "Saturday" or "2 November". */
export function dayText(t, now = Date.now()) {
  const days = Math.round((startOfDay(now) - startOfDay(t)) / DAY_MS);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return new Date(t).toLocaleDateString('en-GB', { weekday: 'long' });
  return dateText(t);
}

export function dateText(t) {
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
}

/** "today at 4:15pm" */
export function whenText(t, now = Date.now()) {
  const time = new Date(t).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s/g, '').toLowerCase();
  const day = dayText(t, now);
  return `${/^\d/.test(day) ? `on ${day}` : day} at ${time}`;
}

// ----- Topic pictures (from the design) -----

const TOPIC_PATHS = {
  animals: 'M12 13c-3 0-5.5 3-5.5 5.2 0 1.4 1.2 2.1 2.5 2.1 1.2 0 1.8-.6 3-.6s1.8.6 3 .6c1.3 0 2.5-.7 2.5-2.1C17.5 16 15 13 12 13z M4 10.5a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0 M16.2 10.5a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0 M7.5 6a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0 M12.7 6a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0',
  food: 'M12 7c-1.5-1-5-1.5-6.5 1.5S5 16 7 19s3.5 2.5 5 1.5c1.5 1 3 1.5 5-1.5s2-8.5.5-10.5S13.5 6 12 7z M12 7c0-2 1-3.5 3-4',
  space: 'M12 2c3 2 5 6 4.5 11l-2 3h-5l-2-3C7 8 9 4 12 2z M9.5 16l-2.5 4 3-1 M14.5 16l2.5 4-3-1 M10.5 9a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0',
  sports: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0 M3.5 9.5c5 1 12 1 17 0 M3.5 14.5c5-1 12-1 17 0 M12 3c-3 4-3 14 0 18',
  home: 'M3 11l9-7 9 7 M5.5 9.5V20h13V9.5 M10 20v-5h4v5',
  surprise: 'M4 4h16v16H4z M8.5 8.5h.01 M15.5 15.5h.01 M12 12h.01 M15.5 8.5h.01 M8.5 15.5h.01',
};

export function topicIcon(id, size = 28) {
  return h('span.icon', {
    'aria-hidden': 'true',
    html: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${TOPIC_PATHS[id]}"/></svg>`,
  });
}

/** Little picture for the two friends modes. */
export function modeIcon(mode) {
  const arrows = mode === 'boss'
    ? 'M22 16 L13 33 M13 29 l0 4 l4-1 M32 16 L41 33 M41 29 l0 4 l-4-1'
    : 'M36 14 L42 31 M39 29 l3 2 l1-3 M34 44 L20 44 M22 41 l-3 3 l3 3 M12 33 L19 15 M16 17 l3-2 l1 3';
  return h('span.icon', {
    'aria-hidden': 'true',
    html: `<svg width="54" height="54" viewBox="0 0 54 54"><path d="${arrows}" fill="none" stroke="#1D2B53" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="27" cy="9" r="8" fill="#FF6B57" stroke="#1D2B53" stroke-width="2.5"/><circle cx="10" cy="42" r="8" fill="#7B5CF0" stroke="#1D2B53" stroke-width="2.5"/><circle cx="44" cy="42" r="8" fill="#3DDC97" stroke="#1D2B53" stroke-width="2.5"/></svg>`,
  });
}

export const TROPHY = '<svg viewBox="0 0 120 120" role="img" aria-label="Gold trophy"><path d="M34 18h52v28c0 16-12 28-26 28S34 62 34 46z" fill="#FFF4C7" stroke="#1D2B53" stroke-width="4" stroke-linejoin="round"/><path d="M34 26H18c0 16 8 24 18 24M86 26h16c0 16-8 24-18 24" fill="none" stroke="#1D2B53" stroke-width="4" stroke-linecap="round"/><path d="M52 74h16v16H52z" fill="#FFF4C7" stroke="#1D2B53" stroke-width="4"/><rect x="38" y="90" width="44" height="14" rx="4" fill="#7B5CF0" stroke="#1D2B53" stroke-width="4"/><path d="M60 30l4 8 9 1-6.5 6 1.5 9-8-4.5-8 4.5 1.5-9-6.5-6 9-1z" fill="#FFD23F" stroke="#1D2B53" stroke-width="2.5" stroke-linejoin="round"/></svg>';

/** Are we laid out for a tablet held sideways? */
export const tabletQuery = typeof matchMedia === 'function'
  ? matchMedia('(min-width: 900px) and (orientation: landscape)')
  : { matches: false, addEventListener() {} };
