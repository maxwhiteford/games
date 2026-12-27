// Small DOM helpers. User text (names) only ever goes in as text nodes.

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

const ICONS = {
  back: (s) => stroke(s, '<path d="M15 5l-7 7 7 7"/>', 3),
  plus: (s) => stroke(s, '<path d="M12 5v14M5 12h14"/>', 3),
  check: (s) => stroke(s, '<path d="M4 12l5 5L20 6"/>', 3.5),
  person: (s) => stroke(s, '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>'),
  people: (s) => `<svg width="${s}" height="${s}" viewBox="0 0 26 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><circle cx="18" cy="9" r="3"/><path d="M2 21c1-4 3.5-5.5 7-5.5s6 1.5 7 5.5"/><path d="M17 15c3 0 6 1.5 7 5"/></svg>`,
  help: (s) => stroke(s, '<circle cx="12" cy="12" r="9.5"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>'),
  gear: (s) => stroke(s, '<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2.6"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>', 2.4),
  pause: (s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="4" width="5" height="16" rx="1.5"/><rect x="14" y="4" width="5" height="16" rx="1.5"/></svg>`,
  play: (s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12-7.5z"/></svg>`,
  sound: (s) => stroke(s, '<path d="M4 9.5h4l5-4v13l-5-4H4z"/><path d="M16.5 9a4 4 0 0 1 0 6"/>', 2.4),
  exit: (s) => stroke(s, '<path d="M14 4h5v16h-5"/><path d="M10 8l-4 4 4 4M6 12h10"/>', 2.6),
  rub: (s) => stroke(s, '<path d="M9 5h11v14H9l-6-7z"/><path d="M12 9.5l5 5M17 9.5l-5 5"/>'),
};

export function initial(name) {
  return (String(name || '?').trim()[0] || '?').toUpperCase();
}

export function possessive(name) {
  return /s$/i.test(name) ? `${name}’` : `${name}’s`;
}

export function confetti() {
  const colors = ['#FF6B57', '#3DDC97', '#FFD23F', '#7B5CF0', '#4EA8FF', '#FF8FD0'];
  return h('div.confetti', { 'aria-hidden': 'true' },
    Array.from({ length: 18 }, (_, i) => h('span', {
      style: { left: `${(i * 53) % 100}%`, background: colors[i % colors.length], animationDelay: `${(i % 6) * 0.12}s`, transform: `rotate(${(i * 37) % 360}deg)` },
    })));
}
