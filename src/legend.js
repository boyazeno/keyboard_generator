import { bbox, mechCenter, runsToSet } from './model.js';
import { textPixels } from './glyphs.js';
import { autoLegend } from './keycodes.js';
/** 键帽图案的像素(画布绝对坐标)。只保留离键边 ≥2mm 的像素，避免碰到倒角。 */
export function keyPixels(key) {
  const b = bbox(key.runs);
  let px;
  if (key.pixels) px = key.pixels.map(([x, y]) => [x + b.x0, y + b.y0]);
  else {
    const t = textPixels(key.label || autoLegend(key.base), b.w - 4), c = mechCenter(key.runs) || [b.x0 + b.w / 2, b.y0 + b.h / 2];
    const ox = Math.min(Math.max(Math.round(c[0] - t.w / 2), b.x0 + 2), Math.max(b.x0 + 2, b.x1 - 2 - t.w)), oy = Math.round(c[1] - t.h / 2);
    px = t.px.map(([x, y]) => [x + ox, y + oy]);
  }
  const set = runsToSet(key.runs);
  const ok = (x, y) => set.has(y * 1024 + x);
  return px.filter(([x, y]) => [-1, 0, 1].every(dx => [-1, 0, 1].every(dy => ok(x + dx, y + dy))) && x > 0 && y > 0);
}
