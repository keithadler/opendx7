// OpenDX7 — FM Synthesizer (MIT License)
// Copyright (c) 2026 Keith Adler
// Everything after the FM engine: chorus, ping-pong delay, reverb, limiter,
// recorder. Messages sent before the engine has loaded are queued in order, so
// a quick tap during startup cannot leave a note hanging.

export const FX_DEFAULT = { chorus: 20, delayMix: 12, delayTime: 340, delayFeedback: 30, pingPong: 100, reverbMix: 22, reverbSize: 22, volume: 80 };

// reverbSize is decay in tenths of a second, delayTime is in milliseconds.
export const FX_PRESETS = {
  dry:       { name: 'Dry',          chorus: 0,  delayMix: 0,  delayTime: 200, delayFeedback: 0,  pingPong: 0,   reverbMix: 0,  reverbSize: 10 },
  studio:    { name: 'Studio',       chorus: 20, delayMix: 12, delayTime: 340, delayFeedback: 30, pingPong: 100, reverbMix: 22, reverbSize: 22 },
  ballad:    { name: '80s ballad',   chorus: 70, delayMix: 18, delayTime: 440, delayFeedback: 35, pingPong: 100, reverbMix: 40, reverbSize: 38 },
  chorus:    { name: 'Wide chorus',  chorus: 90, delayMix: 0,  delayTime: 200, delayFeedback: 0,  pingPong: 0,   reverbMix: 12, reverbSize: 14 },
  room:      { name: 'Small room',   chorus: 0,  delayMix: 0,  delayTime: 200, delayFeedback: 0,  pingPong: 0,   reverbMix: 25, reverbSize: 7 },
  hall:      { name: 'Concert hall', chorus: 0,  delayMix: 0,  delayTime: 500, delayFeedback: 0,  pingPong: 0,   reverbMix: 42, reverbSize: 40 },
  cathedral: { name: 'Cathedral',    chorus: 10, delayMix: 0,  delayTime: 600, delayFeedback: 0,  pingPong: 0,   reverbMix: 60, reverbSize: 75 },
  slapback:  { name: 'Slapback',     chorus: 0,  delayMix: 40, delayTime: 90,  delayFeedback: 8,  pingPong: 0,   reverbMix: 8,  reverbSize: 8 },
  tape:      { name: 'Tape echo',    chorus: 15, delayMix: 35, delayTime: 375, delayFeedback: 60, pingPong: 25,  reverbMix: 12, reverbSize: 15 },
  pingpong:  { name: 'Ping-pong',    chorus: 0,  delayMix: 38, delayTime: 250, delayFeedback: 65, pingPong: 100, reverbMix: 12, reverbSize: 14 },
  ambient:   { name: 'Ambient wash', chorus: 50, delayMix: 30, delayTime: 520, delayFeedback: 70, pingPong: 100, reverbMix: 60, reverbSize: 65 },
};

let ctx = null, synth = null, recorder = null, loading = null;
let nodes = null;
const queue = [];
const fx = { ...FX_DEFAULT };
let onMessage = () => {};
export let analyser = null;

export const setListener = (fn) => { onMessage = fn; };
export const isRunning = () => !!synth;

export function send(msg) {
  if (synth) synth.port.postMessage(msg);
  else queue.push(msg);
}

// Safe to call on every gesture. Browsers only allow audio to start inside one.
export function startAudio() {
  if (ctx) {
    if (ctx.state !== 'running') ctx.resume();
    return loading;
  }
  ctx = new AudioContext({ latencyHint: 'interactive' });
  ctx.resume();
  loading = build().catch((err) => { ctx.close(); ctx = null; loading = null; throw err; });
  return loading;
}

async function build() {
  await ctx.audioWorklet.addModule('js/dx7-processor.js');
  await ctx.audioWorklet.addModule('js/recorder-processor.js');
  const node = new AudioWorkletNode(ctx, 'dx7-processor', { numberOfInputs: 0, outputChannelCount: [2] });
  node.port.onmessage = (e) => onMessage(e.data);

  const gain = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const pan = (v = 0) => { const p = ctx.createStereoPanner(); p.pan.value = v; return p; };
  const delay = (max, t) => { const d = ctx.createDelay(max); d.delayTime.value = t; return d; };
  const chain = (...n) => { n.reduce((a, b) => (a.connect(b), b)); };

  // node → voice ─┬─ dry ──────────────┬→ master → limiter → analyser → out
  //               ├─ chorus L / R ─────┤
  //               ├─ delay A ⇄ B ──────┤
  //               └─ pre-delay → reverb┘
  const voice = gain(), master = gain();
  node.connect(voice);
  voice.connect(master);

  // Chorus: two short taps swept in opposite directions, one each side.
  const chorus = gain(0), lfo = ctx.createOscillator();
  lfo.frequency.value = 0.55;
  lfo.start();
  for (const [side, base] of [[-1, 0.011], [1, 0.016]]) {
    const tap = delay(0.05, base), depth = gain(side * 0.0028);
    chain(lfo, depth); depth.connect(tap.delayTime);
    chain(voice, tap, pan(side), chorus);
  }
  chorus.connect(master);
  const body = gain(); // what the delay and reverb hear
  voice.connect(body); chorus.connect(body);

  // Delay: A feeds B feeds A, so successive echoes alternate sides.
  const dA = delay(2, 0.3), dB = delay(2, 0.3), ab = gain(0), ba = gain(0);
  const pA = pan(), pB = pan(), delayOut = gain(0), tone = ctx.createBiquadFilter();
  tone.type = 'lowpass'; tone.frequency.value = 4200;
  chain(body, dA, tone, ab, dB, ba, dA);
  chain(tone, pA, delayOut); chain(dB, pB, delayOut);
  delayOut.connect(master);

  const pre = delay(0.1, 0.018), conv = ctx.createConvolver(), reverbOut = gain(0);
  chain(body, pre, conv, reverbOut, master);

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1; limiter.knee.value = 0; limiter.ratio.value = 20;
  limiter.attack.value = 0.001; limiter.release.value = 0.05;
  analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  recorder = new AudioWorkletNode(ctx, 'recorder-processor', { numberOfOutputs: 0 });
  chain(master, limiter, analyser, ctx.destination);
  limiter.connect(recorder);

  nodes = { master, chorus, dA, dB, ab, ba, pA, pB, delayOut, conv, reverbOut };
  setFx(fx, true);

  synth = node;
  synth.port.postMessage({ type: 'telemetry', value: true });
  for (const m of queue.splice(0)) synth.port.postMessage(m);
}

// Noise under an exponential decay, losing its highs first the way a room does.
function impulse(seconds) {
  const sr = ctx.sampleRate, len = Math.ceil(sr * seconds);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let y = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      y += (0.75 - 0.62 * t) * (Math.random() * 2 - 1 - y);
      d[i] = y * Math.exp(-6.9 * t) * Math.min(1, i / (sr * 0.004));
    }
  }
  return buf;
}

let reverbTimer = 0, builtSize = null;
export function setFx(values, now = false) {
  Object.assign(fx, values);
  if (!nodes) return;
  const to = (param, v) => (now ? (param.value = v) : param.setTargetAtTime(v, ctx.currentTime, 0.03));
  to(nodes.master.gain, (fx.volume / 80) ** 2);
  to(nodes.chorus.gain, fx.chorus / 125);
  to(nodes.delayOut.gain, fx.delayMix / 100);
  to(nodes.dA.delayTime, fx.delayTime / 1000);
  to(nodes.dB.delayTime, fx.delayTime / 1000);
  const fb = Math.min(0.85, fx.delayFeedback / 100);
  to(nodes.ab.gain, fb); to(nodes.ba.gain, fb);
  to(nodes.pA.pan, -fx.pingPong / 100); to(nodes.pB.pan, fx.pingPong / 100);
  to(nodes.reverbOut.gain, fx.reverbMix / 60);
  if (builtSize !== fx.reverbSize) {
    clearTimeout(reverbTimer);
    const rebuild = () => { builtSize = fx.reverbSize; nodes.conv.buffer = impulse(fx.reverbSize / 10); };
    if (now) rebuild(); else reverbTimer = setTimeout(rebuild, 120);
  }
}

// Panic also has to silence what is already echoing around the effects.
export function flushFx() {
  if (!nodes) return;
  const t = ctx.currentTime;
  for (const g of [nodes.delayOut, nodes.reverbOut, nodes.ab, nodes.ba]) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0, t);
  }
  nodes.conv.buffer = impulse(fx.reverbSize / 10);
  // Hold the loop open for as long as the delay lines take to drain.
  setTimeout(() => setFx({}), fx.delayTime + 60);
}

// ── Recording ──
let chunks = [], finish = null;
export async function startRecording() {
  await startAudio();
  chunks = [];
  recorder.port.onmessage = (e) => {
    chunks.push(e.data.chunk);
    if (e.data.done && finish) finish();
  };
  recorder.port.postMessage(true);
}

export async function stopRecording() {
  await new Promise((resolve) => { finish = resolve; recorder.port.postMessage(false); });
  const wav = encodeWav(chunks, ctx.sampleRate);
  chunks = [];
  return wav;
}

// 16-bit stereo WAV from interleaved float chunks.
export function encodeWav(parts, sampleRate) {
  const n = parts.reduce((a, c) => a + c.length, 0);
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 4, true);
  v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  let o = 44;
  for (const c of parts) for (const x of c) {
    v.setInt16(o, Math.round(Math.max(-1, Math.min(1, x)) * 32767), true);
    o += 2;
  }
  return new Blob([v.buffer], { type: 'audio/wav' });
}
