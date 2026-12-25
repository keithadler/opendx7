// OpenDX7 — FM Synthesizer (MIT License)
// Copyright (c) 2026 Keith Adler
// Envelope editor. Drag a point: sideways for its rate, up and down for its
// level. The gap between points 3 and 4 is the key being held.
import { fitCanvas, watchCanvas } from './canvas-fit.js';

const PAD = 12;

export function createEnvelope(canvas, { read, write, begin, color, bipolar }) {
  let points = [], drag = null, hover = -1;

  function geometry(w, h) {
    const { rates, levels } = read();
    const inner = w - PAD * 2, hold = inner * 0.12, seg = (inner - hold) / 4;
    const y = (l) => PAD + (h - PAD * 2) * (1 - l / 99);
    let x = PAD;
    points = [{ x, y: y(bipolar ? levels[3] : 0) }];
    for (let i = 0; i < 4; i++) {
      if (i === 3) x += hold;
      x += 6 + (seg - 6) * (1 - rates[i] / 99);
      points.push({ x, y: y(levels[i]) });
    }
    return { seg, off: points[3].x + hold };
  }

  function draw() {
    const fit = fitCanvas(canvas);
    if (!fit) return;
    const { ctx, w, h } = fit, { off } = geometry(w, h);
    const path = [points[0], points[1], points[2], points[3], { x: off, y: points[3].y }, points[4]];
    const base = bipolar ? PAD + (h - PAD * 2) * (1 - 50 / 99) : h - PAD;

    ctx.strokeStyle = '#3d342f'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, base); ctx.lineTo(w, base); ctx.stroke();
    ctx.setLineDash([2, 4]);
    ctx.beginPath(); ctx.moveTo(off, 0); ctx.lineTo(off, h); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#a4968a'; ctx.font = '11px "Helvetica Neue", Helvetica, Arial, sans-serif';
    ctx.textAlign = 'left'; ctx.fillText('key off', off + 5, h - 3);

    ctx.beginPath(); ctx.moveTo(path[0].x, base);
    for (const p of path) ctx.lineTo(p.x, p.y);
    ctx.lineTo(points[4].x, base); ctx.closePath();
    ctx.globalAlpha = 0.18; ctx.fillStyle = color; ctx.fill(); ctx.globalAlpha = 1;
    ctx.beginPath();
    for (const p of path) ctx.lineTo(p.x, p.y);
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();

    for (let i = 1; i < 5; i++) {
      const on = drag ? drag.i === i : hover === i;
      ctx.beginPath(); ctx.arc(points[i].x, points[i].y, on ? 7 : 5, 0, 7);
      ctx.fillStyle = on ? '#fff' : color; ctx.fill();
      ctx.strokeStyle = '#171311'; ctx.lineWidth = 2; ctx.stroke();
    }
  }

  const at = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
  };
  const nearest = (p) => {
    let best = 1, d = Infinity;
    for (let i = 1; i < 5; i++) {
      const q = Math.hypot(points[i].x - p.x, points[i].y - p.y);
      if (q < d) { d = q; best = i; }
    }
    return best;
  };
  const clamp = (v) => Math.max(0, Math.min(99, Math.round(v)));

  canvas.addEventListener('pointerdown', (e) => {
    const p = at(e), i = nearest(p), { rates, levels } = read();
    begin();
    drag = { i, x: p.x, y: p.y, rate: rates[i - 1], level: levels[i - 1] };
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
    draw();
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = at(e);
    if (!drag) { const n = nearest(p); if (n !== hover) { hover = n; draw(); } return; }
    const { seg } = geometry(p.w, p.h);
    write(drag.i,
      clamp(drag.rate - ((p.x - drag.x) / (seg - 6)) * 99),
      clamp(drag.level - ((p.y - drag.y) / (p.h - PAD * 2)) * 99));
    draw();
  });
  const end = () => { drag = null; draw(); };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => { hover = -1; draw(); });
  watchCanvas(canvas, draw);
  return draw;
}
