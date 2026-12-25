// OpenDX7 — FM Synthesizer (MIT License)
// Copyright (c) 2026 Keith Adler
// Data-entry fader: a labelled cell whose fill is its value. Drag sideways
// (Shift for fine), arrow keys when focused, wheel when focused, double-click
// for the default. Vertical swipes still scroll the page on a phone.

export function createParam(host, spec) {
  const { label, min = 0, max = 99, def = min, get, set, begin, format = String, center } = spec;
  const el = document.createElement('div');
  el.className = 'param' + (spec.tone ? ' ' + spec.tone : '');
  el.tabIndex = 0;
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-label', spec.aria || label);
  el.setAttribute('aria-valuemin', min);
  el.setAttribute('aria-valuemax', max);
  if (spec.title) el.title = spec.title;
  const fill = document.createElement('i'), name = document.createElement('span'), val = document.createElement('b');
  name.textContent = label;
  el.append(fill, name, val);
  host.append(el);

  let shown;
  function sync() {
    const v = get();
    const text = format(v);
    val.textContent = text;
    if (v === shown) return;
    shown = v;
    const at = (v - min) / (max - min), from = center === undefined ? 0 : (center - min) / (max - min);
    fill.style.left = Math.min(at, from) * 100 + '%';
    fill.style.width = Math.max(Math.abs(at - from) * 100, center === undefined ? 0 : 1) + '%';
    el.setAttribute('aria-valuenow', v);
    el.setAttribute('aria-valuetext', text);
  }
  function change(v) {
    v = Math.round(Math.max(min, Math.min(max, v)));
    if (v === get()) return;
    set(v);
    sync();
    spec.show?.(spec.aria || label, format(v), (v - min) / (max - min));
  }

  let drag = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    begin?.();
    drag = { x: e.clientX, v: get() };
    el.setPointerCapture(e.pointerId);
    spec.show?.(spec.aria || label, format(get()), (get() - min) / (max - min));
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const span = Math.max(110, el.clientWidth) * (e.shiftKey ? 6 : 1.2);
    drag.v += ((e.clientX - drag.x) / span) * (max - min);
    drag.v = Math.max(min, Math.min(max, drag.v));
    drag.x = e.clientX;
    change(drag.v);
  });
  const end = () => { drag = null; };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('dblclick', () => { begin?.(); change(def); });
  el.addEventListener('wheel', (e) => {
    if (document.activeElement !== el) return;
    e.preventDefault();
    begin?.(label);
    change(get() - Math.sign(e.deltaY));
  }, { passive: false });
  el.addEventListener('keydown', (e) => {
    const big = Math.max(1, Math.round((max - min) / 10));
    const to = {
      ArrowRight: get() + 1, ArrowUp: get() + 1, ArrowLeft: get() - 1, ArrowDown: get() - 1,
      PageUp: get() + big, PageDown: get() - big, Home: min, End: max,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault(); e.stopPropagation();
    begin?.(label);
    change(to);
  });
  sync();
  return sync;
}
