// Izgara yerleşimi: saf fonksiyonlar, DOM'a dokunmaz.
import { COLS, MAX_H, CATALOG } from './schema.js';

const hit = (a, b) => a.id !== b.id && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Kutunun sığdığı ilk boş yer (yukarıdan aşağı, soldan sağa). */
export function findFree(widgets, { w, h }) {
  for (let y = 0; ; y++) for (let x = 0; x + w <= COLS; x++) {
    if (!widgets.some((o) => hit({ id: null, x, y, w, h }, o))) return { x, y };
  }
}

/** `id` kutusunu yeni konum/boyuta getirir, çakışanları aşağı iter. */
export function place(widgets, id, rect) {
  const next = widgets.map((w) => ({ ...w }));
  const me = next.find((w) => w.id === id);
  if (!me) return next;
  const [mw, mh] = CATALOG[me.type].min;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  me.w = clamp(rect.w ?? me.w, mw, COLS);
  me.h = clamp(rect.h ?? me.h, mh, MAX_H);
  me.x = clamp(rect.x ?? me.x, 0, COLS - me.w);
  me.y = Math.max(0, rect.y ?? me.y);
  const settled = [me];
  for (const w of next.filter((o) => o !== me).sort((a, b) => a.y - b.y || a.x - b.x)) {
    let block;
    while ((block = settled.find((s) => hit(w, s)))) w.y = block.y + block.h;
    settled.push(w);
  }
  return next;
}
export const rowsOf = (widgets) => widgets.reduce((m, w) => Math.max(m, w.y + w.h), 0);
