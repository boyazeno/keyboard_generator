import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { build, printPose, packCaps, stl, meshOf } from '../src/geometry.js';
import { PRESETS } from '../src/presets.js';
import { makeKey, defaultProject, setToRuns, runsToSet, rectRuns, projectProblems } from '../src/model.js';

const wild = () => {           // 异形键: L 形、孤岛、Nano 放空地
  const p = { ...defaultProject(), name: 'wild', w: 140, d: 90 };
  const L = makeKey(0, 0, 1, 1); L.runs = setToRuns(new Set([...runsToSet(rectRuns(60, 0, 20, 60)), ...runsToSet(rectRuns(60, 40, 53, 20))])); L.label = 'L';
  p.keys = [L, makeKey(81, 0, 32, 23, { label: 'A', lift: 3 }), makeKey(60, 65, 80, 25, { base: 0x2c, edge: 'sharp' }), makeKey(118, 5, 20, 47, { label: 'Z' })];
  p.deco = [[10, 70], [11, 71], [12, 70]];
  return p;
};
const ring = () => { const p = { ...defaultProject(), name: 'ring', w: 60, d: 60 }; for (let i = 0; i < 9; i++) if (i !== 4) p.keys.push(makeKey(i % 3 * 20, (i / 3 | 0) * 20, 20, 20)); return p; };
const hard = () => { const p = PRESETS.numpad.make(); p.feel = { ...p.feel, auto: false, r: '0.5x6x15', c: '0.5x6x10' }; return p; };
const low = () => { const p = PRESETS.macro.make(); p.feel = { ...p.feel, auto: false, r: '0.4x5x10', c: '0.3x4x10' }; return p; };
const cases = { macro: PRESETS.macro.make, numpad: PRESETS.numpad.make, compact: PRESETS.compact.make, wild, ring, hard, low };
const only = process.env.CASE;

for (const [name, mk] of Object.entries(cases)) if (!only || only.split(',').includes(name)) test(name, async () => {
  const p = mk(); assert.deepEqual(projectProblems(p), []);
  const wasm = await Module(); wasm.setup();
  const t0 = performance.now(), r = await build(p, wasm), Z = r.stack;
  console.log(name, Math.round(performance.now() - t0) + 'ms', 'H', Z.capTop.toFixed(1), 'strip', r.layout.strip, r.layout.bay.dir, 'posts', r.layout.posts.length, r.warnings);
  const by = k => r.parts.filter(q => q.kind === k), U = k => wasm.Manifold.union(by(k).map(q => q.solid));
  for (const q of r.parts) {
    assert.equal(q.pieces, 1, q.name + ' 应为单一实体, 实为 ' + q.pieces);
    const b = printPose(q).boundingBox().max;
    assert.ok(b[0] <= p.print.bed && b[1] <= p.print.bed, `${q.name} 超床 ${b}`);
  }
  const vol = (a, b) => a.intersect(b).volume();
  const shell = U('shell'), plate = U('plate'), lid = U('lid'), caps = by('cap');
  assert.ok(vol(shell, plate) < 1, 'shell∩plate ' + vol(shell, plate)); assert.ok(vol(plate, lid) < 1, 'plate∩lid ' + vol(plate, lid)); assert.ok(vol(shell, lid) < 1, 'shell∩lid');
  const rest = wasm.Manifold.union(caps.map(c => c.solid));
  let sum = 0; for (const c of caps) sum += c.solid.volume();
  assert.ok(Math.abs(sum - rest.volume()) < 1, '键帽互相干涉');
  for (const [dz, what] of [[0, '静止'], [-Z.t / 2, '半程'], [-Z.t + 0.02, '触底']]) {
    const c = rest.translate([0, 0, dz]);
    assert.ok(vol(c, plate) < 1, `${what} 键帽∩底板 ${vol(c, plate)}`); assert.ok(vol(c, shell) < 1, `${what} 键帽∩上壳 ${vol(c, shell)}`);
  }
  assert.ok(vol(rest.translate([0, 0, -Z.t - 0.2]), plate) > 1, '触底限位应接触');
  // Nano 实体(元件面朝下: USB 和焊点在下，排针和背面电容在上) 不得与任何零件干涉
  const B = r.layout.bay, cx = (B.x0 + B.x1) / 2, cy = (B.y0 + B.y1) / 2, l = p.nano.len, zl = Z.ledge;
  const nb = (u0, u1, v0, v1, z0, z1) => { const c = (x0, y0, x1, y1) => wasm.Manifold.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0]).mirror([0, 1, 0]);
    return B.dir === 'left' ? c(B.x0 + u0, cy + v0, B.x0 + u1, cy + v1) : B.dir === 'right' ? c(B.x1 - u1, cy + v0, B.x1 - u0, cy + v1) : c(cx + v0, B.y0 + u0, cx + v1, B.y0 + u1); };
  const nano = wasm.Manifold.union([nb(0.3, 0.3 + l, -9, 9, zl + 0.02, zl + 1.6), nb(-1, 8, -4.5, 4.5, zl - 3.2, zl), nb(3, l - 2, -5.9, 5.9, zl + 1.6, zl + 4.6), nb(9, l - 3, -5.9, 5.9, zl - 3.5, zl),
    ...[-1, 1].flatMap(s => { const v = [6.35, 8.9].map(q => q * s).sort((a, b) => a - b); return [nb(2.9, l - 2.3, ...v, zl - 1.8, zl), nb(2.9, l - 2.3, ...v, zl + 1.6, zl + (Z.headerOk ? 12.9 : 4.1))]; })]);
  // 四颗压板螺丝: 头要压到板边，但不能碰到排针座
  const hd = [[1.75, 1], [1.75, -1], [l - 0.8, 1], [l - 0.8, -1]].map(([u, s]) => nb(u - 0.01, u + 0.01, s * 10.4 - 0.01, s * 10.4 + 0.01, zl + 1.6, zl + 2.8)).map(m => { const b = m.boundingBox(); return wasm.Manifold.cylinder(1.2, 1, 1.9, 32).translate([(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, zl + 1.6]); });
  for (const h of hd) { assert.ok(vol(h, nano) < 0.02, '压板螺丝碰到排针座 ' + vol(h, nano)); assert.ok(vol(h.translate([0, 0, -1.1]), nano) > 0.1, '压板螺丝压不到板边'); assert.ok(vol(h, shell) < 0.05, '压板螺丝碰到上壳'); }
  // 每个引脚焊盘从底面都看得到、烙铁伸得进去
  for (let i = 0; i < 15; i++) for (const s of [-1, 1]) { const u = 0.3 + l / 2 + (i - 7) * 2.54, v = s * 7.62; assert.ok(vol(nb(u - 1, u + 1, v - 1, v + 1, 0, zl), plate) < 0.01, `引脚 ${i} 被底板挡住`); }
  // 弹簧能放进孔里，晃到最外侧仍压在 M3 螺丝头(半径 2.75)上，两根之间留有间距
  for (const T of [Z.R, Z.C]) { const od = (T === Z.R ? Z.feel.R : Z.feel.C).od; assert.ok(T.r * 2 >= od + 0.9); assert.ok(T.x - od / 2 + (T.r - 0.2 - od / 2) <= 2.75 - 0.5, '弹簧压不到螺丝头'); assert.ok(T.x + T.r <= 7.41); }
  assert.ok(Z.R.x + Z.C.x - Z.R.r - Z.C.r >= 0.99, '两孔间壁太薄'); assert.ok(Z.R.x + Z.C.x - (Z.feel.R.od + Z.feel.C.od) / 2 >= 1.89, '弹簧间距太近');
  // USB 插头(含 11×7 胶壳)能从外面插进来；键盘线出口不能和 Nano 或 USB 开口重叠
  assert.ok(vol(nb(-2.6, 0, -5.5, 5.5, zl - 5.5, zl + 1.5), shell) < 0.05, 'USB 开口没对准'); assert.ok(shell.boundingBox().max[2] - 2 >= zl + 1.6);
  for (const [z0, z1, hit] of [[-5.55, -5.45, 0], [2.25, 2.35, 0], [-5.75, -5.65, 1], [2.45, 2.55, 1]]) assert.equal(vol(nb(-2, -1, -2, 2, zl + z0, zl + z1), shell) > 0.2, !!hit, 'USB 开口应与 Type-C 口(板下 0–3.2)同心');
  const cb = wasm.Manifold.cylinder(7, 2.2, 2.2, 24).rotate([90, 0, 0]).translate([r.layout.cable.x, -r.layout.outer.y0, Z.plateTop + 4]);
  assert.ok(vol(cb, shell) < 0.5 && vol(cb, nano) < 0.05 && vol(cb, plate) < 0.5 && vol(cb, rest) < 0.05, '键盘线出口被挡'); if (B.dir === 'back') assert.ok(Math.abs(r.layout.cable.x - cx) >= 6.5 + 2.4 + 1, '键盘线出口与 USB 开口相连');
  for (const [n, s] of [['plate', plate], ['shell', shell], ['caps', rest], ['lid', lid]]) assert.ok(vol(nano, s) < 0.5, `Nano∩${n} ${vol(nano, s)}`);
  assert.ok(stl([meshOf(printPose(by('plate')[0]))]).length > 1000);
  assert.ok(packCaps(caps, p.print.bed).length >= 1);
});
