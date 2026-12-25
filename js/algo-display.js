// OpenDX7 — FM Synthesizer (MIT License)
// Copyright (c) 2026 Keith Adler
// The algorithm stage: six operators, how they are wired, and what each one is
// doing right now. Also draws the small diagrams on the algorithm chart.

// Topology of the 32 DX7 algorithms, derived from the engine's routing table
// (ALGOS in dx7-processor.js). Each chain lists ops top→bottom; consecutive
// entries are modulator→target edges. An op already placed by an earlier chain
// keeps its position, so [[5,4],[6,4]] draws both OP5→OP4 and OP6→OP4.
// fb marks the operator whose box gets the feedback-loop arc.
const ALGO_DEFS = [
  { carriers: [1,3], chains: [[6,5,4,3],[2,1]], fb: 6 },
  { carriers: [1,3], chains: [[6,5,4,3],[2,1]], fb: 2 },
  { carriers: [1,4], chains: [[6,5,4],[3,2,1]], fb: 6 },
  { carriers: [1,4], chains: [[6,5,4],[3,2,1]], fb: 6 },
  { carriers: [1,3,5], chains: [[6,5],[4,3],[2,1]], fb: 6 },
  { carriers: [1,3,5], chains: [[6,5],[4,3],[2,1]], fb: 6 },
  { carriers: [1,3], chains: [[6,5,3],[4,3],[2,1]], fb: 6 },
  { carriers: [1,3], chains: [[6,5,3],[4,3],[2,1]], fb: 4 },
  { carriers: [1,3], chains: [[6,5,3],[4,3],[2,1]], fb: 2 },
  { carriers: [1,4], chains: [[3,2,1],[5,4],[6,4]], fb: 3 },
  { carriers: [1,4], chains: [[3,2,1],[5,4],[6,4]], fb: 6 },
  { carriers: [1,3], chains: [[2,1],[4,3],[5,3],[6,3]], fb: 2 },
  { carriers: [1,3], chains: [[2,1],[4,3],[5,3],[6,3]], fb: 6 },
  { carriers: [1,3], chains: [[2,1],[5,4,3],[6,4]], fb: 6 },
  { carriers: [1,3], chains: [[2,1],[5,4,3],[6,4]], fb: 2 },
  { carriers: [1], chains: [[6,5,1],[4,3,1],[2,1]], fb: 6 },
  { carriers: [1], chains: [[6,5,1],[4,3,1],[2,1]], fb: 2 },
  { carriers: [1], chains: [[6,5,4,1],[3,1],[2,1]], fb: 3 },
  { carriers: [1,4,5], chains: [[3,2,1],[6,5],[6,4]], fb: 6 },
  { carriers: [1,2,4], chains: [[3,1],[3,2],[5,4],[6,4]], fb: 3 },
  { carriers: [1,2,4,5], chains: [[3,1],[3,2],[6,4],[6,5]], fb: 3 },
  { carriers: [1,3,4,5], chains: [[2,1],[6,3],[6,4],[6,5]], fb: 6 },
  { carriers: [1,2,4,5], chains: [[1],[3,2],[6,4],[6,5]], fb: 6 },
  { carriers: [1,2,3,4,5], chains: [[1],[2],[6,3],[6,4],[6,5]], fb: 6 },
  { carriers: [1,2,3,4,5], chains: [[1],[2],[3],[6,4],[6,5]], fb: 6 },
  { carriers: [1,2,4], chains: [[1],[3,2],[5,4],[6,4]], fb: 6 },
  { carriers: [1,2,4], chains: [[1],[3,2],[5,4],[6,4]], fb: 3 },
  { carriers: [1,3,6], chains: [[2,1],[5,4,3],[6]], fb: 5 },
  { carriers: [1,2,3,5], chains: [[1],[2],[4,3],[6,5]], fb: 6 },
  { carriers: [1,2,3,6], chains: [[1],[2],[5,4,3],[6]], fb: 5 },
  { carriers: [1,2,3,4,5], chains: [[1],[2],[3],[4],[6,5]], fb: 6 },
  { carriers: [1,2,3,4,5,6], chains: [[1],[2],[3],[4],[5],[6]], fb: 6 },
];

import { fitCanvas } from './canvas-fit.js';

// Feedback normally loops an operator onto itself. Algorithms 4 and 6 send it
// round a whole stack instead.
const FEEDBACK_SOURCE = { 3: 4, 5: 5 };

export function topology(algo) {
  const { carriers, chains, fb } = ALGO_DEFS[algo];
  const edges = [];
  for (const c of chains) for (let i = 0; i + 1 < c.length; i++) edges.push([c[i], c[i + 1]]);
  return { carriers, edges, feedback: [FEEDBACK_SOURCE[algo] || fb, fb] };
}

// Place operators on a grid: carriers on row 0, each modulator one row above
// what it drives, parents centred over their children. Memoised.
const layouts = [];
export function layout(algo) {
  if (layouts[algo]) return layouts[algo];
  const { carriers, edges, feedback } = topology(algo);
  const pos = {};
  const targets = (n) => edges.filter((e) => e[0] === n).map((e) => e[1]);
  const mods = (n) => edges.filter((e) => e[1] === n).map((e) => e[0]).sort((a, b) => a - b);
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  let cols = 0;
  const place = (n, row) => {
    const own = mods(n).filter((m) => targets(m).length === 1);
    const xs = own.map((m) => place(m, row + 1));
    pos[n] = { x: xs.length ? mean(xs) : cols++, row };
    return pos[n].x;
  };
  for (const c of carriers) place(c, 0);
  for (let n = 1; n <= 6; n++) { // a modulator shared by several carriers
    if (!pos[n]) pos[n] = { x: mean(targets(n).map((t) => pos[t].x)), row: 1 };
  }
  const rows = Math.max(...Object.values(pos).map((p) => p.row)) + 1;
  return (layouts[algo] = { pos, cols, rows, carriers, edges, feedback });
}

const C = {
  teal: '#35c9b5', rose: '#ec7f98', print: '#eadfcd', muted: '#a4968a',
  key: '#3a322e', wire: '#6b5d54', ground: '#171311',
};
const rgba = (hex, a) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;

export function drawThumb(canvas, algo) {
  const fit = fitCanvas(canvas);
  if (!fit) return;
  const { ctx, w, h } = fit, { pos, cols, rows, carriers, edges, feedback } = layout(algo);
  const s = 10, gx = Math.min(15, (w - 8) / cols), gy = Math.min(16, (h - 10) / rows);
  const X = (n) => w / 2 + (pos[n].x - (cols - 1) / 2) * gx;
  const Y = (n) => h - 11 - pos[n].row * gy;
  ctx.strokeStyle = C.muted; ctx.lineWidth = 1;
  const line = (x1, y1, x2, y2) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
  for (const [a, b] of edges) line(X(a), Y(a), X(b), Y(b));
  for (const c of carriers) line(X(c), Y(c), X(c), h - 2);
  line(X(carriers[0]), h - 2, X(carriers[carriers.length - 1]), h - 2);
  ctx.strokeRect(X(feedback[1]) - s / 2 - 2.5, Y(feedback[1]) - s / 2 - 2.5, s + 5, s + 5 + (pos[feedback[1]].row - pos[feedback[0]].row) * gy);
  ctx.font = '600 8px Helvetica, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let n = 1; n <= 6; n++) {
    ctx.fillStyle = carriers.includes(n) ? C.teal : C.rose;
    ctx.fillRect(X(n) - s / 2, Y(n) - s / 2, s, s);
    ctx.fillStyle = C.ground;
    ctx.fillText(n, X(n), Y(n) + 0.5);
  }
}

const smooth = [0, 0, 0, 0, 0, 0];

// view: { patch, op, muted (bitmask of ops[] indices), levels, scope, time, still }
// Returns the operator boxes, for hit testing.
export function drawStage(canvas, view) {
  const fit = fitCanvas(canvas);
  if (!fit) return [];
  const { ctx, w, h } = fit, { patch, time } = view;
  const { pos, cols, rows, carriers, edges, feedback } = layout(patch.algorithm);
  const scopeH = Math.max(48, h * 0.2), top = 14, field = h - scopeH - top;
  const gx = Math.min(150, (w - 32) / Math.max(cols, 2)), gy = Math.min(84, field / rows);
  const bw = Math.min(104, gx - 14), bh = Math.min(52, gy - 18);
  const X = (n) => w / 2 + (pos[n].x - (cols - 1) / 2) * gx;
  const Y = (n) => h - scopeH - 16 - bh / 2 - pos[n].row * gy;
  const out = h - scopeH / 2;

  for (let i = 0; i < 6; i++) {
    // gain runs 0..2 and is exponential in level; compress it for the eye
    const target = Math.min(1, Math.sqrt((view.levels[i] || 0) / 2));
    smooth[i] += (target - smooth[i]) * (target > smooth[i] ? 0.6 : 0.16);
  }
  const level = (n) => smooth[6 - n];

  const wire = (pts, colour, lv) => {
    const path = () => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); };
    ctx.lineJoin = 'round'; ctx.setLineDash([]);
    ctx.strokeStyle = C.wire; ctx.lineWidth = 2; path(); ctx.stroke();
    if (lv < 0.02) return;
    ctx.strokeStyle = rgba(colour, 0.25 + lv * 0.75); ctx.lineWidth = 2 + lv * 3; ctx.lineCap = 'round';
    ctx.setLineDash([2, 10]); ctx.lineDashOffset = view.still ? 0 : -time * 0.05;
    path(); ctx.stroke(); ctx.setLineDash([]);
  };

  // Output: the carriers land on the live waveform.
  const xs = carriers.map(X);
  for (const c of carriers) wire([[X(c), Y(c) + bh / 2], [X(c), out]], C.teal, level(c));
  ctx.fillStyle = 'rgba(0,0,0,.28)';
  ctx.fillRect(0, h - scopeH, w, scopeH);
  ctx.strokeStyle = C.teal; ctx.lineWidth = 2; ctx.lineJoin = 'round';
  ctx.beginPath();
  const data = view.scope;
  if (data) {
    // Start on a rising zero crossing so a steady note stands still.
    let start = 0;
    for (let i = 1; i < data.length / 2; i++) if (data[i - 1] <= 0 && data[i] > 0) { start = i; break; }
    const n = data.length / 2;
    for (let x = 0; x <= w; x += 1.5) {
      const v = data[start + Math.floor((x / w) * (n - 1))];
      ctx.lineTo(x, out - Math.tanh(v * 2.6) * (scopeH / 2 - 5));
    }
  } else { ctx.moveTo(0, out); ctx.lineTo(w, out); }
  ctx.stroke();
  if (!data) for (const x of xs) { ctx.fillStyle = C.teal; ctx.beginPath(); ctx.arc(x, out, 4, 0, 7); ctx.fill(); }

  for (const [a, b] of edges) {
    const y1 = Y(a) + bh / 2, y2 = Y(b) - bh / 2, mid = (y1 + y2) / 2;
    wire([[X(a), y1], [X(a), mid], [X(b), mid], [X(b), y2]], C.rose, level(a));
  }

  // Feedback loop, right-hand side.
  {
    const [src, dst] = feedback, on = patch.feedback > 0;
    const x = X(dst) + bw / 2, r = x + 8, y1 = Y(src) + bh / 4, y2 = Y(dst) - bh / 2 - 8;
    wire([[x, y1], [r, y1], [r, y2], [X(dst), y2], [X(dst), y2 + 8]], C.print, on ? level(src) * patch.feedback / 7 : 0);
  }

  const boxes = [];
  for (let n = 1; n <= 6; n++) {
    const i = 6 - n, op = patch.ops[i], x = X(n) - bw / 2, y = Y(n) - bh / 2;
    const colour = carriers.includes(n) ? C.teal : C.rose;
    const off = (view.muted >> i) & 1, lv = off ? 0 : level(n);
    boxes.push({ index: i, x, y, w: bw, h: bh });

    ctx.beginPath(); ctx.roundRect(x, y, bw, bh, 5);
    ctx.fillStyle = C.key; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.fillStyle = rgba(colour, 0.16 + lv * 0.84); ctx.fillRect(x, y, bw, bh);
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(x, y + bh - 5, bw, 5);
    ctx.fillStyle = off ? C.wire : colour; ctx.fillRect(x, y + bh - 5, bw * op.outputLevel / 99, 5);
    ctx.restore();
    if (i === view.op) {
      ctx.strokeStyle = C.print; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(x - 3, y - 3, bw + 6, bh + 6, 7); ctx.stroke();
    }

    const ink = lv > 0.45 ? C.ground : off ? C.muted : C.print;
    ctx.fillStyle = ink; ctx.textBaseline = 'middle';
    const big = Math.min(24, bh * 0.52), cy = y + (bh - 5) / 2 + 0.5;
    ctx.font = `700 ${big}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    ctx.textAlign = 'left'; ctx.fillText(n, x + 9, cy);
    if (bw > 58) {
      ctx.font = `500 ${Math.min(13, bh * 0.32)}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
      ctx.textAlign = 'right'; ctx.fillText(off ? 'muted' : pitchText(op), x + bw - 8, cy);
    }
  }
  return boxes;
}

// "×14" or "440 Hz", whichever way this operator is tuned.
export function pitchText(op) {
  if (op.oscMode) {
    const hz = 10 ** ((op.freqCoarse & 3) + op.freqFine / 100);
    return (hz < 10 ? hz.toFixed(2) : hz < 100 ? hz.toFixed(1) : Math.round(hz)) + ' Hz';
  }
  return '×' + +((op.freqCoarse || 0.5) * (1 + op.freqFine / 100)).toFixed(2);
}
