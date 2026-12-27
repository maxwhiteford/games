// The pictures, as SVG markup. Static shapes only, no user text.

const INK = '#1D2B53';
const RED = '#E8442E';
const PINK = '#FF8FD0';
const WATER = '#4EA8FF';
// Player 0, player 1 and the computer (Buddy, from Hangman).
const LOOKS = {
  coral: { body: '#FF6B57', belly: '#FFB3A7' },
  blue: { body: '#4EA8FF', belly: '#B5DBFF' },
  buddy: { body: '#8C6CF2', belly: '#B9A6FF' },
};

export const GROUND = 186;
const FEET = GROUND + 15;
const ROPE = GROUND - 6;
const line = (d, w = 3) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const limb = (d, c) => line(d, 13) + `<path d="${d}" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round"/>`;

const GRIT = `<path d="M-12 7h24v9h-24z" fill="#fff" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>${line('M-4 7v9M4 7v9', 2)}`;
const GRIN = `<path d="M-14 6Q0 28 14 6Z" fill="#fff" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`;

function monster(look, mouth, { px = 0, py = -9, feet = true } = {}) {
  const { body, belly } = LOOKS[look];
  const eye = (x) => `<ellipse cx="${x}" cy="-10" rx="9" ry="10" fill="#fff" stroke="${INK}" stroke-width="2.5"/><circle cx="${x + px}" cy="${py}" r="4.5" fill="${INK}"/>`;
  const foot = (x) => `<ellipse cx="${x}" cy="40" rx="14" ry="8" fill="${body}" stroke="${INK}" stroke-width="3"/>`;
  return `${feet ? foot(-16) + foot(16) : ''}<circle r="38" fill="${body}" stroke="${INK}" stroke-width="3"/><ellipse cy="14" rx="22" ry="16" fill="${belly}"/>${eye(-14)}${eye(14)}`
    + `<circle cx="-25" cy="5" r="5" fill="${PINK}" opacity=".8"/><circle cx="25" cy="5" r="5" fill="${PINK}" opacity=".8"/>${mouth}`;
}

function puller(look, side) {
  const c = LOOKS[look].body;
  const s = side ? -0.85 : 0.85;
  const hand = (x) => `<circle cx="${x}" cy="22" r="7" fill="${c}" stroke="${INK}" stroke-width="3"/>`;
  return `<g class="puller p${side}" transform="translate(${side ? 290 : 100} ${FEET - 39.1}) scale(${s} .85)">`
    + `<g class="strain"><g transform="rotate(-14 0 40)">${monster(look, `<g class="grit">${GRIT}</g><g class="grin">${GRIN}</g>`, { px: 3 })}</g></g>`
    + limb('M18 14Q36 32 52 22', c) + limb('M22 4Q46 2 68 20', c) + hand(53) + hand(70) + '</g>';
}

const rope = `${line(`M52 ${ROPE}H338`, 13)}<path d="M52 ${ROPE}H338" stroke="#E0954F" stroke-width="7" stroke-linecap="round"/><path d="M56 ${ROPE}H338" stroke="#B5682A" stroke-width="7" stroke-dasharray="2.5 11"/>`;
const ribbon = `<path d="M186 ${ROPE - 10}h18v38l-9-9-9 9z" fill="${RED}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`;
const flag = (x, look, d) => `<g transform="translate(${x} ${GROUND + 46}) scale(.62)">${line('M0 0v-62', 4)}<path d="M0-62l${26 * d} 10l${-26 * d} 11z" fill="${LOOKS[look].body}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/></g>`;
const cloud = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})" fill="#fff"><ellipse cx="30" cy="34" rx="26" ry="16"/><ellipse cx="60" cy="24" rx="26" ry="22"/><ellipse cx="90" cy="34" rx="26" ry="16"/></g>`;
const tuft = (x, y) => line(`M${x} ${y}q5-10 10 0q5-10 10 0`, 2.5);
// Much wider than the picture, so the hill reaches both edges of any screen.
const hill = `<path d="M-400 ${GROUND + 8}H-5Q195 ${GROUND - 12} 395 ${GROUND + 8}H790V400H-400Z" fill="#3DDC97" stroke="${INK}" stroke-width="3"/>`;
const puddle = `<ellipse cx="195" cy="${GROUND + 22}" rx="34" ry="9" fill="${WATER}" stroke="${INK}" stroke-width="3"/><path d="M178 ${GROUND + 20}q8-6 16 0t16 0" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`;

function cheering(look, x) {
  const c = LOOKS[look].body;
  return `<g transform="translate(${x} ${GROUND - 24})"><g class="jump">${limb('M-32-8Q-52-22-48-44', c)}${limb('M32-8Q52-22 48-44', c)}${monster(look, GRIN, { py: -12 })}</g></g>`;
}

function splashing(look) {
  const c = LOOKS[look].body;
  const y = GROUND + 16;
  const wave = `M147 ${y + 6}Q159 ${y - 6} 171 ${y + 3}T195 ${y + 3}T219 ${y + 3}T243 ${y + 6}`;
  const drops = [[-66, 38, -35], [-54, 66, -20], [56, 68, 20], [68, 40, 35]].map(([a, b, t]) =>
    `<path d="M${195 + a} ${y - b}q7 10 0 15q-7-5 0-15z" fill="#CDEBFF" stroke="${INK}" stroke-width="2.5" transform="rotate(${t} ${195 + a} ${y - b})"/>`).join('');
  return `<ellipse cx="195" cy="${y + 4}" rx="76" ry="15" fill="${WATER}" stroke="${INK}" stroke-width="3"/>`
    + `<g class="bob"><g transform="translate(195 ${y - 20}) scale(.95)">${limb('M-32-8Q-50-20-46-38', c)}${limb('M32-8Q50-20 46-38', c)}${monster(look, GRIN, { py: -12, feet: false })}</g></g>`
    + `<path d="${wave}Q229 ${y + 17} 195 ${y + 17.5}T147 ${y + 6}Z" fill="${WATER}"/>${line(wave)}<g class="drops">${drops}</g>`;
}

const svg = (label, inner) => `<svg viewBox="0 0 390 244" role="img" aria-label="${label}">${inner}</svg>`;

/** The tug of war. `.rope` slides sideways; see app.css for the movement. */
export function tug(other = 'blue', { flags = true, clouds = true } = {}) {
  return svg('Two monsters in a tug of war over a puddle',
    `${clouds ? cloud(26, 84, 0.55) + cloud(292, 96, 0.5) : ''}${hill}${puddle}<g class="rope"><g class="sway">${rope}${ribbon}${puller('coral', 0)}${puller(other, 1)}</g></g>`
    + `${flags ? flag(143, 'coral', -1) + flag(247, other, 1) : ''}${tuft(22, 234)}${tuft(346, 236)}`);
}

/** The end: the winner jumps up and down, and the loser is in the puddle. */
export function ending(winner, other = 'blue') {
  const looks = ['coral', other];
  return svg('The winner jumps for joy, and the other monster laughs in the puddle',
    `${cloud(26, 84, 0.55)}${cloud(292, 96, 0.5)}${hill}${splashing(looks[1 - winner])}${cheering(looks[winner], winner ? 320 : 70)}${tuft(22, 234)}${tuft(346, 236)}`);
}
