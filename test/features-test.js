#!/usr/bin/env node
// OpenDX7 — FM Synthesizer (MIT License)
// Behaviour added in version 2.0: mono and glide, arpeggiator, live edits,
// voice stealing, operator mutes, patch files, links, generators, diagrams.
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { generateFactoryPatches, createDefaultPatch, parseSyxBank, packBank, packVoice, unpackVoice } from '../js/dx7-patch.js';
import { patchToHash, hashToPatch } from '../js/share.js';
import { topology, layout } from '../js/algo-display.js';
import { randomPatch, mutatePatch } from '../js/generate.js';

const here = dirname(fileURLToPath(import.meta.url));
const SR = 48000;
const code = readFileSync(join(here, '..', 'js', 'dx7-processor.js'), 'utf8');
let Processor;
class MockAWP { constructor() { this.sent = []; this.port = { postMessage: (m) => this.sent.push(m) }; } }
const ALGOS = new Function('sampleRate', 'AudioWorkletProcessor', 'registerProcessor', 'currentTime', code + '\nreturn ALGOS;')(
  SR, MockAWP, (n, c) => { Processor = c; }, 0);

let passed = 0, failed = 0;
const assert = (ok, msg) => { if (ok) passed++; else { failed++; console.log(`  ✗ FAIL: ${msg}`); } };
const section = (name) => console.log(`\n── ${name} ──`);

const bank = generateFactoryPatches();
const organ = bank.find((p) => p.name === 'Drawbar Organ');
const synth = (patch) => {
  const p = new Processor();
  p.do = (m) => p.port.onmessage({ data: m });
  p.on = (note, velocity = 100) => p.do({ type: 'noteOn', note, velocity });
  p.off = (note) => p.do({ type: 'noteOff', note });
  p.run = (sec) => {
    const n = Math.round(sec * SR / 128), out = new Float32Array(n * 128), b = [new Float32Array(128)];
    for (let i = 0; i < n; i++) { p.process([], [b], {}); out.set(b[0], i * 128); }
    return out;
  };
  p.held = () => p.voices.filter((v) => v.active && !v.released);
  p.do({ type: 'patch', patch });
  return p;
};
const rms = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
const maxStep = (a) => { let m = 0; for (let i = 1; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - a[i - 1])); return m; };

section('Mono and glide');
{
  const p = synth({ ...organ, mono: true });
  p.on(60); p.run(0.1); p.on(67); p.run(0.1);
  assert(p.held().length === 1 && p.held()[0].note === 67, 'second key takes over the one voice');
  p.off(67); p.run(0.05);
  assert(p.held().length === 1 && p.held()[0].note === 60, 'releasing it falls back to the key still held');
  p.off(60); p.run(0.5);
  assert(p.voices.every((v) => !v.active), 'releasing the last key ends the note');
  const g = synth({ ...organ, portamentoTime: 50 });
  g.on(48); g.run(0.1); g.off(48); g.on(60); g.run(0.02);
  const v = g.held()[0];
  assert(v.currentPitch > 48 && v.currentPitch < 60, `glide is under way (${v.currentPitch.toFixed(1)})`);
  g.run(8);
  assert(v.currentPitch === 60, 'glide arrives exactly');
  const n = synth(organ);
  n.on(48); n.run(0.05); n.on(60); n.run(0.01);
  assert(n.held().every((x) => x.currentPitch === x.note), 'no glide when it is off');
}

section('Arpeggiator');
{
  const p = synth(organ);
  p.do({ type: 'telemetry', value: true });
  p.do({ type: 'arp', value: { on: true, mode: 'up', rate: 10, octaves: 2, gate: 0.5, latch: false } });
  p.on(64); p.on(60);
  p.run(0.42);
  const notes = p.sent.filter((m) => m.type === 'arpNote' && m.on).map((m) => m.note);
  assert(notes.join() === '60,64,72,76,60', `up over two octaves, at the set rate: ${notes}`);
  p.off(60); p.off(64); p.run(0.5);
  assert(p.held().length === 0, 'stops when the keys are released');
  p.do({ type: 'arp', value: { latch: true } });
  p.on(60); p.off(60); p.run(0.3); p.sent.length = 0; p.run(0.3);
  assert(p.sent.some((m) => m.type === 'arpNote' && m.on), 'latch keeps it going');
  p.on(65); p.off(65); p.run(0.1); p.sent.length = 0; p.run(0.5);
  const after = new Set(p.sent.filter((m) => m.on).map((m) => m.note % 12));
  assert([...after].join() === '5', 'a new chord replaces the latched one');
  p.do({ type: 'arp', value: { on: false } }); p.run(0.3);
  assert(p.held().length === 0, 'turning it off leaves nothing sounding');
  const q = synth(organ);
  q.on(60); q.run(0.05); q.do({ type: 'arp', value: { on: true } }); q.off(60); q.run(0.3);
  assert(q.held().length === 0, 'a note held while it is switched on does not hang');
}

section('Editing a sounding note');
{
  const p = synth(organ);
  p.on(60); const before = rms(p.run(0.3).slice(4800));
  const quiet = structuredClone(organ); quiet.ops.forEach((o) => { o.outputLevel -= 20; });
  p.do({ type: 'patch', patch: quiet, live: true });
  p.run(0.2);
  const after = rms(p.run(0.2));
  assert(after < before * 0.4 && after > 0, `level edit is heard at once (${before.toFixed(4)} → ${after.toFixed(4)})`);
  p.do({ type: 'patch', patch: organ });
  assert(Math.abs(rms(p.run(0.2)) / after - 1) < 0.05, 'a plain patch change leaves held notes alone');
  p.do({ type: 'opMask', value: 0 }); p.run(0.01);
  assert(rms(p.run(0.1)) === 0, 'muting every operator is silence');
  p.do({ type: 'opMask', value: 63 }); p.run(0.01);
  assert(rms(p.run(0.1)) > 0, 'and unmuting brings the note back');
}

section('Voices');
{
  // Cut a sounding voice at a dozen points in its cycle. Stealing and changing
  // patch both go through this fade; without it the output drops to zero in one
  // sample, a step as large as the waveform itself.
  let step = 0, height = 0;
  for (let k = 0; k < 12; k++) {
    const p = synth(organ);
    p.on(36);
    const a = p.run(0.2 + k * 0.0027);
    p._fadeVoice(p.voices[0]);
    step = Math.max(step, Math.abs(p.run(0.003)[0] - a[a.length - 1]));
    height = Math.max(height, ...a.slice(-2000));
  }
  assert(step < height * 0.1, `cutting a voice does not click (step ${step.toFixed(4)}, waveform ${height.toFixed(4)})`);
  const s = synth(organ);
  for (let i = 0; i < 17; i++) { s.on(40 + i); s.run(0.01); }
  assert(s.held().length === 16 && s.held().some((v) => v.note === 56), 'the 17th note takes a voice');
  const r = synth(organ);
  for (let i = 0; i < 16; i++) r.on(40 + i);
  r.run(0.05); r.do({ type: 'sustain', value: false });
  r.voices[5].released = true; r.on(90);
  assert(r.voices[5].note === 90, 'a released voice is taken before a held one');
  // The modulator drones for ever; its carrier does not.
  const d = createDefaultPatch();
  Object.assign(d.ops[4], { outputLevel: 70, egLevel4: 99 });
  const q = synth(d);
  q.on(60); q.run(0.1); q.off(60); q.run(0.5);
  assert(q.voices.every((v) => !v.active), 'a voice ends with its carriers, whatever its modulators do');
}

section('LFO delay');
{
  const vib = { ...structuredClone(organ), lfoSpeed: 60, lfoDelay: 70, lfoPitchModDepth: 99, pitchModSens: 7 };
  const p = synth(vib);
  p.on(60);
  // 0.008 · 500^(70/99) ≈ 0.65 s to full depth
  p.run(0.75);
  assert(p.lfo.delayCounter === 1, `reaches full depth on time (${p.lfo.delayCounter.toFixed(3)})`);
}

section('Patch files and links');
{
  const file = packBank(bank);
  assert(file.length === 4104 && file[0] === 0xF0 && file[4103] === 0xF7, 'bank is a standard 4104-byte dump');
  let sum = 0; for (let i = 6; i < 4103; i++) sum += file[i];
  assert((sum & 0x7F) === 0, 'bank checksum');
  const back = parseSyxBank(file);
  assert(back.length === 32 && back.every((p, i) => {
    const want = bank[i];
    return Object.keys(want).every((k) => k === 'name' || JSON.stringify(p[k]) === JSON.stringify(want[k]));
  }), 'all 32 voices survive the round trip');
  assert(new Set(back.map((p) => p.name)).size === 32, 'and keep 32 different names');

  // Single-voice dump, built by hand from the parameter list in the manual.
  const src = bank[30], one = new Uint8Array(163);
  one.set([0xF0, 0x43, 0, 0, 1, 0x1B]);
  src.ops.forEach((o, i) => one.set([o.egRate1, o.egRate2, o.egRate3, o.egRate4, o.egLevel1, o.egLevel2, o.egLevel3, o.egLevel4,
    o.kbdLevelScaleBP, o.kbdLevelScaleLD, o.kbdLevelScaleRD, o.kbdLevelScaleLC, o.kbdLevelScaleRC, o.kbdRateScaling,
    o.ampModSens, o.velSensitivity, o.outputLevel, o.oscMode, o.freqCoarse, o.freqFine, o.detune], 6 + i * 21));
  one.set([src.pitchEgR1, src.pitchEgR2, src.pitchEgR3, src.pitchEgR4, src.pitchEgL1, src.pitchEgL2, src.pitchEgL3, src.pitchEgL4,
    src.algorithm, src.feedback, +src.oscSync, src.lfoSpeed, src.lfoDelay, src.lfoPitchModDepth, src.lfoAmpModDepth,
    +src.lfoSync, src.lfoWave, src.pitchModSens, src.transpose, ...Buffer.from(src.name.padEnd(10))], 132);
  one[162] = 0xF7;
  const got = parseSyxBank(one);
  assert(got.length === 1 && Buffer.compare(Buffer.from(packVoice(got[0])), Buffer.from(packVoice(src))) === 0, 'single-voice dump loads');

  assert(parseSyxBank(new TextEncoder().encode('not a synth patch '.repeat(400))).length === 0, 'text is refused');
  assert(parseSyxBank(file.slice(0, 900)).length === 0, 'a truncated bank is refused');
  const url = patchToHash(src);
  assert(/^#v=[\w-]+$/.test(url) && JSON.stringify(packVoice(hashToPatch(url))) === JSON.stringify(packVoice(src)), 'link round trip');
  assert(hashToPatch('#v=nonsense') === null && hashToPatch('') === null, 'a broken link is ignored');
  assert(unpackVoice(new Uint8Array(128).fill(255)).algorithm === 31, 'garbage values are clamped');
}

section('Diagrams match the engine');
for (let a = 0; a < 32; a++) {
  // Replay the engine's bus routing to learn who modulates whom.
  const bus = [[], [], []], edges = [];
  let source = 0, dest = 0;
  ALGOS[a].forEach((f, i) => {
    const n = 6 - i, input = (f >> 4) & 3, out = f & 3;
    if ((f & 0xC0) === 0xC0) dest = n;
    else if (input) for (const m of bus[input]) edges.push(m + '>' + n);
    if (f & 0x80) source = n;
    bus[out] = f & 4 ? [...bus[out], n] : out === 0 ? [...bus[0], n] : [n];
  });
  const t = topology(a);
  assert(t.edges.map((e) => e.join('>')).sort().join() === edges.sort().join(), `algorithm ${a + 1} wiring: ${edges}`);
  // Self-feedback marks its op with both bits, so reader and source agree.
  const reads = ALGOS[a].findIndex((f) => (f & 0xC0) === 0xC0);
  assert(t.feedback[1] === 6 - reads && (dest === t.feedback[1]), `algorithm ${a + 1} feedback`);
  const cells = Object.values(layout(a).pos).map((p) => p.x + ',' + p.row);
  assert(new Set(cells).size === 6, `algorithm ${a + 1}: no two operators share a place`);
}

section('Invented sounds');
{
  let silent = 0, clipped = 0, invalid = 0;
  for (let i = 0; i < 150; i++) {
    const made = i % 3 ? randomPatch() : mutatePatch(bank[i % 31]);
    if (JSON.stringify(packVoice(unpackVoice(packVoice(made)))) !== JSON.stringify(packVoice(made)) ||
        made.ops.some((o) => Object.values(o).some((v) => !(v >= 0 && v <= 99)))) invalid++;
    const p = synth(made);
    p.on(60);
    const peak = p.run(0.6).reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    if (peak < 0.01) silent++;
    if (peak > 0.6) clipped++;
  }
  assert(!invalid, `${invalid} out of range`);
  assert(!silent, `${silent} of 150 silent`);
  assert(!clipped, `${clipped} of 150 too loud for one note`);
}

console.log(`\n${'='.repeat(50)}\nResults: ${passed}/${passed + failed} passed, ${failed} failed`);
console.log(failed ? 'SOME FEATURE TESTS FAILED ✗' : 'ALL FEATURE TESTS PASSED ✓');
process.exit(failed ? 1 : 0);
