// The two game pictures as SVG markup. Static shapes only, no user text.

const INK = '#1D2B53';

// Buddy's balloons, popped from the last one first.
const BALLOONS = [
  { x: 100, y: 84, c: '#FFD23F', s: 'M100 108 Q110 140 140 158' },
  { x: 68, y: 100, c: '#3DDC97', s: 'M68 124 Q90 150 140 158' },
  { x: 132, y: 100, c: '#FF9F43', s: 'M132 124 Q136 140 140 158' },
  { x: 100, y: 34, c: '#4EA8FF', s: 'M100 58 Q96 110 140 158' },
  { x: 44, y: 52, c: '#FF6B57', s: 'M44 76 Q60 130 140 158' },
  { x: 156, y: 52, c: '#FF8FD0', s: 'M156 76 Q150 120 140 158' },
];
const DRAW_ORDER = [3, 4, 5, 1, 2, 0];

/**
 * Buddy holding `left` balloons (0–6). `popped` is the index of a balloon that
 * has just popped, drawn once more so it can burst.
 */
export function buddy(left, { popped = -1, label } = {}) {
  const ghosts = DRAW_ORDER.map((i) => (i >= left
    ? `<ellipse cx="${BALLOONS[i].x}" cy="${BALLOONS[i].y}" rx="21" ry="24" fill="none" stroke="${INK}" stroke-opacity=".35" stroke-width="2.5" stroke-dasharray="5 5"/>`
    : '')).join('');
  const alive = DRAW_ORDER.map((i) => {
    if (i >= left && i !== popped) return '';
    const b = BALLOONS[i];
    const cls = i === popped ? ' class="pop"' : '';
    return `<g${cls} style="transform-origin:${b.x}px ${b.y}px"><path d="${b.s}" fill="none" stroke="${INK}" stroke-width="2"/>`
      + `<ellipse cx="${b.x}" cy="${b.y}" rx="21" ry="24" fill="${b.c}" stroke="${INK}" stroke-width="3"/>`
      + `<ellipse cx="${b.x - 8}" cy="${b.y - 9}" rx="5" ry="8" fill="#fff" opacity=".6"/></g>`;
  }).join('');
  let mouth = 'M86 212 Q100 230 114 212';
  if (left <= 3) mouth = 'M90 218 Q100 225 110 218';
  if (left === 1) mouth = 'M90 222 Q100 215 110 222';
  if (left === 0) mouth = 'M88 226 Q100 212 112 226';
  const py = left === 0 ? 198 : 194;
  const aria = label || `Buddy holding ${left} ${left === 1 ? 'balloon' : 'balloons'}`;
  return `<svg viewBox="0 0 200 260" role="img" aria-label="${aria}">${ghosts}${alive}
<path d="M128 194 Q144 180 140 160" fill="none" stroke="${INK}" stroke-width="13" stroke-linecap="round"/>
<path d="M128 194 Q144 180 140 160" fill="none" stroke="#8C6CF2" stroke-width="7" stroke-linecap="round"/>
<path d="M66 204 Q54 212 56 224" fill="none" stroke="${INK}" stroke-width="13" stroke-linecap="round"/>
<path d="M66 204 Q54 212 56 224" fill="none" stroke="#8C6CF2" stroke-width="7" stroke-linecap="round"/>
<ellipse cx="84" cy="246" rx="14" ry="8" fill="#8C6CF2" stroke="${INK}" stroke-width="3"/>
<ellipse cx="116" cy="246" rx="14" ry="8" fill="#8C6CF2" stroke="${INK}" stroke-width="3"/>
<circle cx="100" cy="206" r="38" fill="#8C6CF2" stroke="${INK}" stroke-width="3"/>
<ellipse cx="100" cy="220" rx="22" ry="16" fill="#B9A6FF"/>
<ellipse cx="86" cy="196" rx="9" ry="10" fill="#fff" stroke="${INK}" stroke-width="2.5"/>
<ellipse cx="114" cy="196" rx="9" ry="10" fill="#fff" stroke="${INK}" stroke-width="2.5"/>
<circle cx="88" cy="${py}" r="4.5" fill="${INK}"/><circle cx="116" cy="${py}" r="4.5" fill="${INK}"/>
<circle cx="75" cy="212" r="5" fill="#FF8FD0" opacity=".8"/><circle cx="125" cy="212" r="5" fill="#FF8FD0" opacity=".8"/>
<path d="${mouth}" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
<circle cx="140" cy="160" r="7" fill="#8C6CF2" stroke="${INK}" stroke-width="3"/></svg>`;
}

const PARTS = [
  null, // 1: head, drawn separately
  '<path d="M136 118 V170" stroke="#1D2B53" stroke-width="7" stroke-linecap="round"/><path d="M128 124 h16 v22 h-16 z" fill="#4EA8FF" stroke="#1D2B53" stroke-width="3" stroke-linejoin="round"/>',
  '<path d="M136 130 L112 152" stroke="#1D2B53" stroke-width="6" stroke-linecap="round"/><circle cx="111" cy="153" r="5" fill="#fff" stroke="#1D2B53" stroke-width="3"/>',
  '<path d="M136 130 L160 152" stroke="#1D2B53" stroke-width="6" stroke-linecap="round"/><circle cx="161" cy="153" r="5" fill="#fff" stroke="#1D2B53" stroke-width="3"/>',
  '<path d="M136 170 L118 206" stroke="#1D2B53" stroke-width="6" stroke-linecap="round"/><ellipse cx="114" cy="208" rx="8" ry="5" fill="#FF6B57" stroke="#1D2B53" stroke-width="3"/>',
  '<path d="M136 170 L154 206" stroke="#1D2B53" stroke-width="6" stroke-linecap="round"/><ellipse cx="158" cy="208" rx="8" ry="5" fill="#FF6B57" stroke="#1D2B53" stroke-width="3"/>',
];
const GHOSTS = [
  '<circle cx="136" cy="98" r="20"/>', '<path d="M136 118 V170"/>', '<path d="M136 130 L112 152"/>',
  '<path d="M136 130 L160 152"/>', '<path d="M136 170 L118 206"/>', '<path d="M136 170 L154 206"/>',
];

// The gallows, in the order they go up when "build the gallows too" is on.
const GALLOWS = [
  '<rect x="22" y="232" width="104" height="14" rx="7" fill="#E0954F" stroke="#1D2B53" stroke-width="3"/>',
  '<rect x="40" y="26" width="16" height="212" rx="7" fill="#E0954F" stroke="#1D2B53" stroke-width="3"/><path d="M46 120 v20 M46 170 v24" stroke="#B5682A" stroke-width="2.5" stroke-linecap="round"/>',
  '<path d="M56 74 L92 40" stroke="#1D2B53" stroke-width="13" stroke-linecap="round"/><path d="M56 74 L92 40" stroke="#E0954F" stroke-width="7" stroke-linecap="round"/><rect x="36" y="22" width="120" height="16" rx="7" fill="#E0954F" stroke="#1D2B53" stroke-width="3"/>',
  '<path d="M136 38 V72" stroke="#1D2B53" stroke-width="4" stroke-linecap="round"/><ellipse cx="136" cy="76" rx="7" ry="5" fill="none" stroke="#1D2B53" stroke-width="3.5"/>',
];
const GALLOWS_GHOSTS = [
  '<rect x="22" y="232" width="104" height="14" rx="7"/>',
  '<rect x="40" y="26" width="16" height="212" rx="7"/>',
  '<path d="M56 74 L92 40"/><rect x="36" y="22" width="120" height="16" rx="7"/>',
  '<path d="M136 38 V72"/>',
];
export const GALLOWS_PIECES = GALLOWS.length;

/**
 * Classic hangman with `wrong` pieces drawn. Normally the gallows are already
 * up and `wrong` counts body parts (0–6). With `build`, the 4 gallows pieces
 * go up first, then the 6 body parts (0–10). `cheer` gives a big smile.
 */
export function hangman(wrong, { cheer = false, fresh = false, label, build = false } = {}) {
  const total = build ? GALLOWS_PIECES + 6 : 6;
  const w = Math.max(0, Math.min(total, wrong));
  const g = build ? Math.min(GALLOWS_PIECES, w) : GALLOWS_PIECES;
  const n = build ? Math.max(0, w - GALLOWS_PIECES) : w;
  const freshGallows = fresh && build && w > 0 && w <= GALLOWS_PIECES;
  const freshBody = fresh && n > 0 && !freshGallows;
  const out = n === 6 && !cheer;
  let mouth = 'M129 106 Q136 113 143 106';
  if (n >= 3) mouth = 'M130 108 L142 108';
  if (n === 5) mouth = 'M129 110 Q136 104 143 110';
  if (out) mouth = 'M129 108 q3.5-3 7 0 q3.5 3 7 0';
  if (cheer) mouth = 'M128 104 Q136 116 144 104 Z';
  const gallows = GALLOWS.map((p, i) => (i < g ? `<g${freshGallows && i === g - 1 ? ' class="draw"' : ''}>${p}</g>` : '')).join('');
  const gallowsGhosts = GALLOWS_GHOSTS.map((p, i) => (i >= g ? p : '')).join('');
  const ghosts = GHOSTS.map((x, i) => (i >= n ? x : '')).join('');
  const drawn = (i) => (freshBody && i === n - 1 ? ' class="draw"' : '');
  const body = PARTS.map((p, i) => (p && i < n ? `<g${drawn(i)}>${p}</g>` : '')).join('');
  const eyes = out
    ? '<path d="M126 92 l6 6 M132 92 l-6 6 M140 92 l6 6 M146 92 l-6 6" stroke="#1D2B53" stroke-width="2.5" stroke-linecap="round"/>'
    : '<circle cx="129" cy="95" r="2.8" fill="#1D2B53"/><circle cx="143" cy="95" r="2.8" fill="#1D2B53"/>';
  const sweat = !cheer && (n === 4 || n === 5) ? '<path d="M156 84 q4 6 0 9 q-4-3 0-9z" fill="#4EA8FF" stroke="#1D2B53" stroke-width="1.5"/>' : '';
  const head = n >= 1
    ? `<g${drawn(0)}><circle cx="136" cy="98" r="20" fill="#fff" stroke="#1D2B53" stroke-width="3.5"/><path d="M124 82 q5-9 10-1 q5-9 10 0" fill="none" stroke="#1D2B53" stroke-width="3" stroke-linecap="round"/><circle cx="125" cy="104" r="3.5" fill="#FF8FD0" opacity=".8"/><circle cx="147" cy="104" r="3.5" fill="#FF8FD0" opacity=".8"/>${eyes}<path d="${mouth}" fill="${cheer ? '#fff' : 'none'}" stroke="#1D2B53" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>${sweat}</g>`
    : '';
  const aria = label || (build && g < GALLOWS_PIECES
    ? `Gallows being built, ${g} of ${GALLOWS_PIECES} pieces up`
    : `Hangman drawing with ${n} of 6 parts drawn`);
  return `<svg viewBox="0 0 200 260" role="img" aria-label="${aria}">
<path d="M-4 262 Q100 214 204 262 Z" fill="#3DDC97" stroke="#1D2B53" stroke-width="3"/>
<path d="M14 226 q5-10 10 0 M170 222 q5-10 10 0 M160 236 q4-8 8 0" fill="none" stroke="#1D2B53" stroke-width="2.5" stroke-linecap="round"/>
<g fill="none" stroke="#1D2B53" stroke-opacity=".35" stroke-width="2.5" stroke-dasharray="5 5" stroke-linecap="round">${gallowsGhosts}</g>
${gallows}
<g fill="none" stroke="#1D2B53" stroke-opacity=".35" stroke-width="2.5" stroke-dasharray="5 5" stroke-linecap="round">${ghosts}</g>
${body}${head}</svg>`;
}

/**
 * The picture for the current setting. `lives` is tries left; `max` is how many
 * tries the word started with (6, or 10 when the gallows are built too).
 */
export function figure(picture, lives, opts = {}) {
  const max = opts.max || 6;
  if (picture === 'classic') return hangman(max - lives, { cheer: opts.cheer, fresh: opts.fresh, build: max > 6 });
  const left = Math.min(6, lives);
  return buddy(left, { popped: opts.fresh && lives < 6 ? left : -1 });
}
