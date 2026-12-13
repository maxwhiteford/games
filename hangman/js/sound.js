// Tiny sound effects made in the browser, so there are no audio files to download.

let ctx = null;

function audio() {
  if (!ctx) {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function tone(freq, start, dur, { type = 'sine', gain = 0.18, slideTo } = {}) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + start;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

function pop() {
  const a = audio();
  if (!a) return;
  const len = Math.floor(a.sampleRate * 0.12);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  const src = a.createBufferSource();
  const g = a.createGain();
  g.gain.value = 0.5;
  src.buffer = buf;
  src.connect(g).connect(a.destination);
  src.start();
}

const SOUNDS = {
  tap: () => tone(660, 0, 0.06, { type: 'triangle', gain: 0.08 }),
  right: () => { tone(660, 0, 0.12); tone(990, 0.08, 0.16); },
  wrongBalloons: () => pop(),
  wrongClassic: () => tone(220, 0, 0.25, { type: 'triangle', slideTo: 150 }),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.22)),
  lose: () => [392, 330, 262].forEach((f, i) => tone(f, i * 0.16, 0.3, { type: 'triangle' })),
};

export function createSound(isOn) {
  return {
    play(name) {
      if (!isOn()) return;
      try { SOUNDS[name]?.(); } catch { /* sound is a nice-to-have */ }
    },
    /** Call from a tap so browsers allow sound later. */
    unlock() { if (isOn()) audio(); },
  };
}
