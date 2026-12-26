// Backgammon rules. Pure functions with no DOM, shared by the page, the
// computer player (ai.js) and the server (server/room.js), so every mode
// plays by exactly the same rules.
//
// A position is [white, black]. Each side is an array of 26 counts, seen from
// that player's own side of the board:
//   [1..24]  their points, numbered the way they count them: 24 is the point
//            furthest from home, 1 is the last point before bearing off
//   [25]     the bar (checkers that were hit and must come back in)
//   [0]      checkers borne off
// So my point i is the other player's point 25 - i.

export const WHITE = 0;
export const BLACK = 1;
export const BAR = 25;
export const OFF = 0;
export const CHECKERS = 15;

export const other = (p) => 1 - p;

export function startPosition() {
  const side = () => {
    const a = new Array(26).fill(0);
    a[24] = 2; a[13] = 5; a[8] = 3; a[6] = 5;
    return a;
  };
  return [side(), side()];
}

export const clonePos = (pos) => [pos[0].slice(), pos[1].slice()];
export const posKey = (pos) => pos[0].join(',') + '|' + pos[1].join(',');

// The dice a roll lets you play: doubles are played four times.
export const diceList = (dice) => (dice.length === 2 && dice[0] === dice[1] ? [dice[0], dice[0], dice[0], dice[0]] : dice.slice());

export function pips(side) {
  let n = 0;
  for (let i = 1; i <= 25; i++) n += i * side[i];
  return n;
}

// Highest point (or the bar) that still has one of this side's checkers.
function backmost(side) {
  for (let i = 25; i >= 1; i--) if (side[i]) return i;
  return 0;
}

// True while the two sides can still hit or block each other.
export function contact(pos) {
  return backmost(pos[0]) + backmost(pos[1]) > 25;
}

export function allHome(side) {
  for (let i = 7; i <= 25; i++) if (side[i]) return false;
  return true;
}

// Can player p move a checker from `from` (1..25) with this die?
export function canStep(pos, p, from, die) {
  const me = pos[p];
  if (!me[from]) return false;
  if (me[BAR] && from !== BAR) return false;
  const to = from - die;
  if (to >= 1) return pos[other(p)][25 - to] < 2;
  if (!allHome(me)) return false;
  if (to === 0) return true;
  // A die bigger than needed can only bear off the furthest checker.
  for (let i = from + 1; i <= 6; i++) if (me[i]) return false;
  return true;
}

// Moves one checker. Returns the new position and the move made.
export function step(pos, p, from, die) {
  const next = clonePos(pos);
  const me = next[p];
  const them = next[other(p)];
  const to = Math.max(OFF, from - die);
  me[from]--;
  let hit = false;
  if (to >= 1) {
    me[to]++;
    if (them[25 - to] === 1) { them[25 - to] = 0; them[BAR]++; hit = true; }
  } else {
    me[OFF]++;
  }
  return { pos: next, move: { from, to, die, hit } };
}

const without = (dice, k) => dice.slice(0, k).concat(dice.slice(k + 1));

// The most dice player p can use from here.
export function maxUsable(pos, p, dice) {
  if (!dice.length) return 0;
  let best = 0;
  const tried = new Set();
  for (let k = 0; k < dice.length; k++) {
    const d = dice[k];
    if (tried.has(d)) continue;
    tried.add(d);
    const rest = without(dice, k);
    for (let from = BAR; from >= 1; from--) {
      if (!canStep(pos, p, from, d)) continue;
      const v = 1 + maxUsable(step(pos, p, from, d).pos, p, rest);
      if (v > best) { best = v; if (best === dice.length) return best; }
    }
  }
  return best;
}

// Every single checker move player p may make next with the dice left,
// following the rules: you must use as many dice as you can, and if you can
// use only one of two different dice, it must be the larger one.
export function legalSteps(pos, p, dice) {
  const m = maxUsable(pos, p, dice);
  if (!m) return [];
  const out = [];
  const tried = new Set();
  for (let k = 0; k < dice.length; k++) {
    const d = dice[k];
    if (tried.has(d)) continue;
    tried.add(d);
    const rest = without(dice, k);
    for (let from = BAR; from >= 1; from--) {
      if (!canStep(pos, p, from, d)) continue;
      const r = step(pos, p, from, d);
      if (1 + maxUsable(r.pos, p, rest) === m) out.push(r.move);
    }
  }
  if (m === 1 && dice.length === 2 && dice[0] !== dice[1]) {
    const hi = Math.max(dice[0], dice[1]);
    if (out.some((s) => s.die === hi)) return out.filter((s) => s.die === hi);
  }
  return out;
}

// Every distinct position player p can reach this turn, each with one way of
// playing it. Used by the computer player.
export function legalTurns(pos, p, dice) {
  const doubles = dice.length > 1 && dice.every((d) => d === dice[0]);
  const leaves = [];
  let maxLen = 0;
  const visit = (cur, rest, steps, maxFrom) => {
    let moved = false;
    const tried = new Set();
    for (let k = 0; k < rest.length; k++) {
      const d = rest[k];
      if (tried.has(d)) continue;
      tried.add(d);
      const nrest = without(rest, k);
      // With doubles every order gives the same positions, so only try
      // moves from the back forwards.
      for (let from = doubles ? maxFrom : BAR; from >= 1; from--) {
        if (!canStep(cur, p, from, d)) continue;
        moved = true;
        const r = step(cur, p, from, d);
        visit(r.pos, nrest, steps.concat(r.move), from);
      }
    }
    if (!moved && steps.length >= maxLen) {
      if (steps.length > maxLen) { maxLen = steps.length; leaves.length = 0; }
      leaves.push({ pos: cur, steps });
    }
  };
  visit(pos, dice, [], BAR);
  if (!maxLen) return [];
  let turns = leaves;
  // If only one of two different dice can be used, it must be the larger.
  if (maxLen === 1 && dice.length === 2 && dice[0] !== dice[1]) {
    const hi = Math.max(dice[0], dice[1]);
    if (turns.some((t) => t.steps[0].die === hi)) turns = turns.filter((t) => t.steps[0].die === hi);
  }
  const found = new Map();
  for (const t of turns) {
    const key = posKey(t.pos);
    if (!found.has(key)) found.set(key, t);
  }
  return [...found.values()];
}

// 1 for a single game, 2 for a gammon (the loser bore off nothing), 3 for a
// backgammon (and still has a checker on the bar or in the winner's home).
export function winKind(pos, winner) {
  const loser = pos[other(winner)];
  if (loser[OFF] > 0) return 1;
  for (let i = 19; i <= 25; i++) if (loser[i]) return 3;
  return 2;
}

export const KIND_NAME = { 1: 'single game', 2: 'gammon', 3: 'backgammon' };

// "13/7", "bar/22*", "6/off": the usual way to write a move down.
export function moveText(m) {
  return `${m.from === BAR ? 'bar' : m.from}/${m.to === OFF ? 'off' : m.to}${m.hit ? '*' : ''}`;
}

export function turnText(steps) {
  return steps.length ? steps.map(moveText).join(' ') : 'no move';
}

// ---------- A whole game ----------
//
// The same state object is used on the page and on the server:
//   phase  'opening'  each side rolls one die to see who starts
//          'roll'     `turn` may double (if the cube is on) or roll
//          'move'     `turn` plays `dice`
//          'doubled'  the other player must take or drop the double
//          'over'     `winner` won `points`
//   cube   { enabled, value, owner }   owner -1 means in the middle
//   log    what happened, for the move list and replays

export function newGame({ cube = false } = {}) {
  return {
    pos: startPosition(),
    turn: WHITE,
    phase: 'opening',
    dice: [],
    cube: { enabled: !!cube, value: 1, owner: -1 },
    winner: null, kind: null, points: 0,
    log: [],
  };
}

const randomDie = (rand) => 1 + Math.floor(rand() * 6);

export function cryptoRandom() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 4294967296;
}

// Both sides roll one die; the higher starts and plays those two numbers.
export function rollOpening(game, rand = cryptoRandom) {
  if (game.phase !== 'opening') throw new Error('Not the opening roll');
  let w, b;
  const ties = [];
  do {
    w = randomDie(rand); b = randomDie(rand);
    if (w === b) ties.push(w);
  } while (w === b);
  game.turn = w > b ? WHITE : BLACK;
  game.dice = game.turn === WHITE ? [w, b] : [b, w];
  game.phase = 'move';
  game.log.push({ type: 'opening', white: w, black: b, ties, player: game.turn });
  return game;
}

export function canDouble(game, p = game.turn) {
  const c = game.cube;
  return game.phase === 'roll' && game.turn === p && c.enabled && c.value < 64 && (c.owner === -1 || c.owner === p);
}

// Rolls for the player on turn. If they cannot move, the turn passes at once
// and the log says so.
export function roll(game, rand = cryptoRandom) {
  if (game.phase !== 'roll') throw new Error('Not time to roll');
  game.dice = [randomDie(rand), randomDie(rand)];
  game.phase = 'move';
  game.log.push({ type: 'roll', player: game.turn, dice: game.dice.slice() });
  if (!legalSteps(game.pos, game.turn, diceList(game.dice)).length) {
    game.log.push({ type: 'move', player: game.turn, dice: game.dice.slice(), steps: [] });
    game.turn = other(game.turn);
    game.phase = 'roll';
    game.dice = [];
    return { blocked: true };
  }
  return { blocked: false };
}

// Plays a whole turn, checking every checker move. Throws if it breaks a rule.
export function playTurn(game, steps) {
  if (game.phase !== 'move') throw new Error('Not time to move');
  const p = game.turn;
  let pos = game.pos;
  let dice = diceList(game.dice);
  const done = [];
  for (const s of steps) {
    const ok = legalSteps(pos, p, dice).find((m) => m.from === s.from && m.die === s.die);
    if (!ok) throw new Error('That move is not allowed');
    pos = step(pos, p, s.from, s.die).pos;
    dice = without(dice, dice.indexOf(s.die));
    done.push(ok);
    if (pos[p][OFF] === CHECKERS) break;
  }
  if (pos[p][OFF] !== CHECKERS && legalSteps(pos, p, dice).length) throw new Error('You can still move');
  game.pos = pos;
  game.log.push({ type: 'move', player: p, dice: game.dice.slice(), steps: done });
  game.dice = [];
  if (pos[p][OFF] === CHECKERS) {
    const kind = winKind(pos, p);
    return finish(game, p, kind, game.cube.value * kind);
  }
  game.turn = other(p);
  game.phase = 'roll';
  return game;
}

export function offerDouble(game) {
  if (!canDouble(game)) throw new Error('You cannot double now');
  game.phase = 'doubled';
  game.log.push({ type: 'double', player: game.turn, value: game.cube.value * 2 });
  return game;
}

export function takeDouble(game) {
  if (game.phase !== 'doubled') throw new Error('No double to take');
  game.cube.value *= 2;
  game.cube.owner = other(game.turn);
  game.phase = 'roll';
  game.log.push({ type: 'take', player: other(game.turn), value: game.cube.value });
  return game;
}

export function dropDouble(game) {
  if (game.phase !== 'doubled') throw new Error('No double to drop');
  game.log.push({ type: 'drop', player: other(game.turn) });
  return finish(game, game.turn, 'drop', game.cube.value);
}

// Resigning loses a single game at the cube's current value.
export function resign(game, p) {
  if (game.phase === 'over') return game;
  game.log.push({ type: 'resign', player: p });
  return finish(game, other(p), 'resign', game.cube.value);
}

function finish(game, winner, kind, points) {
  game.phase = 'over';
  game.winner = winner;
  game.kind = kind;
  game.points = points;
  game.dice = [];
  return game;
}

// Checks a game object that came from storage or the network.
export function isGame(g) {
  return !!g && Array.isArray(g.pos) && g.pos.length === 2 && g.pos.every((s) => Array.isArray(s) && s.length === 26)
    && typeof g.phase === 'string' && g.cube && Array.isArray(g.log)
    && g.pos.every((s) => s.reduce((a, b) => a + b, 0) === CHECKERS);
}
