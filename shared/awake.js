// Keeps the screen on while a game is being played, so it doesn't go dark
// while someone is thinking. Used by every game.

const EVERY = 2000; // ms

// `playing` says whether a game is in progress. It is asked every couple of
// seconds, so games needn't say when one starts, ends or is paused. Browsers
// let the screen sleep again when the page is hidden or closed. Some can't do
// this, or won't when the battery is low: then the screen times out as usual.
export function keepAwake(playing) {
  if (!('wakeLock' in navigator)) return;
  let lock = null;
  let busy = false;
  async function check() {
    if (busy) return;
    busy = true;
    try {
      const wanted = !document.hidden && playing();
      if (wanted && !lock) {
        const got = await navigator.wakeLock.request('screen');
        lock = got;
        got.addEventListener('release', () => { if (lock === got) lock = null; });
        if (got.released) lock = null;
      } else if (!wanted && lock) await lock.release();
    } catch { /* not allowed just now: ask again next time */ }
    busy = false;
  }
  setInterval(check, EVERY);
  document.addEventListener('visibilitychange', check);
  check();
}
