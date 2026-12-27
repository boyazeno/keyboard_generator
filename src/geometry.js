import { layout, stack, WALL, FIT, LID_T, GAP, T_HALF, BOSS_Y } from './layout.js';
import { SCREWS } from './springs.js';
import { keyPixels } from './legend.js';
import { smallText } from './glyphs.js';
import { assignWiring } from './wiring.js';
import { makeKey, setToRuns } from './model.js';

const tick = () => new Promise(r => setTimeout(r, 0));

/** wasm: 已 setup() 的 manifold 模块。返回 { parts, layout, stack, warnings } */
export async function build(project, wasm, progress = () => {}) {
  const { Manifold: M, CrossSection: C } = wasm;
  const L = layout(project), Z = stack(project), cl = project.print.clearance, warnings = [...L.warnings, ...Z.feel.warnings];
  const box = (x0, y0, x1, y1, z0, z1) => M.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0]);
  const cyl = (x, y, r, z0, z1, r2 = r) => M.cylinder(z1 - z0, r, r2, 32).translate([x, y, z0]);
  const ext = (cs, z0, z1) => cs.extrude(z1 - z0).translate([0, 0, z0]);
  const rect = (x0, y0, x1, y1) => C.square([x1 - x0, y1 - y0]).translate([x0, y0]);
  const rrect = (x0, y0, x1, y1, r) => rect(x0 + r, y0 + r, x1 - r, y1 - r).offset(r, 'Round', 2, 48);
  const union = a => a.length ? M.union(a) : M.cube([0, 0, 0]);
  const cells = runs => {       // 合并同宽的行，减少多边形
    const rs = [];
    for (const [y, a, b] of runs) { const l = rs.findLast(r => r.a === a && r.b === b && r.y1 === y); if (l) l.y1++; else rs.push({ a, b, y0: y, y1: y + 1 }); }
    return C.union(rs.map(r => rect(r.a, r.y0, r.b, r.y1)));
  };
  const pixCS = (px, s = 1) => C.union(px.map(([x, y]) => rect(x * s, y * s, (x + 1) * s, (y + 1) * s)));
  const pixels = (px, z0, z1) => ext(pixCS(px).offset(0.02, 'Miter'), z0, z1);   // +0.02 让对角像素相连，避免非流形边

  /* ================= 键帽(含轴芯) ================= */
  const plug = lift => {        // 以轴芯为原点
    const under = Z.capTop - 1.6 + lift, hi = under + 0.4;
    const ir = T_HALF + cl, or = ir + 1.2, rR = Z.R.r, rC = Z.C.r, bx = Math.max(Z.R.x + rR, Z.C.x + rC) + 0.9, by = Math.max(rR, rC) + 0.8;
    const sock = C.hull([C.circle(rR - 0.2, 32).translate([-Z.R.x, 0]), C.circle(rC - 0.2, 32).translate([Z.C.x, 0])]);
    const add = [
      ext(rrect(-or, -or, or, or, 1).subtract(rrect(-ir, -ir, ir, ir, 0.6)), Z.skirtBot, hi),
      box(-Math.min(bx, ir + 0.1), -by, Math.min(bx, ir + 0.1), by, Z.zH - 0.8, hi),
    ];
    for (const s of [-1, 1]) {
      add.push(cyl(0, s * BOSS_Y, 2.2, Z.bossBot, hi));
      add.push(s > 0 ? box(-1.2, BOSS_Y, 1.2, ir + 0.3, Z.bossBot, hi) : box(-1.2, -ir - 0.3, 1.2, -BOSS_Y, Z.bossBot, hi));
    }
    const s3 = SCREWS.M3;
    const cut = [
      ext(sock, Z.zH - 1, Z.zH),
      cyl(0, 0, 2.6, Z.zH - 0.01, Z.zH + 1.3, s3.pilot / 2), cyl(0, 0, s3.pilot / 2, Z.zH, Z.zH + 4.2),
      ...[-1, 1].map(s => cyl(0, s * BOSS_Y, SCREWS.M2.pilot / 2, Z.bossBot - 0.1, Z.bossBot + Z.pilotDepth)),
    ];
    return { add: union(add), cut: union(cut) };
  };
  const plugs = new Map(), getPlug = l => plugs.get(l) || (plugs.set(l, plug(l)), plugs.get(l));

  const makeCap = (key, m) => {
    const top = Z.capTop + key.lift, under = top - 1.6, src = cells(key.runs);
    const out = src.offset(-0.35 - 1.5, 'Miter').offset(1.5, 'Round', 2, 32).simplify(0.005);
    const n = key.edge === 'sharp' ? 2 : 5, h = 0.2, p = getPlug(key.lift);
    const add = [ext(out, under, top - n * h)];
    for (let i = 0; i < n; i++) add.push(ext(out.offset(-(i + 1) * h, 'Miter'), top - (n - i) * h - 0.001, top - (n - i - 1) * h));
    add.push(ext(out.subtract(out.offset(-1.2, 'Miter')), Math.max(Z.skirtBot, Z.shellTop - 3), under + 0.4));
    add.push(p.add.translate([m.x, m.y, 0]));
    const cut = [p.cut.translate([m.x, m.y, 0])];
    for (const [x, y] of m.guides) {
      const o = 2.3 + cl + 1.2, i = 2.3 + cl;
      add.push(box(x - o, y - o, x + o, y + o, Z.skirtBot, under + 0.4));
      cut.push(box(x - i, y - i, x + i, y + i, Z.skirtBot - 1, Z.towerTop + Z.t + 0.4));
    }
    const px = keyPixels(key);
    if (px.length) cut.push(pixels(px, top - 0.6, top + 1));
    return union(add).intersect(ext(out, 0, top + 1)).subtract(union(cut));
  };

  /* ================= 底板上的轴座 ================= */
  const mechAdd = ext(rrect(-T_HALF, -T_HALF, T_HALF, T_HALF, 1), Z.plateBot, Z.towerTop);
  const mechCut = (() => {
    const c = [];
    for (const [T, s] of [[Z.R, -1], [Z.C, 1]]) {
      const S = SCREWS[T.m], x = s * T.x, sx = x + s * T.off, pr = S.pilot / 2, cr = S.dk / 2 - 0.15;
      c.push(cyl(x, 0, T.r, T.seat, Z.towerTop + 1));
      c.push(cyl(sx, 0, pr, T.seat - (cr - pr), T.seat + 0.01, cr), cyl(sx, 0, pr, Z.plateBot - 1, T.seat));
      c.push(cyl(sx + s * (pr + 0.35), 0, 0.65, Z.plateBot - 1, T.seat + 0.01));      // 穿线槽
    }
    for (const s of [-1, 1]) {
      const y = s * BOSS_Y, r = 2.6;
      c.push(cyl(0, y, r, Z.webTop, Z.towerTop + 1), s > 0 ? box(-r, y, r, T_HALF + 1, Z.webTop, Z.towerTop + 1) : box(-r, -T_HALF - 1, r, y, Z.webTop, Z.towerTop + 1));
      c.push(cyl(0, y, r, Z.plateBot - 1, Z.webBot), cyl(0, y, 2.1, Z.webBot - 0.01, Z.webBot + 0.8, 1.3), cyl(0, y, 1.3, Z.webBot, Z.webTop + 0.1));
    }
    return union(c);
  })();
  const numberCut = (n, x, y) => {      // 底面编号，从背面看是正的
    const px = smallText(String(n)), s = 0.6;
    const w = px.w * s;
    return ext(pixCS(px.px, s).mirror([1, 0]).translate([x + 3.9 + w, y + 4.6]), Z.plateBot - 1, Z.plateBot + 0.4);
  };

  const USB_H = 3.2;      // Type-C 母座高度
  /* ================= 底板 ================= */
  await progress('底板与轴座', 0.1); await tick();
  const O = L.outer, ins = WALL + FIT, m25 = SCREWS['M2.5'];
  const wiring = assignWiring(project), order = new Map(wiring.keys.map((k, i) => [k.id, i + 1]));
  const plateCS = rrect(O.x0 + ins, O.y0 + ins, O.x1 - ins, O.y1 - ins, 6 - ins);
  const add = [ext(plateCS, Z.plateBot, Z.plateTop)], cut = [];
  for (const m of L.mechs) {
    add.push(mechAdd.translate([m.x, m.y, 0])); cut.push(mechCut.translate([m.x, m.y, 0]), numberCut(order.get(m.id), m.x, m.y));
    for (const [x, y] of m.guides) add.push(box(x - 2.3, y - 2.3, x + 2.3, y + 2.3, Z.plateBot, Z.towerTop));
  }
  for (const [x, y] of L.posts) cut.push(cyl(x, y, m25.clear / 2, 0, 20), cyl(x, y, m25.dk / 2 + 0.2, Z.plateBot - 0.01, Z.plateBot + 1.3, m25.clear / 2));
  for (const [x, y] of L.lids) cut.push(cyl(x, y, m25.pilot / 2, 0, 20));
  // Nano 托架(元件面和 USB 口朝下，背面朝上): u=离 USB 端外壁距离, v=横向
  const B = L.bay, bc = [(B.x0 + B.x1) / 2, (B.y0 + B.y1) / 2];
  const bayBox = (u0, u1, v0, v1, z0, z1) => B.dir === 'left' ? box(B.x0 + u0, bc[1] + v0, B.x0 + u1, bc[1] + v1, z0, z1)
    : B.dir === 'right' ? box(B.x1 - u1, bc[1] + v0, B.x1 - u0, bc[1] + v1, z0, z1) : box(bc[0] + v0, B.y0 + u0, bc[0] + v1, B.y0 + u1, z0, z1);
  const bayPt = (u, v) => B.dir === 'left' ? [B.x0 + u, bc[1] + v] : B.dir === 'right' ? [B.x1 - u, bc[1] + v] : [bc[0] + v, B.y0 + u];
  const nl = project.nano.len, zl = Z.ledge;
  for (const s of [-1, 1]) for (const [u0, u1, us] of [[0.3, 4.4, 1.75], [nl - 3.6, nl + 2.4, nl - 0.8]]) {
    const v = s > 0 ? [6, 12.3] : [-12.3, -6];
    add.push(bayBox(u0, u1, ...v, Z.plateBot, zl + 1.4));
    const [x, y] = bayPt(us, s * 10.4);      // 螺丝头要避开朝上的排针座
    cut.push(cyl(x, y, SCREWS.M2.pilot / 2, zl - 5, zl + 3));
  }
  cut.push(bayBox(0, nl + 0.6, -9.2, 9.2, zl, zl + 5));                                    // PCB 槽
  for (const s of [-1, 1]) cut.push(bayBox(2.6, nl - 2, s > 0 ? 5 : -9.2, s > 0 ? 9.2 : -5, Z.plateTop, zl + 1));   // 让开排针焊点
  cut.push(bayBox(2.6, nl - 2, -9.2, 9.2, 0, Z.plateTop + 1), bayBox(4.6, nl - 3.8, -10.5, 10.5, 0, Z.plateTop + 1));   // 走线窗: 从底面能看到并焊到全部引脚
  const plate = union(add).subtract(union(cut));

  /* ================= 上壳 ================= */
  await progress('上壳', 0.35); await tick();
  const st = Z.shellTop, outerCS = rrect(O.x0, O.y0, O.x1, O.y1, 6);
  const body = M.hull([ext(outerCS, 0, st - 1), ext(outerCS.offset(-1, 'Round', 2, 48), st - 1, st)]);
  const innerCS = rrect(O.x0 + WALL, O.y0 + WALL, O.x1 - WALL, O.y1 - WALL, 6 - WALL);
  let shell = body.subtract(ext(innerCS, -1, st - 2));
  const all = setToRuns(L.occ);
  let open = all.length ? cells(all).offset(-1.25, 'Miter').offset(1.35, 'Round', 2, 32) : null;
  if (open) {
    const keep = outerCS.subtract(open).offset(-0.6, 'Miter').offset(0.6, 'Miter');      // 去掉 <1.2mm 的细条
    open = innerCS.subtract(keep);
    if (L.drop.length) open = open.add(cells(setToRuns(new Set(L.drop.map(([x, y]) => y * 1024 + x)))).offset(0.2, 'Miter'));
    shell = shell.subtract(ext(open, st - 3, st + 1));
  }
  shell = shell.add(union(L.posts.map(([x, y]) => cyl(x, y, 2.8, Z.plateTop, st - 1.5))));
  const sc = L.posts.map(([x, y]) => cyl(x, y, m25.pilot / 2, Z.plateTop - 1, Z.plateTop + 6));
  const pz = zl - USB_H / 2;                                                                // 口贴着板子朝下的一面，开口与它同心
  sc.push(bayBox(-4, 0.5, -6.5, 6.5, pz - 4, Math.min(pz + 4, st - 1.2)));                 // Nano USB 口
  sc.push(M.cylinder(8, 2.4, 2.4, 32).rotate([90, 0, 0]).translate([L.cable.x, O.y0 + 5, Z.plateTop + 4]));   // 键盘线出口
  const deco = project.deco.filter(([x, y]) => x >= 0 && y >= 0 && x < project.w && y < project.d && [-1, 0, 1].every(a => [-1, 0, 1].every(b => !L.occ.has((y + b) * 1024 + x + a))));
  if (deco.length) sc.push(pixels(deco, st - 0.6, st + 1));
  shell = shell.subtract(union(sc));

  /* ================= 底盖 ================= */
  await progress('底盖', 0.5); await tick();
  let lid = union([ext(plateCS, 0, LID_T), ...L.lids.map(([x, y]) => cyl(x, y, 3, 0, LID_T + GAP)), ...L.pillars.map(([x, y]) => cyl(x, y, 1.6, 0, LID_T + GAP - 0.1))]).intersect(ext(plateCS, 0, 9))
    .subtract(union(L.lids.flatMap(([x, y]) => [cyl(x, y, m25.clear / 2, -1, 9), cyl(x, y, m25.dk / 2 + 0.2, -0.01, 1.3, m25.clear / 2)])));

  /* ================= 键帽 ================= */
  const parts = [], caps = [];
  for (let i = 0; i < project.keys.length; i++) {
    const k = project.keys[i], m = L.mechs[i];
    caps.push({ kind: 'cap', name: `cap_${String(order.get(k.id)).padStart(2, '0')}`, no: order.get(k.id), keyId: k.id, color: k.color, solid: makeCap(k, m) });
    if (i % 8 === 7) { await progress(`键帽 ${i + 1}/${project.keys.length}`, 0.5 + 0.35 * i / project.keys.length); await tick(); }
  }

  /* ================= 超出打印床时分块，三层接缝错开 ================= */
  await progress('分块与校验', 0.9); await tick();
  const bed = project.print.bed - 4, W = O.x1 - O.x0;
  if (O.y1 - O.y0 > bed) warnings.push(`深度 ${Math.round(O.y1 - O.y0)}mm 超过打印床 ${project.print.bed}mm，请在切片软件里旋转或换大床`);
  const n = W > bed ? Math.ceil(W / (bed - 34)) : 1;
  const nominal = off => Array.from({ length: n - 1 }, (_, i) => O.x0 + W * (i + 1) / n + off);
  const straight = (x, pts, r) => { for (let d = 0; d < 14; d += 0.5) for (const s of [1, -1]) if (pts.every(p => Math.abs(p[0] - x - s * d) > r)) return x + s * d; return x; };
  const splitX = (solid, xs) => {
    const out = []; let rest = solid;
    for (const x of xs) { const [hi, lo] = rest.splitByPlane([1, 0, 0], x); out.push(lo.trimByPlane([-1, 0, 0], -(x - 0.05))); rest = hi.trimByPlane([1, 0, 0], x + 0.05); }
    return [...out, rest];
  };
  const seamPath = x0 => {     // 底板接缝绕开轴座和螺丝: 网格最短路
    const R = 26, w = R * 2 + 1, y0 = Math.floor(O.y0), h = Math.ceil(O.y1) - y0, bad = new Uint8Array(w * h), bx = Math.round(x0) - R;
    const mark = (cx, cy, r) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.abs(bx + x - cx) < r && Math.abs(y0 + y + 0.5 - cy) < r + 0.5) bad[y * w + x] = 1; };
    L.mechs.forEach(m => { mark(m.x, m.y, T_HALF + 0.4); m.guides.forEach(g => mark(g[0], g[1], 2.8)); });
    [...L.posts, ...L.lids].forEach(p => mark(p[0], p[1], 3.6));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (bx + x > B.x0 - 1 && bx + x < B.x1 + 1 && y0 + y > B.y0 - 1 && y0 + y < B.y1 + 1) bad[y * w + x] = 1;
    const dist = new Float64Array(w * h).fill(1e9), prev = new Int32Array(w * h).fill(-1), done = new Uint8Array(w * h), buckets = [];
    const push = (i, d) => { const k = Math.round(d); (buckets[k] ||= []).push(i); };
    for (let x = 0; x < w; x++) { dist[x] = Math.abs(x - R) + bad[x] * 400; push(x, dist[x]); }
    let end = -1;
    for (let b = 0; b < buckets.length && end < 0; b++) for (const i of buckets[b] || []) {
      if (done[i]) continue; done[i] = 1;
      const y = (i / w) | 0, x = i % w;
      if (y === h - 1) { end = i; break; }
      for (const j of [i + w, x ? i - 1 : -1, x < w - 1 ? i + 1 : -1]) if (j >= 0 && !done[j]) { const d = dist[i] + 1 + bad[j] * 400; if (d < dist[j]) { dist[j] = d; prev[j] = i; push(j, d); } }
    }
    const cutX = new Array(h); let hits = 0;
    for (let i = end; i >= 0; i = prev[i]) { cutX[(i / w) | 0] ??= bx + i % w; hits += bad[i]; }
    if (hits) warnings.push('底板分块接缝穿过了轴座，建议调整布局或换更大的打印床');
    return C.union(cutX.map((x, i) => rect(O.x0 - 5, y0 + i - 0.001, x, y0 + i + 1.001)));
  };
  let plates = [plate], S = [shell], D = [lid];
  if (n > 1) {
    plates = []; let rest = plate;
    for (const x of nominal(17)) {
      const left = seamPath(x);
      plates.push(rest.intersect(ext(left.offset(-0.05, 'Miter'), -1, 60)));
      rest = rest.subtract(ext(left.offset(0.05, 'Miter'), -1, 60));
    }
    plates.push(rest);
    const avoid = [...L.posts, [L.cable.x, 0], ...(B.dir === 'back' ? [[bc[0] - 5, 0], [bc[0] + 5, 0]] : [])];
    S = splitX(shell, nominal(-17).map(x => straight(x, avoid, 4)));
    D = splitX(lid, nominal(-17).map(x => straight(x, [...L.lids, ...L.pillars], 4)));
  }
  const tag = (a, i) => a.length > 1 ? `_${i + 1}` : '';
  // 被按键包围的孤岛面板是独立零件，用自己的螺丝柱固定
  S = S.flatMap(s => s.decompose().filter(d => d.volume() > 5)).sort((a, b) => b.volume() - a.volume());
  S.forEach((s, i) => parts.push({ kind: 'shell', name: 'shell' + tag(S, i), color: project.caseColor, solid: s }));
  plates.forEach((s, i) => parts.push({ kind: 'plate', name: 'plate' + tag(plates, i), color: '#8d8b86', solid: s }));
  D.forEach((s, i) => parts.push({ kind: 'lid', name: 'lid' + tag(D, i), color: project.caseColor, solid: s }));
  parts.push(...caps);

  /* 试打件: 一个 20×20 的轴座 + 键帽，先验证公差和手感 */
  const tk = makeKey(0, 0, 20, 20, { label: 'OK' });
  parts.push({ kind: 'test', name: 'test_base', color: '#8d8b86', solid: ext(rrect(0, 0, 20, 20, 2), Z.plateBot, Z.plateTop).add(mechAdd.translate([10, 10, 0])).subtract(mechCut.translate([10, 10, 0])) });
  parts.push({ kind: 'test', name: 'test_cap', flip: true, color: tk.color, solid: makeCap(tk, { x: 10, y: 10, guides: [] }) });

  for (const p of parts) {
    if (p.solid.isEmpty() || p.solid.status() !== 'NoError') throw new Error(`${p.name} 几何生成失败: ${p.solid.status()}`);
    // 布尔运算可能留下 <0.5mm³ 的碎屑，清掉
    const ds = p.solid.decompose(), good = ds.filter(d => d.volume() > 0.5);
    if (good.length !== ds.length) p.solid = M.union(good);
    p.pieces = good.length;
    p.flip ??= p.kind === 'shell' || p.kind === 'cap';
    p.solid = p.solid.mirror([0, 1, 0]);          // 画布(y 向下) → 右手系
  }
  await progress('完成', 1);
  return { parts, layout: L, stack: Z, wiring, warnings, M };
}

/** 打印姿态: 上壳/键帽 顶面朝下，其余直立；落到 z=0 */
export function printPose(p) {
  const s = p.flip ? p.solid.rotate([180, 0, 0]) : p.solid, b = s.boundingBox();
  return s.translate([-b.min[0], -b.min[1], -b.min[2]]);
}

/** 同色键帽排到打印床上 */
export function packCaps(caps, bed) {
  const out = [], byColor = new Map();
  for (const c of caps) { const s = printPose(c); (byColor.get(c.color) || byColor.set(c.color, []).get(c.color)).push({ s, b: s.boundingBox().max }); }
  let ci = 0;
  for (const [color, list] of byColor) {
    ci++;
    list.sort((a, b) => b.b[1] - a.b[1]);
    let plate = [], x = 0, y = 0, rowH = 0, pi = 1;
    const G = 4, B = bed - 10, flush = () => { if (plate.length) out.push({ name: `caps_color${ci}_${color.slice(1)}_p${pi++}`, color, items: plate }); plate = []; x = y = rowH = 0; };
    for (const it of list) {
      const [w, d] = it.b;
      if (x && x + w > B) { x = 0; y += rowH + G; rowH = 0; }
      if (y && y + d > B) flush();
      plate.push(it.s.translate([x, y, 0])); x += w + G; rowH = Math.max(rowH, d);
    }
    flush();
  }
  return out;
}

export function meshOf(solid) {
  const m = solid.getMesh();
  let pos = m.vertProperties;
  if (m.numProp !== 3) { pos = new Float32Array(m.numVert * 3); for (let i = 0; i < m.numVert; i++) for (let j = 0; j < 3; j++) pos[i * 3 + j] = m.vertProperties[i * m.numProp + j]; }
  return { pos, tri: m.triVerts };
}
export function stl(meshes, title = 'KEEBKIT') {
  const n = meshes.reduce((a, m) => a + m.tri.length / 3, 0), buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
  [...title].slice(0, 79).forEach((c, i) => dv.setUint8(i, c.charCodeAt(0) & 127));
  dv.setUint32(80, n, true);
  let o = 84;
  for (const { pos, tri } of meshes) for (let i = 0; i < tri.length; i += 3) {
    const p = [0, 1, 2].map(j => [0, 1, 2].map(a => pos[tri[i + j] * 3 + a]));
    const u = p[1].map((v, a) => v - p[0][a]), w = p[2].map((v, a) => v - p[0][a]);
    const N = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...N) || 1;
    for (const v of [...N.map(q => q / l), ...p.flat()]) { dv.setFloat32(o, v, true); o += 4; }
    o += 2;
  }
  return new Uint8Array(buf);
}
