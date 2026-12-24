// Optional WebAudio soundscape for the immersive Christmas world.
// Audio never starts without a user gesture. A single muted state persists
// across the session. All tones are synthesised — no external assets.

const Ctx = (typeof window !== 'undefined' && window.AudioContext)
  ? window.AudioContext
  : (typeof window !== 'undefined' && (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);

let audioCtx: AudioContext | null = null;
let started = false;

function ensureStarted(): boolean {
  if (!Ctx) return false;
  if (started && audioCtx) return true;
  try {
    audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    started = true;
    return true;
  } catch {
    audioCtx = null;
    return false;
  }
}

export function soundEnabled(): boolean {
  try {
    return localStorage.getItem('wanguu-sound') !== '0';
  } catch {
    return true;
  }
}

export function setSoundEnabled(on: boolean): void {
  try {
    localStorage.setItem('wanguu-sound', on ? '1' : '0');
  } catch {
    /* ignore */
  }
  if (!on && audioCtx) {
    try { audioCtx.close(); } catch { /* ignore */ }
    audioCtx = null;
    started = false;
  }
}

const gainNode = () => {
  if (!audioCtx) return null;
  const g = audioCtx.createGain();
  g.connect(audioCtx.destination);
  g.gain.value = 0.35;
  return g;
};

const master = gainNode();

const osc = (type: OscillatorType, freq: number, when: number, dur: number, g: GainNode): void => {
  if (!audioCtx) return;
  const o = audioCtx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, when);
  const env = audioCtx.createGain();
  env.gain.setValueAtTime(0.5, when);
  env.gain.exponentialRampToValueAtTime(0.001, when + dur);
  o.connect(env);
  env.connect(g);
  o.start(when);
  o.stop(when + dur);
};

const noiseBurst = (when: number, dur: number, g: GainNode, type: 'white' | 'pink' = 'white'): void => {
  if (!audioCtx) return;
  const bufferSize = audioCtx.sampleRate * dur;
  const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / bufferSize * 6);
  }
  const n = audioCtx.createBufferSource();
  n.buffer = buffer;
  const env = audioCtx.createGain();
  env.gain.setValueAtTime(0.6, when);
  env.gain.exponentialRampToValueAtTime(0.001, when + dur);
  n.connect(env);
  env.connect(g);
  n.start(when);
  n.stop(when + dur);
};

/** Play once if audio is enabled and started. Returns whether it played. */
function play(fn: (g: GainNode) => void): boolean {
  if (!soundEnabled() || !started || !audioCtx || !master) return false;
  fn(master);
  return true;
}

/** Gentle winter wind ambience (looped noise). Starts on first interaction. */
let windNode: AudioBufferSourceNode | null = null;
let windGain: GainNode | null = null;

export function startWind(): void {
  if (!soundEnabled() || !started || !audioCtx || windNode) return;
  try {
    const bufferSize = audioCtx.sampleRate * 8;
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
    windNode = audioCtx.createBufferSource();
    windNode.buffer = buffer;
    windNode.loop = true;
    windGain = audioCtx.createGain();
    windGain.gain.setValueAtTime(0.06, audioCtx.currentTime);
    windNode.connect(windGain);
    if (master) windGain.connect(master);
    windNode.start();
  } catch {
    /* ignore */
  }
}

export function stopWind(): void {
  if (windNode) {
    try { windNode.stop(); } catch { /* ignore */ }
    windNode = null;
  }
  if (windGain) {
    try { windGain.disconnect(); } catch { /* ignore */ }
    windGain = null;
  }
}

/** Snow collection chime: a bright soft pluck. */
export function playCollect(rarity: 'common' | 'uncommon' | 'rare' | 'legendary' = 'common'): void {
  const freqs = { common: 880, uncommon: 1175, rare: 1580, legendary: 2093 };
  play((g) => {
    osc('sine', freqs[rarity], audioCtx!.currentTime, 0.18, g);
    osc('sine', freqs[rarity] * 1.5, audioCtx!.currentTime + 0.06, 0.22, g);
  });
}

/** Rare collectible discovery: a rising arpeggio + shimmer. */
export function playRareDiscovery(): void {
  play((g) => {
    const t0 = audioCtx!.currentTime;
    osc('sine', 784, t0, 0.18, g);
    osc('sine', 1047, t0 + 0.12, 0.2, g);
    osc('sine', 1319, t0 + 0.24, 0.28, g);
    osc('sine', 1568, t0 + 0.36, 0.4, g);
    noiseBurst(t0 + 0.3, 0.5, g);
  });
}

/** Soft magical transformation (tree ↔ sphere). */
export function playTransform(): void {
  play((g) => {
    const t0 = audioCtx!.currentTime;
    osc('sine', 659, t0, 0.25, g);
    osc('sine', 880, t0 + 0.12, 0.3, g);
    osc('sine', 1047, t0 + 0.24, 0.4, g);
  });
}

/** Pause/resume click. */
export function playClick(): void {
  play((g) => osc('sine', 700, audioCtx!.currentTime, 0.06, g));
}

/** Call once after the first user gesture to begin audio. */
export function initAudio(): void {
  ensureStarted();
  if (soundEnabled()) startWind();
}
