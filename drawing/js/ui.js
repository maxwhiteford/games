// Small DOM helpers, icons and the slide-up sheet. Only static markup goes in as HTML.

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
    else if (k === 'html') el.innerHTML = v; // trusted, static markup only (icons)
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** Static inline SVG icon (decorative). */
export function icon(name, size = 24) {
  return h('span.icon', { 'aria-hidden': 'true', html: ICONS[name](size) });
}

const stroke = (size, body, w = 3) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const tool = (size, body) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 32 32">${body}</svg>`;
const tilted = (body) => `<g transform="rotate(45 16 16)" stroke="#1D2B53" stroke-width="2" stroke-linejoin="round">${body}</g>`;

const ICONS = {
  back: (s) => stroke(s, '<path d="M15 5 8 12l7 7"/>'),
  plus: (s) => stroke(s, '<path d="M12 4v16M4 12h16"/>', 3.5),
  close: (s) => stroke(s, '<path d="M6 6l12 12M18 6 6 18"/>', 3.5),
  check: (s) => stroke(s, '<path d="m4 12 5 5L20 6"/>', 4),
  undo: (s) => stroke(s, '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
  redo: (s) => stroke(s, '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>'),
  more: (s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2.4"/><circle cx="12" cy="12" r="2.4"/><circle cx="19" cy="12" r="2.4"/></svg>`,
  edit: (s) => stroke(s, '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/>', 2.8),
  copy: (s) => stroke(s, '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>', 2.8),
  download: (s) => stroke(s, '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M4 18v2h16v-2"/>', 2.8),
  bin: (s) => stroke(s, '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', 2.8),
  warn: (s) => stroke(s, '<path d="M12 4 2.5 20h19Z"/><path d="M12 10v4M12 17.5v.01"/>', 2.6),

  pencil: (s) => tool(s, tilted('<rect x="12" y="3" width="8" height="18" rx="1" fill="#FFD23F"/><path d="M12 21 16 29l4-8Z" fill="#FFE8B0"/><path d="m14.6 26 1.4 3 1.4-3Z" fill="#1D2B53"/>')),
  crayon: (s) => tool(s, tilted('<path d="M12 10 14 3h4l2 7Z" fill="#FF6B57"/><rect x="11" y="10" width="10" height="19" rx="2" fill="#FF6B57"/><path d="M11 15h10M11 24h10" fill="none"/>')),
  marker: (s) => tool(s, tilted('<path d="M13 10V6l3-3 3 3v4Z" fill="#1D2B53"/><rect x="10" y="10" width="12" height="19" rx="3" fill="#4EA8FF"/>')),
  paint: (s) => tool(s, tilted('<path d="M13 11c0-5 2-8 3-9 1 1 3 4 3 9Z" fill="#7B5CF0"/><rect x="13" y="11" width="6" height="4" fill="#E3E8F2"/><rect x="14" y="15" width="4" height="14" rx="2" fill="#FF9F43"/>')),
  spray: (s) => tool(s, '<g stroke="#1D2B53" stroke-width="2" stroke-linejoin="round"><rect x="8" y="12" width="12" height="17" rx="3" fill="#3DDC97"/><rect x="11" y="7" width="6" height="5" fill="#fff"/></g><g fill="#1D2B53"><circle cx="22" cy="8" r="1.4"/><circle cx="26" cy="5" r="1.4"/><circle cx="26" cy="10" r="1.4"/><circle cx="29" cy="7" r="1.2"/></g>'),
  eraser: (s) => tool(s, tilted('<rect x="10" y="5" width="12" height="22" rx="3" fill="#FF8FD0"/><path d="M10 19h12v5a3 3 0 0 1-3 3h-6a3 3 0 0 1-3-3Z" fill="#fff"/>')),
};

/**
 * A panel that slides up from the bottom (or sits in the middle on a wide screen).
 * build(close) returns its contents. Escape, the back button and tapping outside close it.
 */
export function sheet(build, { label, labelledBy, onClose } = {}) {
  const opener = document.activeElement;
  const app = document.getElementById('app');
  const backdrop = h('div.sheet-backdrop');
  const box = h('div.sheet', { role: 'dialog', 'aria-modal': 'true', 'aria-label': label, 'aria-labelledby': labelledBy });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    backdrop.remove();
    app.inert = false;
    document.removeEventListener('keydown', onKey, true);
    onClose?.();
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 'Tab') trapFocus(e, box);
  };
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  box.append(h('span.grabber', { 'aria-hidden': 'true' }));
  const fill = () => {
    box.replaceChildren(h('span.grabber', { 'aria-hidden': 'true' }), ...[build(close, fill)].flat(Infinity).filter(Boolean));
    (box.querySelector('[data-autofocus]') || box.querySelector('button, a[href]'))?.focus();
  };
  backdrop.append(box);
  document.body.append(backdrop);
  app.inert = true;
  document.addEventListener('keydown', onKey, true);
  fill();
  return close;
}

/** The open sheet, or the open tool or colour picker. Escape closes either. */
export const openSheet = () => document.querySelector('.sheet-backdrop, .picker:not([hidden])');

function trapFocus(e, box) {
  const items = [...box.querySelectorAll('button, a[href]')].filter((x) => !x.disabled);
  if (!items.length) return;
  const first = items[0];
  const last = items.at(-1);
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

/** A short message at the bottom of the screen. */
export function toast(text) {
  document.querySelector('.toast')?.remove();
  const el = h('div.toast', { role: 'status' }, text);
  document.body.append(el);
  setTimeout(() => el.remove(), 3200);
}
