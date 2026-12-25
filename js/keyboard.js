// OpenDX7 — FM Synthesizer (MIT License)
// Copyright (c) 2026 Keith Adler
// On-screen keyboard. Every finger is tracked on its own, notes glide as a
// finger slides, and striking nearer the front edge plays harder.

const BLACK = new Set([1, 3, 6, 8, 10]);

export function createKeyboard(host, { on, off }) {
  let low = 36, high = 96, keys = new Map(), labels = {};
  const fingers = new Map(); // pointerId → note

  function build() {
    const width = host.clientWidth;
    if (!width) return;
    // As many whole octaves as fit with keys a finger can hit.
    const minKey = width < 700 ? 34 : 24;
    const octaves = Math.max(1, Math.min(5, Math.floor((width / minKey - 1) / 7)));
    const base = [60, 48, 48, 36, 36][octaves - 1] + shift * 12;
    if (keys.size && base === low && high === base + octaves * 12) return;
    low = base; high = base + octaves * 12;
    const lit = [...keys].filter(([, k]) => k.classList.contains('on')).map(([n]) => n);
    keys = new Map();
    host.replaceChildren();
    const whites = octaves * 7 + 1, w = 100 / whites;
    let x = 0;
    for (let n = low; n <= high; n++) {
      const k = document.createElement('div'), black = BLACK.has(n % 12);
      k.className = black ? 'key black' : 'key';
      k.dataset.note = n;
      k.style.width = (black ? w * 0.6 : w) + '%';
      k.style.left = (black ? x - w * 0.3 : x) + '%';
      if (!black) x += w;
      const cap = document.createElement('span');
      k.append(cap);
      keys.set(n, k);
      host.append(k);
    }
    drawLabels();
    lit.forEach((n) => setNote(1, n));
  }
  function drawLabels() {
    for (const [n, k] of keys) {
      k.firstChild.textContent = labels[n] || (n % 12 === 0 ? 'C' + (n / 12 - 1) : '');
      k.classList.toggle('mapped', !!labels[n]);
    }
  }

  let shift = 0;
  const hit = (e) => {
    const k = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.key');
    if (!k || !host.contains(k)) return null;
    const r = k.getBoundingClientRect();
    const depth = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    return { note: +k.dataset.note, velocity: Math.round(45 + depth * 80) };
  };
  const release = (id) => {
    const n = fingers.get(id);
    fingers.delete(id);
    if (n !== undefined && n !== null && ![...fingers.values()].includes(n)) off(n);
  };
  host.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    const h = hit(e);
    if (!h) return;
    host.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, h.note);
    on(h.note, h.velocity);
  });
  host.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) return;
    const h = hit(e), was = fingers.get(e.pointerId);
    if ((h ? h.note : null) === was) return;
    release(e.pointerId);
    fingers.set(e.pointerId, h ? h.note : null);
    if (h) on(h.note, h.velocity);
  });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    host.addEventListener(t, (e) => release(e.pointerId));
  }
  host.addEventListener('contextmenu', (e) => e.preventDefault());

  function setNote(state, note) { keys.get(note)?.classList.toggle('on', !!state); }
  new ResizeObserver(build).observe(host);
  build();

  return {
    setNote,
    clear() { fingers.clear(); for (const k of keys.values()) k.classList.remove('on'); },
    setLabels(map) { labels = map; drawLabels(); },
    // Only matters where the whole range does not fit on screen.
    shift(by) { shift = Math.max(-2, Math.min(2, shift + by)); build(); },
  };
}
