// OpenDX7 — FM Synthesizer (MIT License)
// New sounds: from scratch, or by nudging the one you have.
// Uniform random parameters make noise nearly every time. This picks a role for
// the sound first, then draws each operator from the range that role allows.
import { createDefaultPatch } from './dx7-patch.js';
import { topology } from './algo-display.js';

const int = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// c = carrier envelope, m = modulator envelope: [rates low, rates high, levels low, levels high]
const ROLES = {
  KEY:  { c: [[96,40,22,44],[99,60,34,60],[99,86,40,0],[99,95,78,0]], m: [[96,55,30,50],[99,80,50,70],[99,30,0,0],[99,75,40,0]], ratios: [1,1,1,2,3,14] },
  BELL: { c: [[98,28,14,26],[99,48,26,42],[99,86,0,0],[99,95,50,0]],  m: [[98,38,20,34],[99,64,40,54],[99,45,0,0],[99,80,30,0]], ratios: [1,2,3,5,7,11], inharmonic: true },
  BASS: { c: [[98,60,30,70],[99,82,60,86],[99,90,70,0],[99,97,90,0]], m: [[98,62,40,70],[99,88,70,88],[99,40,0,0],[99,80,50,0]], ratios: [0,1,1,1,2,3], low: true },
  PAD:  { c: [[38,25,20,34],[58,45,40,50],[99,92,90,0],[99,98,97,0]], m: [[32,20,18,34],[60,45,40,55],[92,60,50,0],[99,90,85,0]], ratios: [1,1,1,2,3,4], soft: true },
  LEAD: { c: [[82,48,45,60],[96,65,55,74],[99,88,86,0],[99,97,95,0]], m: [[80,45,40,60],[98,75,55,78],[99,72,60,0],[99,90,84,0]], ratios: [1,1,2,3,4,5] },
  PLUK: { c: [[98,60,34,66],[99,80,50,82],[99,50,0,0],[99,82,30,0]],  m: [[98,66,40,74],[99,88,60,88],[99,30,0,0],[99,65,0,0]],  ratios: [1,1,2,3,4,6] },
};
const WORDS = ['NEON','GLASS','MOON','EMBER','TIDE','ORBIT','DUSK','SOLAR','PRISM','ECHO','NOVA','CEDAR','FROST','ION','OPAL','RUST'];

export function randomPatch() {
  const kind = pick(Object.keys(ROLES)), role = ROLES[kind];
  const p = createDefaultPatch();
  p.algorithm = int(0, 31);
  p.feedback = pick([0, 0, 2, 3, 4, 5, 6]);
  const { carriers } = topology(p.algorithm);
  const between = ([lo, hi]) => lo.map((v, i) => int(v, hi[i]));

  for (let n = 1; n <= 6; n++) {
    const op = p.ops[6 - n], carrier = carriers.includes(n);
    const [rLo, rHi, lLo, lHi] = carrier ? role.c : role.m;
    const r = between([rLo, rHi]), l = between([lLo, lHi]);
    for (let i = 0; i < 4; i++) { op[`egRate${i + 1}`] = r[i]; op[`egLevel${i + 1}`] = l[i]; }
    op.freqCoarse = carrier ? pick(role.low ? [0, 1, 1] : [1, 1, 1, 2]) : pick(role.ratios);
    if (role.inharmonic && !carrier) op.freqFine = int(0, 75);
    op.detune = int(4, 10);
    // Each extra carrier adds level, so share the headroom between them.
    op.outputLevel = carrier ? 98 - carriers.length * 2 - int(0, 5) : int(role.soft ? 46 : 58, role.soft ? 70 : 84);
    op.velSensitivity = carrier ? int(1, 3) : int(2, 6);
    op.kbdRateScaling = int(0, 3);
    if (!carrier) { op.kbdLevelScaleBP = 43; op.kbdLevelScaleRD = int(15, 35); } // soften the top
  }
  Object.assign(p, { lfoSpeed: int(32, 48), pitchModSens: 2, lfoPitchModDepth: role.soft ? int(0, 6) : 0 });
  p.name = `${pick(WORDS)} ${kind}`;
  return p;
}

// A close relative: same algorithm and shape, every operator moved a little.
export function mutatePatch(patch) {
  const p = structuredClone(patch);
  const { carriers } = topology(p.algorithm);
  const nudge = (o, k, by, max = 99) => { o[k] = Math.max(0, Math.min(max, o[k] + int(-by, by))); };
  p.ops.forEach((op, i) => {
    const carrier = carriers.includes(6 - i);
    if (op.outputLevel === 0) return; // silent operators are silent on purpose
    nudge(op, 'outputLevel', carrier ? 2 : 9);
    for (const k of ['egRate1', 'egRate2', 'egRate3', 'egRate4']) nudge(op, k, 7);
    for (const k of ['egLevel2', 'egLevel3']) nudge(op, k, carrier ? 5 : 12);
    nudge(op, 'detune', 1, 14);
    if (!carrier && Math.random() < 0.3) op.freqCoarse = Math.max(0, Math.min(31, op.freqCoarse + pick([-1, 1, 2])));
  });
  if (Math.random() < 0.4) nudge(p, 'feedback', 1, 7);
  return p;
}
