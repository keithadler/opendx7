// OpenDX7 — FM Synthesizer (MIT License)
// Copyright (c) 2026 Keith Adler
// Two lines of 5×7 dot matrix, the way the original talks to you.
import { fitCanvas, watchCanvas } from './canvas-fit.js';

export const COLS = 20;
const ROWS = 2;

// Five column bytes per glyph from 0x20 to 0x7E, bit 0 at the top.
const FONT = (
  '0000000000' + '00005F0000' + '0007000700' + '147F147F14' + '242A7F2A12' + '2313086462' + '3649562050' + '0008070300' +
  '001C224100' + '0041221C00' + '2A1C7F1C2A' + '08083E0808' + '0080703000' + '0808080808' + '0000606000' + '2010080402' +
  '3E5149453E' + '00427F4000' + '7249494946' + '2141494D33' + '1814127F10' + '2745454539' + '3C4A494931' + '4121110907' +
  '3649494936' + '464949291E' + '0000140000' + '0040340000' + '0008142241' + '1414141414' + '0041221408' + '0201590906' +
  '3E415D594E' + '7C1211127C' + '7F49494936' + '3E41414122' + '7F4141413E' + '7F49494941' + '7F09090901' + '3E41415173' +
  '7F0808087F' + '00417F4100' + '2040413F01' + '7F08142241' + '7F40404040' + '7F021C027F' + '7F0408107F' + '3E4141413E' +
  '7F09090906' + '3E4151215E' + '7F09192946' + '2649494932' + '03017F0103' + '3F4040403F' + '1F2040201F' + '3F4038403F' +
  '6314081463' + '0304780403' + '6159494D43' + '007F414141' + '0204081020' + '004141417F' + '0402010204' + '4040404040' +
  '0003070800' + '2054547840' + '7F28444438' + '3844444428' + '384444287F' + '3854545418' + '00087E0902' + '18A4A49C78' +
  '7F08040478' + '00447D4000' + '2040403D00' + '7F10284400' + '00417F4000' + '7C04780478' + '7C08040478' + '3844444438' +
  'FC18242418' + '18242418FC' + '7C08040408' + '4854545424' + '04043F4424' + '3C4040207C' + '1C2040201C' + '3C4030403C' +
  '4428102844' + '4C9090907C' + '4464544C44' + '0008364100' + '0000770000' + '0041360800' + '0201020402'
).match(/../g).map((h) => parseInt(h, 16));

export function createLcd(canvas) {
  let lines = ['', ''], bar = null;

  function draw() {
    const fit = fitCanvas(canvas);
    if (!fit) return;
    const { ctx, w, h } = fit;
    // 5 dots a character plus a gap; 8 rows a line plus a gap.
    const dot = Math.min((w - 20) / (COLS * 6 - 1), (h - 14) / (ROWS * 9 - 1));
    const x0 = (w - dot * (COLS * 6 - 1)) / 2, y0 = (h - dot * (ROWS * 9 - 1)) / 2, s = dot * 0.86;
    const plot = (lit) => {
      ctx.beginPath();
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const g = (lines[r].charCodeAt(c) || 32) - 32;
        for (let col = 0; col < 5; col++) for (let row = 0; row < 8; row++) {
          let on = (FONT[(g < 0 || g > 94 ? 31 : g) * 5 + col] >> row) & 1;
          if (bar !== null && r === 1) on = (c * 5 + col) < bar * COLS * 5 && row > 0 && row < 7;
          if (!!on === lit) ctx.rect(x0 + (c * 6 + col) * dot, y0 + (r * 9 + row) * dot, s, s);
        }
      }
      ctx.fill();
    };
    ctx.fillStyle = 'rgba(40,52,8,.07)'; plot(false);
    ctx.fillStyle = '#1c2606'; plot(true);
  }
  watchCanvas(canvas, draw);

  return {
    // barLevel (0..1) replaces the second line with a solid bar
    show(a, b = '', barLevel = null) {
      // Titles come in with accents and symbols the 1983 character ROM lacks.
      const clean = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/×/g, 'x').replace(/·/g, '-').slice(0, COLS);
      const next = [clean(a), clean(b)];
      if (next[0] === lines[0] && next[1] === lines[1] && barLevel === bar) return;
      lines = next; bar = barLevel;
      canvas.setAttribute('aria-label', `Display: ${a} ${b}`);
      draw();
    },
  };
}
