// OpenDX7 — FM Synthesizer (MIT License)
// Copyright (c) 2026 Keith Adler
// The panel: state, controls, and what is wired to what.
import { generateFactoryPatches, parseSyxBank, packBank, packVoice, unpackVoice } from './dx7-patch.js';
import * as audio from './audio.js';
import { drawStage, drawThumb, topology, pitchText } from './algo-display.js';
import { createEnvelope } from './env-display.js';
import { createParam } from './param.js';
import { createKeyboard } from './keyboard.js';
import { createLcd } from './lcd.js';
import { MidiPlayer } from './midi-player.js';
import { randomPatch, mutatePatch } from './generate.js';
import { patchToHash, hashToPatch } from './share.js';
import { activeNotes, recordNoteOn, updateChordDisplay } from './chord-detect.js';

const $ = (id) => document.getElementById(id);
const on = (id, type, fn) => $(id).addEventListener(type, fn);
const press = (el, state) => el.setAttribute('aria-pressed', !!state);

const DEMOS = [
  ['gymnopedie1', 'Gymnopédie No. 1 · Crystal Keys', 'Crystal Keys'],
  ['solace', 'Solace · Elec Piano 1', 'Elec Piano 1'],
  ['raindrop-prelude', 'Raindrop Prelude · Elec Piano 2', 'Elec Piano 2'],
  ['prelude-e-minor', 'Prelude in E minor · String Pad', 'String Pad'],
  ['bach-prelude-c', 'Bach Prelude in C · Harpsichord', 'Harpsichord'],
  ['maple-leaf-rag', 'Maple Leaf Rag · Clavinet', 'Clavinet'],
  ['entertainer', 'The Entertainer · Mallet Hit', 'Mallet Hit'],
  ['prelude-a-major', 'Prelude in A · Soft Mallet', 'Soft Mallet'],
];

// ============================================================
// State. ops[] is in msfa/Dexed order: ops[5] is OP1, ops[0] is OP6.
// ============================================================
const PLAY_DEFAULT = {
  mono: false, portamentoTime: 0, pitchBendRange: 2,
  arp: false, latch: false, mode: 0, division: 3, tempo: 112, octaves: 1, gate: 60,
};
const saved = (() => {
  try { return JSON.parse(localStorage.getItem('opendx7')) || {}; } catch { return {}; }
})();

let bank = generateFactoryPatches();
let slot = 0;
let patch = null;
let currentOp = 5;
let muted = 0; // bitmask of ops[] indices; the patch itself is never touched
const play = { ...PLAY_DEFAULT, ...saved.play, arp: false, latch: false };
const fx = { ...audio.FX_DEFAULT, ...saved.fx };
let fxPreset = saved.fxPreset ?? 'studio';

const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
if (Array.isArray(saved.bank)) {
  for (const [i, v] of saved.bank.entries()) {
    if (typeof v !== 'string' || !/^[0-9a-f]{256}$/.test(v) || i > 31) continue;
    bank[i] = unpackVoice(Uint8Array.from(v.match(/../g), (h) => parseInt(h, 16)));
    // Names can run past the ten characters the packed format holds.
    if (typeof saved.names?.[i] === 'string') bank[i].name = saved.names[i];
  }
}

let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem('opendx7', JSON.stringify({
        bank: bank.map((p) => toHex(packVoice(p))), names: bank.map((p) => p.name), slot, play, fx, fxPreset,
      }));
    } catch { /* private window or storage full: the synth still works */ }
  }, 300);
}

const isEdited = () => !bank[slot] || toHex(packVoice(patch)) !== toHex(packVoice(bank[slot]));

// ── Undo ──
const history = [];
let lastBegin = { tag: null, time: 0 };
// Call before changing the patch. Repeats with the same tag in quick
// succession (a held arrow key, a spun wheel) count as one step.
function begin(tag = null) {
  const now = performance.now();
  const same = tag !== null && tag === lastBegin.tag && now - lastBegin.time < 700;
  lastBegin = { tag, time: now };
  if (same) return;
  const state = JSON.stringify(patch);
  if (history[history.length - 1]?.state === state) return;
  history.push({ state, slot });
  if (history.length > 200) history.shift();
  $('undo-btn').disabled = false;
}
function undo() {
  const now = JSON.stringify(patch);
  let step = history.pop();
  while (step && step.state === now && step.slot === slot) step = history.pop();
  $('undo-btn').disabled = !history.length;
  if (!step) return;
  slot = step.slot;
  patch = JSON.parse(step.state);
  lastBegin.tag = null;
  sendPatch(true);
  syncAll();
  flash('Undo', patch.name);
}

// ============================================================
// Display
// ============================================================
const lcd = createLcd($('lcd'));
let flashTimer = 0;
function idleDisplay() {
  const mark = isEdited() ? '*' : ' ';
  lcd.show(`INT${String(slot + 1).padStart(2, '0')}${mark}${patch.name}`,
    `ALG ${String(patch.algorithm + 1).padStart(2, '0')}  ${player.playing ? 'PLAYING' : play.arp ? 'ARPEGGIO' : play.mono ? 'MONO' : 'POLY'}`);
}
function flash(a, b = '', ms = 1700, bar = null) {
  lcd.show(a, b, bar);
  clearTimeout(flashTimer);
  flashTimer = setTimeout(idleDisplay, ms);
}
const showParam = (name, value, amount) =>
  flash(name.slice(0, 19 - value.length).padEnd(20 - value.length) + value, '', 1400, amount);

// ============================================================
// Notes
// ============================================================
const arpNotes = new Set();
const demoNotes = new Set();
let kbd;
const light = (n) => kbd.setNote(activeNotes.has(n) || arpNotes.has(n) || demoNotes.has(n), n);

function noteOn(note, velocity = 100) {
  if (note < 0 || note > 127) return;
  start();
  audio.send({ type: 'noteOn', note, velocity });
  activeNotes.add(note);
  recordNoteOn(note);
  updateChordDisplay();
  light(note);
}
function noteOff(note) {
  if (!activeNotes.delete(note)) return;
  audio.send({ type: 'noteOff', note });
  updateChordDisplay();
  light(note);
}
function start() {
  audio.startAudio().catch((err) => {
    console.error(err);
    flash('AUDIO FAILED TO START', 'Reload to try again', 8000);
  });
}
function releaseAll() {
  for (const n of [...activeNotes]) noteOff(n);
  heldKeys.clear();
}

function sendPatch(live = false) {
  audio.send({
    type: 'patch', live,
    patch: { ...patch, mono: play.mono, portamentoTime: play.portamentoTime, pitchBendRange: play.pitchBendRange },
  });
}
const ARP_MODES = ['up', 'down', 'updown', 'random', 'played'];
const DIVISIONS = [['1/4', 1], ['1/8', 2], ['1/8T', 3], ['1/16', 4], ['1/16T', 6], ['1/32', 8]];
function sendArp() {
  audio.send({ type: 'arp', value: {
    on: play.arp, latch: play.latch, mode: ARP_MODES[play.mode], octaves: play.octaves,
    gate: play.gate / 100, rate: (play.tempo / 60) * DIVISIONS[play.division][1],
  } });
}

// ============================================================
// Loading and storing
// ============================================================
function usePatch(next, index = slot) {
  if (patch) begin();
  slot = index;
  patch = structuredClone(next);
  setMuted(0);
  // Let go of everything the old sound was doing; its echoes ring out.
  audio.send({ type: 'fadeAll' });
  sendPatch();
  if (location.hash) setHash('');
  save();
  syncAll();
  clearTimeout(flashTimer);
  idleDisplay();
}
const setHash = (hash) => window.history.replaceState(null, '', location.pathname + location.search + hash);
const loadSlot = (i) => { const n = bank.length; usePatch(bank[(i + n) % n], (i + n) % n); };

function edit(fn, tag) {
  begin(tag);
  fn(patch);
  sendPatch(true);
  syncAll();
  clearTimeout(flashTimer);
  idleDisplay();
}

function setMuted(mask) {
  muted = mask;
  audio.send({ type: 'opMask', value: 63 & ~mask });
  syncOp();
}

function download(data, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: 'application/octet-stream' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function openFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isMidi = String.fromCharCode(...bytes.slice(0, 4)) === 'MThd';
  if (isMidi) {
    try {
      player.stop();
      player.load(bytes);
      startPlayer();
      flash('PLAYING FILE', file.name);
    } catch (err) { console.error(err); flash('CANNOT READ', file.name, 3000); }
    return;
  }
  const loaded = parseSyxBank(bytes);
  if (loaded.length === 32) {
    bank = loaded;
    loadSlot(0);
    flash('BANK LOADED', file.name, 2500);
  } else if (loaded.length === 1) {
    usePatch(loaded[0]);
    flash('VOICE LOADED', loaded[0].name + ' (not stored)', 2500);
  } else {
    flash('NOT A DX7 FILE', file.name, 3000);
  }
}

// ============================================================
// Parameters
// ============================================================
const syncs = { op: [], patch: [], play: [], fx: [] };
const CURVES = ['-Lin', '-Exp', '+Exp', '+Lin'];
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const signed = (z) => (v) => (v > z ? '+' : '') + (v - z);

function params(host, scope, list) {
  for (const [key, label, extra = {}] of list) {
    const target = { op: () => patch.ops[currentOp], patch: () => patch, play: () => play, fx: () => fx }[scope];
    const isPatch = scope === 'op' || scope === 'patch';
    syncs[scope].push(createParam($(host), {
      label, ...extra,
      get: () => Number(target()[key]),
      set: (v) => {
        target()[key] = v;
        if (isPatch) { sendPatch(true); syncEdited(); }
        else if (scope === 'fx') { audio.setFx({ [key]: v }); if (key !== 'volume') { fxPreset = 'custom'; $('fx-preset').value = 'custom'; } save(); }
        else { if (['mode', 'division', 'tempo', 'octaves', 'gate'].includes(key)) sendArp(); else sendPatch(true); save(); }
        extra.after?.();
      },
      begin: isPatch ? (tag) => begin(tag === undefined ? null : `${scope}${currentOp}${tag}`) : undefined,
      show: (name, ...rest) => showParam(scope === 'op' ? `OP${6 - currentOp} ${name}` : name, ...rest),
    }));
  }
}

function buildParams() {
  const env = { after: () => drawEnv() }, penv = { after: () => drawPitchEnv() };
  const rate = (i, aria, o = {}) => ({ aria, def: 99, tone: 'mod', ...env, ...o });
  const level = (i, aria, o = {}) => ({ aria, def: i < 4 ? 99 : 0, ...env, ...o });
  params('p-voice', 'patch', [
    ['feedback', 'Feedback', { max: 7, tone: 'mod' }],
    ['transpose', 'Transpose', { max: 48, def: 24, center: 24, tone: 'plain', format: signed(24) }],
  ]);
  params('p-voice', 'fx', [['volume', 'Volume', { max: 100, def: 80 }]]);
  params('p-env', 'op', [
    ['egRate1', 'Rate 1', rate(1, 'Rate 1')], ['egRate2', 'Rate 2', rate(2, 'Rate 2')],
    ['egRate3', 'Rate 3', rate(3, 'Rate 3')], ['egRate4', 'Rate 4', rate(4, 'Rate 4')],
    ['egLevel1', 'Level 1', level(1, 'Level 1')], ['egLevel2', 'Level 2', level(2, 'Level 2')],
    ['egLevel3', 'Level 3', level(3, 'Level 3')], ['egLevel4', 'Level 4', level(4, 'Level 4')],
  ]);
  const tuned = { after: () => syncOp() };
  params('p-op', 'op', [
    ['outputLevel', 'Output', { aria: 'Output level' }],
    ['freqCoarse', 'Coarse', { max: 31, def: 1, tone: 'plain', ...tuned }],
    ['freqFine', 'Fine', { tone: 'plain', ...tuned }],
    ['detune', 'Detune', { max: 14, def: 7, center: 7, tone: 'plain', format: signed(7) }],
    ['velSensitivity', 'Velocity', { max: 7, aria: 'Velocity sens' }],
    ['ampModSens', 'Tremolo', { max: 3, tone: 'mod', aria: 'Amp mod sens', title: 'How far the LFO and its amp depth move this operator' }],
    ['kbdRateScaling', 'Key rate', { max: 7, tone: 'plain', title: 'Shorter envelopes higher up the keyboard' }],
  ]);
  const curve = { max: 3, tone: 'plain', format: (v) => CURVES[v] };
  params('p-op', 'op', [
    ['kbdLevelScaleBP', 'Break', { def: 39, tone: 'plain', aria: 'Break point', title: 'Level scaling changes either side of this key', format: (v) => NOTE[(v + 21) % 12] + Math.floor((v + 21) / 12 - 1) }],
    ['kbdLevelScaleLD', 'L depth', { tone: 'plain', aria: 'Left depth' }],
    ['kbdLevelScaleRD', 'R depth', { tone: 'plain', aria: 'Right depth' }],
  ]);
  params('p-op', 'op', [
    ['kbdLevelScaleLC', 'L curve', { ...curve, aria: 'Left curve' }],
    ['kbdLevelScaleRC', 'R curve', { ...curve, aria: 'Right curve' }],
  ]);
  params('p-lfo', 'patch', [
    ['lfoWave', 'Wave', { max: 5, tone: 'mod', format: (v) => ['Triangle', 'Saw down', 'Saw up', 'Square', 'Sine', 'S&H'][v] }],
    ['lfoSpeed', 'Speed', { def: 35, tone: 'mod', aria: 'LFO speed' }],
    ['lfoDelay', 'Delay', { tone: 'mod', aria: 'LFO delay' }],
    ['lfoPitchModDepth', 'Pitch depth', { tone: 'mod' }],
    ['lfoAmpModDepth', 'Amp depth', { tone: 'mod' }],
    ['pitchModSens', 'Pitch sens', { max: 7, tone: 'mod', title: 'Also sets how much vibrato the mod wheel brings in' }],
  ]);
  const pr = { def: 99, tone: 'mod', ...penv };
  const pl = { def: 50, center: 50, tone: 'plain', ...penv, format: signed(50) };
  params('p-pitch', 'patch', [
    ...[1, 2, 3, 4].map((i) => [`pitchEgR${i}`, `R${i}`, { ...pr, aria: `Pitch rate ${i}` }]),
    ...[1, 2, 3, 4].map((i) => [`pitchEgL${i}`, `L${i}`, { ...pl, aria: `Pitch level ${i}` }]),
  ]);
  params('p-play', 'play', [
    ['portamentoTime', 'Glide', { tone: 'plain' }],
    ['pitchBendRange', 'Bend range', { max: 12, def: 2, tone: 'plain' }],
    ['mode', 'Pattern', { max: 4, format: (v) => ['Up', 'Down', 'Up-down', 'Random', 'As played'][v], aria: 'Arp pattern' }],
    ['division', 'Step', { max: 5, def: 3, format: (v) => DIVISIONS[v][0], aria: 'Arp step' }],
    ['tempo', 'Tempo', { min: 40, max: 240, def: 112 }],
    ['octaves', 'Octaves', { min: 1, max: 4, def: 1, aria: 'Arp octaves' }],
  ]);
  const ms = (v) => v + ' ms';
  params('p-fx', 'fx', [
    ['chorus', 'Chorus', { max: 100, def: 0 }],
    ['delayMix', 'Echo', { max: 100, def: 0 }],
    ['delayTime', 'Time', { min: 20, max: 1000, def: 340, format: ms, aria: 'Echo time' }],
    ['delayFeedback', 'Repeats', { max: 85, def: 30, aria: 'Echo repeats' }],
    ['reverbMix', 'Reverb', { max: 100, def: 0 }],
    ['reverbSize', 'Size', { min: 3, max: 90, def: 22, aria: 'Reverb size', format: (v) => (v / 10).toFixed(1) + ' s' }],
  ]);
}

let drawEnv = () => {}, drawPitchEnv = () => {};
function buildEnvelopes() {
  const make = (canvas, target, rate, level, color, bipolar) => createEnvelope($(canvas), {
    color, bipolar, begin,
    read: () => ({
      rates: [1, 2, 3, 4].map((i) => target()[rate + i]),
      levels: [1, 2, 3, 4].map((i) => target()[level + i]),
    }),
    write: (i, r, l) => {
      target()[rate + i] = r; target()[level + i] = l;
      sendPatch(true);
      syncEdited();
      (bipolar ? syncs.patch : syncs.op).forEach((s) => s());
      flash(`${bipolar ? 'PITCH' : 'OP' + (6 - currentOp)} POINT ${i}`, `RATE ${r}  LEVEL ${l}`);
    },
  });
  drawEnv = make('env', () => patch.ops[currentOp], 'egRate', 'egLevel', '#35c9b5', false);
  drawPitchEnv = make('pitch-env', () => patch, 'pitchEgR', 'pitchEgL', '#ec7f98', true);
}

// ============================================================
// Keeping the panel in step with the state
// ============================================================
function syncEdited() { $('store-btn').disabled = !isEdited(); }
function syncOp() {
  const { carriers, edges } = topology(patch.algorithm);
  const n = 6 - currentOp, op = patch.ops[currentOp];
  for (const b of $('op-tabs').children) {
    const k = +b.textContent;
    press(b, k === n);
    b.classList.toggle('carrier', carriers.includes(k));
    b.classList.toggle('muted', !!((muted >> (6 - k)) & 1));
  }
  const drives = edges.filter((e) => e[0] === n).map((e) => e[1]);
  $('op-role').textContent = `${carriers.includes(n) ? 'Carrier' : 'Modulates ' + drives.join(', ')}, ${pitchText(op)}`;
  $('osc-mode-btn').textContent = op.oscMode ? 'Fixed' : 'Ratio';
  press($('osc-mode-btn'), op.oscMode);
  press($('mute-btn'), (muted >> currentOp) & 1);
  syncs.op.forEach((s) => s());
  drawEnv();
}
function syncAll() {
  $('algo-num').textContent = patch.algorithm + 1;
  if (document.activeElement !== $('voice-name')) $('voice-name').value = patch.name;
  press($('lfo-sync-btn'), patch.lfoSync);
  syncVoices();
  syncOp();
  syncs.patch.forEach((s) => s());
  drawPitchEnv();
  syncEdited();
}
function syncVoices() {
  const host = $('voices');
  if (host.children.length !== bank.length) {
    host.replaceChildren(...bank.map((_, i) => {
      const b = document.createElement('button');
      b.append(document.createElement('small'), document.createElement('span'));
      b.addEventListener('click', () => { start(); loadSlot(i); });
      return b;
    }));
  }
  [...host.children].forEach((b, i) => {
    b.firstChild.textContent = i + 1;
    b.lastChild.textContent = bank[i].name || '(no name)';
    b.title = bank[i].name;
    if (i === slot && b.getAttribute('aria-pressed') !== 'true' && host.scrollWidth > host.clientWidth) {
      host.scrollTo({ left: b.offsetLeft - host.offsetLeft - host.clientWidth / 2 + 48, behavior: 'smooth' });
    }
    press(b, i === slot);
  });
}
function syncPlay() {
  press($('mono-btn'), play.mono);
  press($('arp-btn'), play.arp);
  press($('latch-btn'), play.latch);
  syncs.play.forEach((s) => s());
}

// ============================================================
// Stage: the live diagram
// ============================================================
let levels = [0, 0, 0, 0, 0, 0];
function runStage() {
  const canvas = $('stage'), still = matchMedia('(prefers-reduced-motion: reduce)');
  const scope = new Float32Array(2048);
  let boxes = [], idleFrames = 0, lastKey = '';

  const frame = (time) => {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    let live = false;
    if (audio.analyser) {
      audio.analyser.getFloatTimeDomainData(scope);
      live = scope.some((v) => Math.abs(v) > 0.0004);
    }
    // Once the sound and the glow have died away, draw only when something changes.
    const o = patch.ops.map((q) => [q.outputLevel, q.freqCoarse, q.freqFine, q.oscMode]).join();
    const key = [o, patch.algorithm, patch.feedback, currentOp, muted, canvas.clientWidth, canvas.clientHeight].join('|');
    idleFrames = live || levels.some((l) => l > 0.001) || key !== lastKey ? 0 : idleFrames + 1;
    lastKey = key;
    if (idleFrames > 40) return;
    boxes = drawStage(canvas, { patch, op: currentOp, muted, levels, scope: live ? scope : null, time, still: still.matches });
  };
  requestAnimationFrame(frame);

  let drag = null;
  const find = (e) => {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    return boxes.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
  };
  canvas.addEventListener('pointerdown', (e) => {
    const b = find(e);
    if (!b) return;
    currentOp = b.index;
    syncOp();
    drag = { x: e.clientX, w: b.w, from: patch.ops[b.index].outputLevel, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 4) return;
    if (!drag.moved) { drag.moved = true; begin(); }
    const v = Math.max(0, Math.min(99, Math.round(drag.from + (dx / drag.w) * 99)));
    if (v === patch.ops[currentOp].outputLevel) return;
    patch.ops[currentOp].outputLevel = v;
    sendPatch(true);
    syncs.op.forEach((s) => s());
    syncEdited();
    showParam(`OP${6 - currentOp} Output level`, String(v), v / 99);
  });
  const end = () => { drag = null; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('dblclick', (e) => { const b = find(e); if (b) setMuted(muted ^ (1 << b.index)); });
}

function buildChart() {
  const dlg = $('algo-chart');
  $('chart').append(...Array.from({ length: 32 }, (_, i) => {
    const b = document.createElement('button');
    b.append(String(i + 1), document.createElement('canvas'));
    b.addEventListener('click', () => { edit((p) => { p.algorithm = i; }); dlg.close(); });
    return b;
  }));
  on('algo-chart-btn', 'click', () => {
    dlg.showModal();
    [...$('chart').children].forEach((b, i) => { drawThumb(b.lastChild, i); press(b, i === patch.algorithm); });
  });
  on('chart-close', 'click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
}

// ============================================================
// Demo and file playback
// ============================================================
const player = new MidiPlayer(
  (note, velocity) => {
    audio.send({ type: 'noteOn', note, velocity, direct: true });
    demoNotes.add(note); activeNotes.add(note);
    recordNoteOn(note); updateChordDisplay(); light(note);
  },
  (note) => {
    audio.send({ type: 'noteOff', note, direct: true });
    demoNotes.delete(note); activeNotes.delete(note);
    updateChordDisplay(); light(note);
  },
  (cc, value) => audio.send({ type: 'sustain', value: value >= 64 }),
  () => { $('demo-select').value = ''; $('demo-select').options[0].textContent = 'Play a demo…'; idleDisplay(); },
);
function startPlayer() {
  start();
  $('demo-select').options[0].textContent = 'Stop playing';
  // Mono would collapse the piece to a single line.
  if (play.mono) { play.mono = false; sendPatch(); syncPlay(); }
  player.play();
}
let demoRequest = 0;
async function playDemo(name) {
  const request = ++demoRequest;
  player.stop();
  if (!name) return;
  start();
  const [file, title, voice] = DEMOS.find((d) => d[0] === name);
  const i = bank.findIndex((p) => p.name === voice);
  if (i >= 0) loadSlot(i);
  try {
    await player.loadUrl(`midi/${file}.mid`);
  } catch (err) { console.error(err); flash('CANNOT LOAD DEMO', '', 3000); $('demo-select').value = ''; return; }
  if (request !== demoRequest) return; // another one was picked meanwhile
  startPlayer();
  $('demo-select').value = name;
  flash('PLAYING', title.split(' · ')[0], 3000);
}

// ============================================================
// Computer keyboard. Physical positions, so it works on any layout.
// ============================================================
const KEYS = {
  KeyA: 60, KeyW: 61, KeyS: 62, KeyE: 63, KeyD: 64, KeyF: 65, KeyT: 66, KeyG: 67, KeyY: 68, KeyH: 69, KeyU: 70, KeyJ: 71,
  KeyK: 72, KeyO: 73, KeyL: 74, KeyP: 75, Semicolon: 76, Quote: 77,
  KeyZ: 48, KeyX: 50, KeyC: 52, KeyV: 53, KeyB: 55, KeyN: 57, KeyM: 59,
};
const heldKeys = new Map(); // code → note, so an octave change cannot strand a note
let octave = 0;
function setOctave(by) {
  octave = Math.max(-2, Math.min(2, octave + by));
  kbd.shift(by);
  labelKeys();
  flash('OCTAVE', signed(0)(octave));
}
function labelKeys() {
  if (!matchMedia('(hover: hover)').matches) return;
  const labels = {};
  for (const [code, n] of Object.entries(KEYS)) labels[n + octave * 12] = { Semicolon: ';', Quote: "'" }[code] || code[3];
  kbd.setLabels(labels);
}

function bindKeyboard() {
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ' && e.target.tagName !== 'INPUT') { e.preventDefault(); undo(); return; }
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || ['SELECT', 'INPUT'].includes(e.target.tagName) || $('algo-chart').open) return;
    if (e.code === 'Minus' || e.code === 'Equal') { setOctave(e.code === 'Equal' ? 1 : -1); return; }
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { loadSlot(slot + (e.code === 'ArrowRight' ? 1 : -1)); return; }
    const base = KEYS[e.code];
    if (base === undefined || heldKeys.has(e.code)) return;
    heldKeys.set(e.code, base + octave * 12);
    noteOn(base + octave * 12);
  });
  document.addEventListener('keyup', (e) => {
    const n = heldKeys.get(e.code);
    heldKeys.delete(e.code);
    if (n !== undefined && ![...heldKeys.values()].includes(n)) noteOff(n);
  });
  // The key-up goes to whichever window has focus, so let go when we lose it.
  window.addEventListener('blur', () => {
    for (const n of heldKeys.values()) noteOff(n);
    heldKeys.clear();
  });
}

// ============================================================
// Wheels
// ============================================================
function setBend(v, tell = true) { // -1..1
  $('bend').style.setProperty('--v', (v + 1) / 2);
  $('bend').setAttribute('aria-valuenow', Math.round(v * 100));
  if (tell) audio.send({ type: 'pitchBend', value: Math.round(8192 + v * (v > 0 ? 8191 : 8192)) });
}
function setMod(v, tell = true) { // 0..127
  $('mod').style.setProperty('--v', v / 127);
  $('mod').setAttribute('aria-valuenow', v);
  if (tell) audio.send({ type: 'modWheel', value: v });
}
function bindWheel(id, move, release) {
  const el = $(id);
  let down = false;
  const at = (e) => {
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(1, 1 - (e.clientY - r.top - 11) / (r.height - 38)));
  };
  el.addEventListener('pointerdown', (e) => { down = true; el.setPointerCapture(e.pointerId); move(at(e)); });
  el.addEventListener('pointermove', (e) => { if (down) move(at(e)); });
  for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => { down = false; release?.(); });
}

// ============================================================
// MIDI in
// ============================================================
// quiet: the automatic reconnect at startup. It speaks up only if it finds something.
async function connectMidi(quiet = false) {
  if (!navigator.requestMIDIAccess) { flash('NO MIDI SUPPORT', 'Try Chrome or Firefox', 4000); return; }
  try {
    const access = await navigator.requestMIDIAccess();
    const bind = () => {
      const inputs = [...access.inputs.values()];
      for (const i of inputs) i.onmidimessage = onMidi;
      press($('midi-btn'), inputs.length);
      $('midi-btn').title = inputs.length ? 'Connected: ' + inputs.map((i) => i.name).join(', ') : 'No MIDI devices found yet';
      return inputs;
    };
    access.onstatechange = bind;
    const inputs = bind();
    if (inputs.length || !quiet) flash(inputs.length ? 'MIDI CONNECTED' : 'NO MIDI DEVICE YET', inputs[0]?.name || 'Plug one in', 2500);
  } catch { if (!quiet) flash('MIDI BLOCKED', 'Allow it in browser', 4000); }
}
function onMidi({ data: [status, a, b] }) {
  switch (status & 0xF0) {
    case 0x90: if (b > 0) noteOn(a, b); else noteOff(a); break;
    case 0x80: noteOff(a); break;
    case 0xB0:
      if (a === 1) setMod(b);
      else if (a === 64) audio.send({ type: 'sustain', value: b >= 64 });
      else if (a === 120 || a === 123) panic();
      break;
    case 0xC0: if (a < bank.length) loadSlot(a); break;
    case 0xD0: audio.send({ type: 'aftertouch', value: a }); break;
    case 0xE0: { const v = a | (b << 7); setBend((v - 8192) / (v > 8192 ? 8191 : 8192)); break; }
  }
}

function panic() {
  player.stop();
  releaseAll();
  audio.send({ type: 'panic' });
  audio.flushFx();
  arpNotes.clear();
  kbd.clear();
  setBend(0); setMod(0);
}

// ============================================================
// Buttons
// ============================================================
let recording = false;
function bindButtons() {
  on('voice-prev', 'click', () => loadSlot(slot - 1));
  on('voice-next', 'click', () => loadSlot(slot + 1));
  on('algo-dec', 'click', () => edit((p) => { p.algorithm = (p.algorithm + 31) % 32; }, 'algo'));
  on('algo-inc', 'click', () => edit((p) => { p.algorithm = (p.algorithm + 1) % 32; }, 'algo'));
  on('undo-btn', 'click', undo);
  on('mutate-btn', 'click', () => { usePatch(mutatePatch(patch)); audition(); });
  on('random-btn', 'click', () => { usePatch(randomPatch()); audition(); });
  on('osc-mode-btn', 'click', () => edit((p) => { p.ops[currentOp].oscMode ^= 1; }));
  on('mute-btn', 'click', () => setMuted(muted ^ (1 << currentOp)));
  on('lfo-sync-btn', 'click', () => edit((p) => { p.lfoSync = !p.lfoSync; }));
  on('voice-name', 'input', () => { begin('name'); patch.name = $('voice-name').value; syncEdited(); idleDisplay(); });
  on('voice-name', 'keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  on('store-btn', 'click', () => {
    bank[slot] = structuredClone(patch);
    save(); syncVoices(); syncEdited();
    flash('STORED IN ' + (slot + 1), patch.name);
  });
  on('load-btn', 'click', () => $('file').click());
  on('file', 'change', () => { const f = $('file').files[0]; if (f) openFile(f); $('file').value = ''; });
  on('export-btn', 'click', () => { download(packBank(bank), 'opendx7-bank.syx'); flash('BANK EXPORTED', '32 voices, .syx'); });
  on('reset-btn', 'click', () => {
    if (!confirm('Replace all 32 voices with the built-in ones? Sounds you have stored in this browser will be lost. Export the bank first to keep them.')) return;
    bank = generateFactoryPatches();
    loadSlot(0);
  });
  on('share-btn', 'click', async () => {
    const hash = patchToHash(patch);
    setHash(hash);
    try { await navigator.clipboard.writeText(location.href); flash('LINK COPIED', patch.name); }
    catch { flash('LINK IN ADDRESS BAR', 'Copy it from there', 3000); }
  });
  on('panic-btn', 'click', () => { panic(); flash('ALL QUIET'); });
  on('midi-btn', 'click', () => connectMidi());
  on('rec-btn', 'click', async () => {
    const b = $('rec-btn');
    if (recording) {
      recording = false; press(b, false); b.textContent = 'Record';
      download(await audio.stopRecording(), `opendx7-${(patch.name || 'take').trim().replace(/[^\w-]+/g, '-').toLowerCase()}.wav`);
      flash('RECORDING SAVED', 'WAV file');
    } else {
      try { await audio.startRecording(); } catch { return; }
      recording = true; press(b, true); b.textContent = 'Stop';
      flash('RECORDING', 'Press Stop to save');
    }
  });

  on('mono-btn', 'click', () => { play.mono = !play.mono; sendPatch(); syncPlay(); save(); flash(play.mono ? 'MONO LEGATO' : 'POLY 16 VOICES'); });
  on('arp-btn', 'click', () => { play.arp = !play.arp; sendArp(); syncPlay(); flash('ARPEGGIO ' + (play.arp ? 'ON' : 'OFF'), play.arp ? 'Hold a chord' : ''); });
  on('latch-btn', 'click', () => { play.latch = !play.latch; sendArp(); syncPlay(); });

  const sel = $('fx-preset');
  for (const [id, p] of Object.entries(audio.FX_PRESETS)) sel.add(new Option(p.name, id));
  sel.add(new Option('Custom', 'custom'));
  sel.value = fxPreset in audio.FX_PRESETS ? fxPreset : 'custom';
  sel.addEventListener('change', () => {
    fxPreset = sel.value;
    const { name, ...values } = audio.FX_PRESETS[sel.value] || { name: 'Custom' };
    Object.assign(fx, values);
    audio.setFx(values);
    syncs.fx.forEach((s) => s());
    save();
    flash('EFFECTS', name);
  });

  const demo = $('demo-select');
  demo.add(new Option('Play a demo…', ''));
  for (const [id, title] of DEMOS) demo.add(new Option(title, id));
  demo.addEventListener('change', () => playDemo(demo.value));

  on('oct-up', 'click', () => setOctave(1));
  on('oct-down', 'click', () => setOctave(-1));

  window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dropping'); });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    document.body.classList.remove('dropping');
    if (e.dataTransfer.files[0]) openFile(e.dataTransfer.files[0]);
  });
  window.addEventListener('hashchange', () => { const p = hashToPatch(location.hash); if (p) usePatch(p); });
}

// A new sound is only a name until you hear it. Skipped if you are playing.
let auditionTimer = 0;
function audition() {
  if (activeNotes.size || play.arp) return;
  start();
  clearTimeout(auditionTimer);
  const notes = [48, 60, 64, 67];
  notes.forEach((note) => audio.send({ type: 'noteOn', note, velocity: 96, direct: true }));
  auditionTimer = setTimeout(() => notes.forEach((note) => audio.send({ type: 'noteOff', note, direct: true })), 700);
}

// ============================================================
// Boot
// ============================================================
audio.setListener((m) => {
  if (m.type === 'levels') {
    levels = m.levels;
    if ($('voice-count').textContent !== String(m.voices)) $('voice-count').textContent = m.voices;
  } else if (m.type === 'arpNote') {
    if (m.on) arpNotes.add(m.note); else arpNotes.delete(m.note);
    light(m.note);
  }
});

const shared = hashToPatch(location.hash);
slot = Number.isInteger(saved.slot) && bank[saved.slot] ? saved.slot : 0;
patch = structuredClone(shared || bank[slot]);

$('op-tabs').append(...[1, 2, 3, 4, 5, 6].map((n) => {
  const b = document.createElement('button');
  b.textContent = n;
  b.addEventListener('click', () => { currentOp = 6 - n; syncOp(); });
  return b;
}));
kbd = createKeyboard($('keys'), { on: noteOn, off: noteOff });
labelKeys();
buildParams();
buildEnvelopes();
buildChart();
bindButtons();
bindKeyboard();
bindWheel('bend', (v) => setBend(v * 2 - 1), () => setBend(0));
bindWheel('mod', (v) => setMod(Math.round(v * 127)));
setBend(0, false);
audio.setFx(fx);
sendPatch();
sendArp();
syncAll();
syncPlay();
$('undo-btn').disabled = true;
idleDisplay();
if (shared) flash('SHARED SOUND', patch.name, 3000);
runStage();

// Reconnect silently if MIDI was allowed before; otherwise wait to be asked.
navigator.permissions?.query({ name: 'midi' }).then((p) => { if (p.state === 'granted') connectMidi(true); }).catch(() => {});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
