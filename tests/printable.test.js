import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { build, printPose, meshOf } from '../src/geometry.js';
import { PRESETS } from '../src/presets.js';
import { makeKey, defaultProject } from '../src/model.js';
// 打印姿态下: 网格水密；离床的水平朝下面只能是短桥接(到支撑边 ≤ 7mm)
for (const n of ['numpad', 'full64']) test('水密与悬垂 ' + n, async () => {
  let p; if (n === 'full64') { p = { ...defaultProject(), w: 320, d: 80 }; for (let i = 0; i < 64; i++) p.keys.push(makeKey(i % 16 * 20, (i >> 4) * 20, 20, 20, { base: 4 + i % 26 })); } else p = PRESETS[n].make();
  const w = await Module(); w.setup(); const t = performance.now(), r = await build(p, w); console.log(n, Math.round(performance.now() - t) + 'ms', r.parts.length, r.warnings);
  const seen = new Set();
  for (const q of r.parts) {
    const s = printPose(q), { pos, tri } = meshOf(s), e = new Map();
    for (let i = 0; i < tri.length; i += 3) for (let j = 0; j < 3; j++) { const a = tri[i + j], b = tri[i + (j + 1) % 3]; const k = a < b ? a + '_' + b : b + '_' + a; e.set(k, (e.get(k) || 0) + (a < b ? 1 : -1)); }
    assert.ok([...e.values()].every(v => v === 0), q.name + ' 不水密');
    if (seen.has(q.kind) && q.kind === 'cap') continue; seen.add(q.kind);
    let worst = 0, wz = 0; const h = s.boundingBox().max[2];      // 逐层: 本层超出下层 d mm 仍有面积 → 跨度约 2d
    for (let z = 0.3; z < h; z += 0.2) {
      const over = s.slice(z).subtract(s.slice(z - 0.2)); if (over.isEmpty() || over.area() < 1) continue;
      const below = s.slice(z - 0.2); let d = 0; for (const x of [0.6, 1.5, 3.5, 7]) { if (over.subtract(below.offset(x, 'Miter')).area() > 0.2) d = x; else break; }
      if (d > worst) { worst = d; wz = z; }
    }
    console.log(' ', q.name, '最大悬空半宽 >', worst, '@z', wz.toFixed(1));
    assert.ok(worst < 7, `${q.name} z=${wz} 有大面积悬空`);
  }
});
