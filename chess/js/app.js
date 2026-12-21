import { Chess } from './vendor/chess.js';
import { ratingToAiDepth, ratingToBlunderChance, DEFAULT_RATING } from './shared/rating.js';
import { randomName } from './shared/names.js';

// ---------------------------------------------------------------------------
// Player identity (anonymous device token in localStorage)
// ---------------------------------------------------------------------------
const STORE_KEY = 'ksc_player';

function loadLocalPlayer() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)); } catch { return null; }
}
function saveLocalPlayer(p) {
  localStorage.setItem(STORE_KEY, JSON.stringify(p));
}

let player = loadLocalPlayer();

async function api(path, method = 'GET', body) {
  // Relative to this page, so it reaches /chess/api/… wherever chess is served.
  const res = await fetch('api' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  return res.json();
}

async function ensurePlayer(name) {
  const { player: p } = await api('/player', 'POST', {
    id: player ? player.id : undefined,
    // New players get a fun generated name instead of "Anonymous Knight".
    name: name || (player ? player.display_name : randomName())
  });
  player = p;
  saveLocalPlayer(p);
  return p;
}

async function refreshPlayer() {
  if (!player) return;
  const { player: p } = await api('/player/' + player.id);
  if (p) { player = p; saveLocalPlayer(p); }
}

// ---------------------------------------------------------------------------
// Unicode chess pieces
// ---------------------------------------------------------------------------
const GLYPH = {
  wp: '♙', wn: '♘', wb: '♗', wr: '♖', wq: '♕', wk: '♔',
  bp: '♟', bn: '♞', bb: '♝', br: '♜', bq: '♛', bk: '♚'
};

const app = document.getElementById('app');
const FILES = ['a','b','c','d','e','f','g','h'];

function toast(text) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2200);
}

function el(html) {
  const d = document.createElement('div');
  d.innerHTML = html.trim();
  return d.firstElementChild;
}

// ---------------------------------------------------------------------------
// Masthead
// ---------------------------------------------------------------------------
function masthead() {
  const name = player ? player.display_name : 'Guest';
  const rating = player ? Math.round(player.rating) : '—';
  return `
    <div class="masthead">
      <div class="brand" role="button" data-nav="home">
        <div class="crest">♞</div>
        <div>
          <h1>Knight School</h1>
          <div class="tag">learn · play · climb the ranks</div>
        </div>
      </div>
      <div class="identity">
        <div class="who">
          <span class="nm">${escapeHtml(name)}</span>
          <span class="rt">${rating} Elo</span>
        </div>
        <button data-edit-name title="Edit name">✎</button>
      </div>
    </div>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => (
    { '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]
  ));
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------
function route() {
  const hash = location.hash.slice(1);
  if (hash.startsWith('play/')) return renderPvP(hash.slice(5));
  if (hash === 'ai') return renderAiSetup();
  return renderHome();
}

window.addEventListener('hashchange', route);

// Navigate to a hash route ('' = home). Assigning the hash we're already on
// does not fire hashchange, so render the route directly in that case — this
// matters for games (e.g. resumed AI games) created while already on home.
function navTo(target) {
  if (location.hash.slice(1) === target) route();
  else location.hash = target;
}

// global click handlers for masthead
document.addEventListener('click', (e) => {
  const nav = e.target.closest('[data-nav]');
  if (nav) { navTo(nav.dataset.nav === 'home' ? '' : nav.dataset.nav); }
  if (e.target.closest('[data-edit-name]')) editNameModal();
});

// ---------------------------------------------------------------------------
// Home screen
// ---------------------------------------------------------------------------
async function renderHome() {
  if (currentGame) currentGame.dispose();
  app.innerHTML = masthead() + `
    <div class="fade-in">
      <div class="home-hero">
        <h2>Ready for a match?</h2>
        <p>Play a clever computer that matches your skill, or challenge a friend on another device.</p>
      </div>
      <div class="mode-grid">
        <button class="card mode" data-nav="ai">
          <div class="corner"></div>
          <span class="icon">🤖</span>
          <h3>Play the Computer</h3>
          <p>An opponent tuned to your exact rating. Win and it gets tougher.</p>
        </button>
        <button class="card mode" id="pvp-btn">
          <div class="corner"></div>
          <span class="icon">🤝</span>
          <h3>Challenge a Friend</h3>
          <p>Get a private link to share. Play live, move-by-move, on any device.</p>
        </button>
      </div>

      <div id="continue-wrap" style="display:none">
        <div class="section-title">Continue Playing</div>
        <div class="card" id="continue"></div>
      </div>

      <div class="section-title">Top Knights</div>
      <div class="card" id="leaderboard">Loading…</div>

      <div class="section-title">Your Recent Games</div>
      <div class="card" id="history">Loading…</div>
    </div>`;

  app.querySelector('#pvp-btn').addEventListener('click', startPvP);

  loadActiveGames();
  loadLeaderboard();
  loadHistory();
}

// Unfinished games the player can jump back into.
async function loadActiveGames() {
  const wrap = app.querySelector('#continue-wrap');
  const box = app.querySelector('#continue');
  if (!box || !player) return;
  let games;
  try { ({ games } = await api('/games/active/' + player.id)); } catch { games = null; }
  if (!games || !games.length) { if (wrap) wrap.style.display = 'none'; return; }
  if (wrap) wrap.style.display = '';
  box.innerHTML = games.map(g => {
    const asWhite = g.white_id === player.id;
    const oppRaw = asWhite ? g.black_name : g.white_name;
    const opp = oppRaw || (g.mode === 'ai' ? 'Computer' : 'a friend');
    let moves = 0;
    try { const c = new Chess(); if (g.pgn) c.loadPgn(g.pgn); moves = c.history().length; } catch {}
    const lvl = Number(g.ai_level);
    const tag = g.mode === 'ai' ? `level ${Number.isFinite(lvl) ? lvl : '?'}` : 'friend';
    return `
      <div class="row">
        <span class="who">${g.mode === 'ai' ? '🤖' : '🤝'} vs ${escapeHtml(opp)}
          <small style="color:var(--ink-soft);font-weight:600">· ${moves} move${moves === 1 ? '' : 's'} · ${tag}</small></span>
        <button class="btn gold small" data-resume="${escapeHtml(g.id)}">Resume</button>
      </div>`;
  }).join('');
  box.querySelectorAll('[data-resume]').forEach(btn => {
    btn.addEventListener('click', () => resumeGame(games.find(x => x.id === btn.dataset.resume)));
  });
}

function resumeGame(g) {
  if (!g) return;
  if (g.mode === 'pvp') { location.hash = 'play/' + g.id; return; }
  const humanColor = g.white_id === player.id ? 'w' : 'b';
  if (currentGame) currentGame.dispose();
  currentGame = new AiGame(humanColor, { id: g.id, pgn: g.pgn, aiLevel: g.ai_level });
}

async function loadLeaderboard() {
  const box = app.querySelector('#leaderboard');
  if (!box) return;
  const { leaderboard } = await api('/leaderboard');
  if (!leaderboard || !leaderboard.length) {
    box.innerHTML = `<p style="color:var(--ink-soft);font-weight:600">No ranked games yet — be the first to climb!</p>`;
    return;
  }
  box.innerHTML = leaderboard.map((p, i) => `
    <div class="row">
      <span class="rank">${i + 1}</span>
      <span class="who">${escapeHtml(p.display_name)}</span>
      <span class="score">${Math.round(p.rating)} · ${p.wins}W ${p.losses}L ${p.draws}D</span>
    </div>`).join('');
}

async function loadHistory() {
  const box = app.querySelector('#history');
  if (!box || !player) return;
  const { games } = await api('/games/' + player.id);
  if (!games || !games.length) {
    box.innerHTML = `<p style="color:var(--ink-soft);font-weight:600">No games played yet. Your match history will appear here.</p>`;
    return;
  }
  box.innerHTML = games.map(g => {
    const asWhite = g.white_id === player.id;
    const opp = asWhite ? (g.black_name || 'Computer') : (g.white_name || 'Computer');
    let res = 'res-d', label = 'Draw';
    if (g.result === '1-0') { res = asWhite ? 'res-w' : 'res-l'; label = asWhite ? 'Won' : 'Lost'; }
    else if (g.result === '0-1') { res = asWhite ? 'res-l' : 'res-w'; label = asWhite ? 'Lost' : 'Won'; }
    const after = asWhite ? g.white_rating_after : g.black_rating_after;
    const before = asWhite ? g.white_rating_before : g.black_rating_before;
    const delta = Math.round(after - before);
    const sign = delta >= 0 ? '+' : '';
    return `
      <div class="row">
        <span class="who">${g.mode === 'ai' ? '🤖' : '🤝'} vs ${escapeHtml(opp)}</span>
        <span class="${res}">${label} <small style="color:var(--ink-soft)">(${sign}${delta})</small></span>
      </div>`;
  }).join('');
}

// ---------------------------------------------------------------------------
// Name modal
// ---------------------------------------------------------------------------
function editNameModal() {
  // Suggest a fun name for brand-new players; keep the current one otherwise.
  const suggestion = player ? player.display_name : randomName();
  const overlay = el(`
    <div class="overlay">
      <div class="card modal">
        <h2>What's your name?</h2>
        <p>Pick a name other players will see on the leaderboard — or roll the dice for a fun one.</p>
        <input id="nm" maxlength="24" placeholder="e.g. Sneaky Knight" value="${escapeHtml(suggestion)}" />
        <div class="btn-row">
          <button class="btn ghost" id="shuffle">🎲 Surprise me</button>
          <button class="btn gold" id="save">Save</button>
        </div>
      </div>
    </div>`);
  document.body.appendChild(overlay);
  const input = overlay.querySelector('#nm');
  input.focus();
  input.select();
  overlay.querySelector('#shuffle').addEventListener('click', () => {
    input.value = randomName();
    input.focus();
  });
  overlay.querySelector('#save').addEventListener('click', async () => {
    const name = input.value.trim() || randomName();
    await ensurePlayer(name);
    overlay.remove();
    route();
  });
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
}

// ---------------------------------------------------------------------------
// Board rendering (shared by AI + PvP)
// ---------------------------------------------------------------------------
class BoardView {
  constructor(mount, { orientation = 'w', onMove }) {
    this.mount = mount;
    this.orientation = orientation;
    this.onMove = onMove;
    this.selected = null;
    this.legalTargets = [];
    this.lastMove = null;
    this.interactive = true;
    this.render(new Chess().fen());
  }

  setInteractive(v) { this.interactive = v; }

  render(fen, opts = {}) {
    this.fen = fen;
    const chess = new Chess(fen);
    this.lastMove = opts.lastMove || this.lastMove;
    const board = chess.board();
    const inCheck = chess.inCheck();
    const turn = chess.turn();

    const ranks = this.orientation === 'w' ? [0,1,2,3,4,5,6,7] : [7,6,5,4,3,2,1,0];
    const files = this.orientation === 'w' ? [0,1,2,3,4,5,6,7] : [7,6,5,4,3,2,1,0];

    let html = '<div class="board">';
    for (const r of ranks) {
      for (const c of files) {
        const piece = board[r][c];
        const square = FILES[c] + (8 - r);
        const isLight = (r + c) % 2 === 0;
        const classes = ['sq', isLight ? 'light' : 'dark'];
        if (this.selected === square) classes.push('sel');
        if (this.legalTargets.includes(square)) {
          classes.push('target');
          if (piece) classes.push('capture');
        }
        if (this.lastMove && (this.lastMove.from === square || this.lastMove.to === square))
          classes.push('last');
        if (inCheck && piece && piece.type === 'k' && piece.color === turn)
          classes.push('check');

        const glyph = piece ? GLYPH[piece.color + piece.type] : '';
        const coordFile = (r === (this.orientation === 'w' ? 7 : 0))
          ? `<span class="coord file">${FILES[c]}</span>` : '';
        const coordRank = (c === (this.orientation === 'w' ? 0 : 7))
          ? `<span class="coord rank">${8 - r}</span>` : '';
        html += `<div class="${classes.join(' ')}" data-sq="${square}">${coordFile}${coordRank}<span class="piece">${glyph}</span></div>`;
      }
    }
    html += '</div>';
    this.mount.innerHTML = html;

    this.mount.querySelectorAll('.sq').forEach(sq => {
      sq.addEventListener('click', () => this.onSquare(sq.dataset.sq));
    });

    if (opts.animate) this.animateMove(opts.animate);
  }

  // Slide the just-moved piece from its origin square to its destination so the
  // move is visible (used for the opponent's move, which would otherwise snap).
  animateMove(move) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const fromEl = this.mount.querySelector(`[data-sq="${move.from}"]`);
    const toEl = this.mount.querySelector(`[data-sq="${move.to}"]`);
    if (!fromEl || !toEl) return;
    const pieceEl = toEl.querySelector('.piece');
    if (!pieceEl) return;

    const a = fromEl.getBoundingClientRect();
    const b = toEl.getBoundingClientRect();
    const dx = a.left - b.left;
    const dy = a.top - b.top;
    if (!dx && !dy) return;

    // Lift the destination square above its neighbours so the travelling piece
    // is drawn on top of the squares it crosses.
    toEl.style.zIndex = '5';
    pieceEl.style.transition = 'none';
    pieceEl.style.transform = `translate(${dx}px, ${dy}px)`;
    void pieceEl.offsetWidth; // force the start position before transitioning

    requestAnimationFrame(() => {
      pieceEl.style.transition = 'transform .32s cubic-bezier(.22,.61,.36,1)';
      pieceEl.style.transform = 'translate(0, 0)';
    });

    const cleanup = () => {
      pieceEl.style.transition = '';
      pieceEl.style.transform = '';
      toEl.style.zIndex = '';
      pieceEl.removeEventListener('transitionend', cleanup);
    };
    pieceEl.addEventListener('transitionend', cleanup);
  }

  onSquare(square) {
    if (!this.interactive) return;
    const chess = new Chess(this.fen);

    if (this.selected) {
      // attempt move
      const move = this.legalTargets.includes(square);
      if (move) {
        let promotion;
        const piece = chess.get(this.selected);
        const rank = square[1];
        if (piece && piece.type === 'p' && (rank === '8' || rank === '1')) {
          promotion = 'q'; // auto-queen (simple + child-friendly)
        }
        this.onMove({ from: this.selected, to: square, promotion });
        this.selected = null;
        this.legalTargets = [];
        return;
      }
    }

    // select a piece of the side to move
    const piece = chess.get(square);
    if (piece && piece.color === chess.turn()) {
      this.selected = square;
      this.legalTargets = chess.moves({ square, verbose: true }).map(m => m.to);
    } else {
      this.selected = null;
      this.legalTargets = [];
    }
    this.render(this.fen);
  }

  flip(orientation) { this.orientation = orientation; this.render(this.fen); }
  dispose() {}
}

// move list rendering
function renderMoves(chess) {
  const history = chess.history();
  let html = '';
  for (let i = 0; i < history.length; i += 2) {
    const num = i / 2 + 1;
    html += `<span class="num">${num}.</span>`;
    html += `<span class="mv${i === history.length - 1 ? ' hl' : ''}">${history[i]}</span>`;
    html += `<span class="mv${i + 1 === history.length - 1 ? ' hl' : ''}">${history[i + 1] || ''}</span>`;
  }
  return html || '<span class="num" style="grid-column:1/4;color:var(--ink-soft)">No moves yet.</span>';
}

// ---------------------------------------------------------------------------
// Game controller base
// ---------------------------------------------------------------------------
let currentGame = null;

// ---------------------------------------------------------------------------
// AI Game
// ---------------------------------------------------------------------------
function renderAiSetup() {
  if (currentGame) currentGame.dispose();
  app.innerHTML = masthead() + `
    <button class="back-link" data-nav="home">← Back</button>
    <div class="card modal fade-in" style="margin:0 auto;max-width:440px">
      <h2>Play the Computer</h2>
      <p>The computer plays at your level (${player ? Math.round(player.rating) : DEFAULT_RATING} Elo). Choose your side.</p>
      <div class="choose-color">
        <div class="diff" data-color="w">♔ Play as White</div>
        <div class="diff" data-color="b">♚ Play as Black</div>
      </div>
    </div>`;
  app.querySelectorAll('[data-color]').forEach(b => {
    b.addEventListener('click', () => startAiGame(b.dataset.color));
  });
}

class AiGame {
  constructor(humanColor, resume = null) {
    this.id = (resume && resume.id) || crypto.randomUUID();
    this.chess = new Chess();
    if (resume && resume.pgn) { try { this.chess.loadPgn(resume.pgn); } catch {} }
    this.humanColor = humanColor;
    this.aiColor = humanColor === 'w' ? 'b' : 'w';
    this.rating = player ? player.rating : DEFAULT_RATING;
    // Keep the difficulty a resumed game was started at, if known. Coerce to a
    // sane number — never trust the stored value, since it ends up in the board
    // markup for the Computer seat.
    const resumedLevel = resume ? Number(resume.aiLevel) : NaN;
    this.depth = Number.isFinite(resumedLevel) && resumedLevel > 0
      ? resumedLevel
      : ratingToAiDepth(this.rating);
    this.blunder = ratingToBlunderChance(this.rating);
    this.finished = false;
    // Autosave sequencing: only one /game/save is ever in flight at a time, so
    // saves reach the worker strictly in order and a stale PGN can't overwrite
    // a newer one.
    this._pendingPgn = null;
    this._pendingPly = 0;
    this._lastSavedPgn = null;
    this._saving = false;
    this._saveChain = Promise.resolve();
    this.worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this.onAiMove(e.data.move);
    this.thinking = false;
    this.render();
    this.afterMove({ silent: true }); // paint move list + status for resumed games
    this.save();
    // Let the computer move if it's its turn (fresh game as White, or resumed).
    if (!this.chess.isGameOver() && this.chess.turn() === this.aiColor) this.requestAi();
  }

  // Persist in-progress state so the game can be resumed after a reload.
  // Records the latest PGN and (re)starts the sender if it isn't already running.
  save() {
    if (this.finished) return;
    this._pendingPgn = this.chess.pgn();
    this._pendingPly = this.chess.history().length;
    if (!this._saving) this._saveChain = this._flushSaves();
  }

  // Sends queued saves one at a time, awaiting each response before the next,
  // and always converges on the most recent PGN.
  async _flushSaves() {
    this._saving = true;
    try {
      while (!this.finished && this._pendingPgn !== this._lastSavedPgn) {
        const pgn = this._pendingPgn;
        const ply = this._pendingPly;
        await api('/game/save', 'POST', {
          gameId: this.id,
          playerId: player.id,
          playerName: player.display_name,
          playerColor: this.humanColor,
          aiLevel: this.depth,
          pgn,
          ply
        });
        this._lastSavedPgn = pgn;
      }
    } catch {
      // Network hiccup — the next move's save() will retry from the latest state.
    } finally {
      this._saving = false;
    }
  }

  render() {
    const meName = player ? player.display_name : 'You';
    app.innerHTML = masthead() + `
      <button class="back-link" data-nav="home">← Leave game</button>
      <div class="game-wrap fade-in">
        <div>
          <div class="seat">
            <span class="nm"><span class="dot on"></span>🤖 Computer <small style="color:var(--ink-soft)">(lvl ${this.depth})</small></span>
            <span id="top-turn"></span>
          </div>
          <div class="board-frame"><div id="board"></div></div>
          <div class="seat bottom">
            <span class="nm"><span class="dot on"></span>${escapeHtml(meName)} <small style="color:var(--ink-soft)">(${Math.round(this.rating)})</small></span>
            <span id="bot-turn"></span>
          </div>
        </div>
        <div class="side">
          <div class="card status-card">
            <div class="big" id="status">Your move</div>
            <div class="sub" id="substatus">Tap a piece to begin.</div>
          </div>
          <div class="card">
            <div class="section-title" style="margin:0 0 10px">Moves</div>
            <div class="moves" id="moves"></div>
          </div>
          <button class="btn ghost" id="resign">Resign</button>
        </div>
      </div>`;

    this.board = new BoardView(app.querySelector('#board'), {
      orientation: this.humanColor,
      onMove: (m) => this.humanMove(m)
    });
    this.board.render(this.chess.fen());
    app.querySelector('#resign').addEventListener('click', () => this.resign());
    this.updateStatus();
  }

  humanMove(m) {
    if (this.finished || this.thinking) return;
    if (this.chess.turn() !== this.humanColor) return;
    let res;
    try { res = this.chess.move(m); } catch { res = null; }
    if (!res) return;
    this.board.render(this.chess.fen(), { lastMove: res });
    this.afterMove();
    if (!this.finished) this.requestAi();
  }

  requestAi() {
    this.thinking = true;
    this.updateStatus();
    // small delay so the move feels deliberate
    setTimeout(() => {
      this.worker.postMessage({
        fen: this.chess.fen(), depth: this.depth, blunderChance: this.blunder
      });
    }, 350);
  }

  onAiMove(move) {
    if (this.finished || !move) return;
    const res = this.chess.move(move);
    this.thinking = false;
    this.board.render(this.chess.fen(), { lastMove: res, animate: { from: res.from, to: res.to } });
    this.afterMove();
  }

  afterMove(opts = {}) {
    app.querySelector('#moves').innerHTML = renderMoves(this.chess);
    app.querySelector('#moves').scrollTop = 1e9;
    this.updateStatus();
    if (this.chess.isGameOver()) { if (!opts.silent) this.endGame(); return; }
    if (!opts.silent) this.save();
  }

  updateStatus() {
    const status = app.querySelector('#status');
    const sub = app.querySelector('#substatus');
    const top = app.querySelector('#top-turn');
    const bot = app.querySelector('#bot-turn');
    if (!status) return;
    top.innerHTML = ''; bot.innerHTML = '';
    if (this.finished) return;
    const myTurn = this.chess.turn() === this.humanColor;
    if (this.thinking) {
      status.textContent = 'Computer is thinking…';
      sub.textContent = 'Plotting its next move.';
      top.innerHTML = '<span class="turn-pill">Thinking</span>';
    } else if (myTurn) {
      status.textContent = this.chess.inCheck() ? 'Check! Your move' : 'Your move';
      sub.textContent = 'Tap a piece, then tap where to go.';
      bot.innerHTML = '<span class="turn-pill">Your turn</span>';
    }
  }

  async endGame() {
    this.finished = true;
    const result = this.chess.isCheckmate()
      ? (this.chess.turn() === 'w' ? '0-1' : '1-0')
      : '1/2-1/2';
    let outcome;
    if (result === '1/2-1/2') outcome = 'draw';
    else if ((result === '1-0' && this.humanColor === 'w') || (result === '0-1' && this.humanColor === 'b'))
      outcome = 'win';
    else outcome = 'loss';

    // Make sure any in-flight autosave lands before the finishing upsert, so a
    // late save can't rewind the PGN after the game is recorded as finished.
    await this._saveChain.catch(() => {});
    const before = this.rating;
    const { player: updated } = await api('/game/ai/finish', 'POST', {
      gameId: this.id,
      playerId: player.id,
      playerName: player.display_name,
      playerColor: this.humanColor,
      result,
      aiLevel: this.depth,
      pgn: this.chess.pgn(),
      ply: this.chess.history().length
    });
    if (updated) { player = updated; saveLocalPlayer(updated); }
    const delta = Math.round((player.rating) - before);
    this.showResult(outcome, delta);
  }

  showResult(outcome, delta) {
    const titles = { win: '🎉 You win!', loss: 'Checkmate — you lost', draw: '🤝 It\'s a draw' };
    const sign = delta >= 0 ? '+' : '';
    const overlay = el(`
      <div class="overlay">
        <div class="card modal">
          <h2>${titles[outcome]}</h2>
          <p>Rating ${sign}${delta} → <strong>${Math.round(player.rating)} Elo</strong></p>
          <div class="btn-row">
            <button class="btn gold" id="again">Play again</button>
            <button class="btn ghost" id="home">Home</button>
          </div>
        </div>
      </div>`);
    document.body.appendChild(overlay);
    overlay.querySelector('#again').addEventListener('click', () => { overlay.remove(); startAiGame(this.humanColor); });
    overlay.querySelector('#home').addEventListener('click', () => { overlay.remove(); navTo(''); });
  }

  resign() {
    if (this.finished) return;
    this.finished = true;
    this.endGameResign();
  }

  async endGameResign() {
    const result = this.humanColor === 'w' ? '0-1' : '1-0';
    await this._saveChain.catch(() => {});
    const before = this.rating;
    const { player: updated } = await api('/game/ai/finish', 'POST', {
      gameId: this.id, playerId: player.id, playerName: player.display_name,
      playerColor: this.humanColor, result, aiLevel: this.depth,
      pgn: this.chess.pgn(), ply: this.chess.history().length
    });
    if (updated) { player = updated; saveLocalPlayer(updated); }
    this.showResult('loss', Math.round(player.rating - before));
  }

  dispose() { if (this.worker) this.worker.terminate(); }
}

async function startAiGame(color) {
  await ensurePlayer();
  if (currentGame) currentGame.dispose();
  currentGame = new AiGame(color);
}

// ---------------------------------------------------------------------------
// PvP Game (WebSocket)
// ---------------------------------------------------------------------------
async function startPvP() {
  await ensurePlayer();
  const { roomId } = await api('/room', 'POST', { playerId: player.id, playerName: player.display_name });
  location.hash = 'play/' + roomId;
}

class PvpGame {
  constructor(roomId) {
    this.roomId = roomId;
    this.chess = new Chess();
    this.color = null;
    this.players = { w: null, b: null };
    this.connected = { w: false, b: false };
    this.started = false;
    this.finished = false;
    this.lastMove = null;
    this.render();
    this.connect();
  }

  connect() {
    const wsUrl = new URL('ws/' + encodeURIComponent(this.roomId), location.href);
    wsUrl.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    wsUrl.search = `?playerId=${encodeURIComponent(player.id)}&name=${encodeURIComponent(player.display_name)}`;
    wsUrl.hash = '';
    const url = wsUrl.href;
    this.ws = new WebSocket(url);
    this.ws.onmessage = (e) => this.onMessage(JSON.parse(e.data));
    this.ws.onclose = () => { if (!this.finished) this.setStatus('Disconnected', 'Reconnecting…'); setTimeout(() => { if (!this.finished) this.connect(); }, 1500); };
  }

  onMessage(msg) {
    switch (msg.type) {
      case 'init':
        this.color = msg.color;
        this.players = msg.players;
        this.started = msg.started;
        if (msg.pgn) this.chess.loadPgn(msg.pgn);
        this.board.flip(this.color === 'b' ? 'b' : 'w');
        this.board.render(this.chess.fen());
        this.refreshSeats();
        this.updateStatus();
        break;
      case 'presence':
        this.players = msg.players;
        this.connected = msg.connected;
        this.started = msg.started;
        this.refreshSeats();
        this.updateStatus();
        break;
      case 'move': {
        this.chess.loadPgn(msg.pgn);
        this.lastMove = { from: msg.move.from, to: msg.move.to };
        this.board.render(this.chess.fen(), { lastMove: this.lastMove, animate: this.lastMove });
        app.querySelector('#moves').innerHTML = renderMoves(this.chess);
        this.updateStatus();
        break;
      }
      case 'gameover':
        this.finished = true;
        this.chess.loadPgn(msg.pgn);
        this.board.render(this.chess.fen());
        this.showResult(msg);
        break;
      case 'error':
        toast(msg.message);
        break;
    }
  }

  render() {
    app.innerHTML = masthead() + `
      <button class="back-link" data-nav="home">← Leave game</button>
      <div class="game-wrap fade-in">
        <div>
          <div class="seat" id="seat-top"><span class="nm"><span class="dot"></span>Waiting…</span><span id="top-turn"></span></div>
          <div class="board-frame"><div id="board"></div></div>
          <div class="seat bottom" id="seat-bottom"><span class="nm"><span class="dot"></span>You</span><span id="bot-turn"></span></div>
        </div>
        <div class="side">
          <div class="card status-card">
            <div class="big" id="status">Connecting…</div>
            <div class="sub" id="substatus">Setting up the board.</div>
          </div>
          <div class="card" id="invite-card">
            <div class="section-title" style="margin:0 0 8px">Invite your friend</div>
            <p style="font-weight:600;font-size:13px;color:var(--ink-soft)">Share this link. The first to open it plays the other colour.</p>
            <div class="share">
              <input id="link" readonly value="${location.href}" />
              <button class="btn gold small" id="copy">Copy</button>
            </div>
          </div>
          <div class="card">
            <div class="section-title" style="margin:0 0 10px">Moves</div>
            <div class="moves" id="moves"></div>
          </div>
          <button class="btn ghost" id="resign">Resign</button>
        </div>
      </div>`;

    this.board = new BoardView(app.querySelector('#board'), {
      orientation: 'w',
      onMove: (m) => this.sendMove(m)
    });
    this.board.render(this.chess.fen());

    app.querySelector('#copy').addEventListener('click', () => {
      navigator.clipboard.writeText(location.href).then(() => toast('Link copied!'));
    });
    app.querySelector('#resign').addEventListener('click', () => {
      if (this.finished) return;
      this.ws.send(JSON.stringify({ type: 'resign' }));
    });
  }

  sendMove(m) {
    if (this.finished || !this.started) { toast('Waiting for your opponent.'); return; }
    if (this.color !== this.chess.turn()) { toast('Not your turn.'); return; }
    // optimistic validation
    const test = new Chess(this.chess.fen());
    let res; try { res = test.move(m); } catch { res = null; }
    if (!res) return;
    this.ws.send(JSON.stringify({ type: 'move', from: m.from, to: m.to, promotion: m.promotion }));
  }

  refreshSeats() {
    const topColor = this.color === 'b' ? 'w' : 'b';
    const botColor = this.color === 'b' ? 'b' : 'w';
    const top = app.querySelector('#seat-top');
    const bot = app.querySelector('#seat-bottom');
    const fmt = (c) => {
      const p = this.players[c];
      const on = this.connected[c];
      const label = p ? escapeHtml(p.name) : 'Waiting for player…';
      const me = p && p.id === player.id ? ' (you)' : '';
      const piece = c === 'w' ? '♔' : '♚';
      return `<span class="nm"><span class="dot ${on ? 'on' : ''}"></span>${piece} ${label}${me}</span><span id="${c === topColor ? 'top' : 'bot'}-turn"></span>`;
    };
    top.innerHTML = fmt(topColor);
    bot.innerHTML = fmt(botColor);
    // hide invite once both seats filled
    const invite = app.querySelector('#invite-card');
    if (invite) invite.style.display = (this.players.w && this.players.b) ? 'none' : '';
  }

  setStatus(big, sub) {
    const s = app.querySelector('#status'); const ss = app.querySelector('#substatus');
    if (s) s.textContent = big; if (ss) ss.textContent = sub;
  }

  updateStatus() {
    if (this.finished) return;
    if (!this.started || !this.players.w || !this.players.b) {
      this.setStatus('Waiting for opponent', 'Share the invite link to begin.');
      return;
    }
    const myTurn = this.chess.turn() === this.color;
    if (this.chess.inCheck()) {
      this.setStatus(myTurn ? 'Check! Your move' : 'You gave check', myTurn ? 'Get your king to safety.' : 'Opponent to respond.');
    } else {
      this.setStatus(myTurn ? 'Your move' : "Opponent's move", myTurn ? 'Make it count.' : 'Sit tight.');
    }
    const myTurnPill = '<span class="turn-pill">Your turn</span>';
    const botTurn = app.querySelector('#bot-turn');
    const topTurn = app.querySelector('#top-turn');
    if (botTurn) botTurn.innerHTML = myTurn ? myTurnPill : '';
    if (topTurn) topTurn.innerHTML = !myTurn ? myTurnPill : '';
  }

  showResult(msg) {
    let outcome = 'draw';
    if (msg.result !== '1/2-1/2') {
      const iWon = (msg.result === '1-0' && this.color === 'w') || (msg.result === '0-1' && this.color === 'b');
      outcome = iWon ? 'win' : 'loss';
    }
    const titles = {
      win: '🎉 You win!',
      loss: msg.reason === 'resignation' ? 'Opponent won' : 'You lost',
      draw: '🤝 Draw'
    };
    // update local rating if provided
    let deltaLine = '';
    if (msg.ratingInfo) {
      const mine = msg.ratingInfo.white.id === player.id ? msg.ratingInfo.white : msg.ratingInfo.black;
      const delta = Math.round(mine.after - mine.before);
      player.rating = mine.after; saveLocalPlayer(player);
      const sign = delta >= 0 ? '+' : '';
      deltaLine = `Rating ${sign}${delta} → <strong>${Math.round(mine.after)} Elo</strong>`;
    }
    const reasonLabel = msg.reason === 'resignation' ? 'by resignation' :
      msg.reason === 'checkmate' ? 'by checkmate' : '';
    const overlay = el(`
      <div class="overlay">
        <div class="card modal">
          <h2>${titles[outcome]}</h2>
          <p>${reasonLabel ? reasonLabel + '<br>' : ''}${deltaLine}</p>
          <div class="btn-row">
            <button class="btn gold" id="rematch">New game</button>
            <button class="btn ghost" id="home">Home</button>
          </div>
        </div>
      </div>`);
    document.body.appendChild(overlay);
    overlay.querySelector('#rematch').addEventListener('click', () => { overlay.remove(); startPvP(); });
    overlay.querySelector('#home').addEventListener('click', () => { overlay.remove(); navTo(''); });
  }

  dispose() { if (this.ws) { this.finished = true; this.ws.close(); } }
}

async function renderPvP(roomId) {
  await ensurePlayer();
  if (currentGame) currentGame.dispose();
  currentGame = new PvpGame(roomId);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
(async function boot() {
  const isNewPlayer = !player; // no player stored locally yet → first visit
  await ensurePlayer();         // assigns a fun generated name for new players
  route();
  // Greet first-time visitors with the name modal so they can keep their
  // generated name, roll for another, or enter their own.
  if (isNewPlayer && !sessionStorage.getItem('greeted')) {
    sessionStorage.setItem('greeted', '1');
    editNameModal();
  }
  refreshPlayer();
})();
