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

function noise({ start = 0, dur = 0.12, gain = 0.5, fade = 3, low = 0 } = {}) {
  const a = audio();
  if (!a) return;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** fade;
  const src = a.createBufferSource();
  const g = a.createGain();
  g.gain.value = gain;
  src.buffer = buf;
  let out = src;
  if (low) {
    const f = a.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = low;
    out = src.connect(f);
  }
  out.connect(g).connect(a.destination);
  src.start(a.currentTime + start);
}

const SOUNDS = {
  tap: () => tone(660, 0, 0.06, { type: 'triangle', gain: 0.08 }),
  right: () => { tone(660, 0, 0.12); tone(990, 0.08, 0.16); },
  super: () => [660, 880, 1100, 1320].forEach((f, i) => tone(f, i * 0.07, 0.16)),
  heave: () => { tone(150, 0, 0.2, { type: 'triangle', gain: 0.2, slideTo: 95 }); noise({ dur: 0.16, gain: 0.12, fade: 1, low: 700 }); },
  wrong: () => tone(300, 0, 0.18, { type: 'triangle', slideTo: 220 }),
  slip: () => tone(420, 0, 0.35, { type: 'triangle', slideTo: 180 }),
  win: () => { noise({ dur: 0.5, gain: 0.3, fade: 2, low: 1400 }); [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25 + i * 0.11, 0.22)); },
  lose: () => { noise({ dur: 0.5, gain: 0.3, fade: 2, low: 1400 }); [392, 494, 587].forEach((f, i) => tone(f, 0.25 + i * 0.13, 0.22)); },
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
