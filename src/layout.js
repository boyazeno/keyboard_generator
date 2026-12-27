// 纯计算: 高度叠层、外壳/Nano 仓/螺丝柱/支撑的平面位置。坐标同画布(y 向下)。
import { runsToSet, mechCenter, guidePosts, squares } from './model.js';
import { solveFeel, rankFeel, SCREWS, pickScrew } from './springs.js';

export const BORDER = 8, WALL = 2.4, FIT = 0.25;
export const LID_T = 2, GAP = 3, PLATE_T = 3.6;
export const T_HALF = 8.2;            // 轴芯塔半宽
export const BOSS_Y = 5.6, WEB = 1.6; // 防脱螺丝
const BAY_W = 25, STRIP = 26;

export function resolveFeel(project) {
  const f = project.feel, o = { act: f.act, travel: f.travel, target: f.target, measured: f.measured };
  if (f.auto) { const best = rankFeel(o)[0]; if (best) return best; }
  return solveFeel({ ...o, r: f.r, c: f.c });
}

export function stack(project, feel = resolveFeel(project)) {
  const t = feel.travel, plateBot = LID_T + GAP, plateTop = plateBot + PLATE_T;
  const hR = feel.R.len - feel.preload, hC = feel.C.len + feel.act;
  const zH = plateTop + Math.max(hR, hC);               // 键帽螺丝头平面(静止)
  const seatR = zH - hR, seatC = zH - hC;
  const towerTop = zH - 0.8 - t;                        // 触底硬限位
  const shellTop = Math.max(zH + 5.6 - 6, plateTop + 13.3);
  const capTop = Math.max(zH + 5.6, shellTop + t + 1);
  const ledge = plateTop + Math.min(11.5, shellTop - 2 - plateTop - 6.1);
  const webBot = plateBot + t + 0.2, webTop = webBot + WEB;
  const skirtBot = Math.max(plateTop + t + 0.4, towerTop - 10);
  // 弹簧孔半径 r(比弹簧大 0.9–1.5mm，抵消 PLA 缩孔)、孔心到键中心 x: 再远弹簧就压不到中央的 M3 螺丝头了
  const well = od => (od === 6 ? { r: 3.45, x: 3.95 } : od === 5 ? { r: 3, x: 3.7 } : { r: 2.75, x: 3.5 });
  const term = (s, seat) => {
    const m = s.od === 6 ? 'M3' : 'M2.5';
    return { m, len: pickScrew(m, seat - plateBot + 0.6), ...well(s.od), seat, off: s.od === 6 ? 0.5 : 0 };
  };
  const bossBot = webTop + t + 0.3;
  return {
    feel, t, plateBot, plateTop, zH, seatR, seatC, towerTop, shellTop, capTop, webBot, webTop, skirtBot, bossBot,
    pilotDepth: webBot + 8 - bossBot,
    R: term(feel.R, seatR), C: term(feel.C, seatC),
    // Nano 元件面朝下: 尽量架高给下方的焊线留空间，上方至少留 6.1 (板厚 1.6 + 背面电容)
    ledge, headerOk: shellTop - 2 - ledge - 1.6 >= 11.4,
  };
}

const hit = (r, x, y, m) => x > r.x0 - m && x < r.x1 + m && y > r.y0 - m && y < r.y1 + m;

export function layout(project) {
  const { w: W, d: D } = project, warnings = [];
  const mechs = project.keys.map(k => {
    const c = mechCenter(k.runs);
    return { id: k.id, x: c[0], y: c[1], guides: guidePosts(k.runs, c) };
  });
  const occ = new Set();
  for (const k of project.keys) for (const v of runsToSet(k.runs)) occ.add(v);
  const free = (x0, y0, x1, y1) => {
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(D, y1); y++)
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(W, x1); x++) if (occ.has(y * 1024 + x)) return false;
    return true;
  };
  // ---- Nano 仓: 先找空地，没有就在后侧加一条 ----
  const L = project.nano.len + 3.2, inner = -BORDER + WALL + FIT, xr = W - inner;
  let bay = null, strip = 0;
  if (project.nano.place === 'auto') {
    for (let x = 0; !bay && x + BAY_W <= W; x++) if (free(x - 1, 0, x + BAY_W + 1, inner + L + 1) && inner + L <= D) bay = { dir: 'back', x0: x, x1: x + BAY_W, y0: inner, y1: inner + L };
    for (let y = 0; !bay && y + BAY_W <= D; y++) {
      if (inner + L <= W && free(0, y - 1, inner + L + 1, y + BAY_W + 1)) bay = { dir: 'left', x0: inner, x1: inner + L, y0: y, y1: y + BAY_W };
      else if (inner + L <= W && free(xr - L - 1, y - 1, W, y + BAY_W + 1)) bay = { dir: 'right', x0: xr - L, x1: xr, y0: y, y1: y + BAY_W };
    }
  }
  if (!bay) { strip = STRIP; bay = { dir: 'left', x0: inner, x1: inner + L, y0: -STRIP, y1: -STRIP + BAY_W }; }
  const outer = { x0: -BORDER, y0: -BORDER - strip, x1: W + BORDER, y1: D + BORDER };
  const cable = { x: (bay.x0 + bay.x1) / 2, y: outer.y0 };
  if (bay.dir !== 'back' && !strip) cable.x = bay.dir === 'left' ? Math.min(W / 2, 20) : Math.max(W / 2, W - 20);

  // ---- 周边螺丝柱(底板→上壳) 与底盖柱(底盖→底板) 交错 ----
  const I = 5.1, posts = [], lids = [], okPt = (x, y) => !hit(bay, x, y, 3.4) && !(y < outer.y0 + 8 && Math.abs(x - cable.x) < 6.5);
  const a = { x: outer.x0 + I, y: outer.y0 + I }, b = { x: outer.x1 - I, y: outer.y1 - I };
  if (bay.dir === 'back') {   // Nano 的 USB 口占了仓中间的后壁，键盘线出口移到旁边，并避开后排螺丝
    const n = Math.max(1, Math.ceil((b.x - a.x) / 60)), c = cable.x, ok = [];
    for (let x = 0; x <= W; x += 0.5) if (Math.abs(x - c) >= 15.2 && Array.from({ length: 2 * n + 1 }, (_, i) => a.x + (b.x - a.x) * i / (2 * n)).every(s => Math.abs(x - s) >= 6.5)) ok.push(x);
    cable.x = ok.sort((p, q) => Math.abs(p - c) - Math.abs(q - c))[0] ?? (c < W / 2 ? c + 15.2 : c - 15.2);
  }
  const edge = (p, q) => {
    const len = Math.hypot(q.x - p.x, q.y - p.y), n = Math.max(1, Math.ceil(len / 60));
    for (let i = 0; i < n; i++) {
      const at = f => [p.x + (q.x - p.x) * f, p.y + (q.y - p.y) * f];
      const [x, y] = at(i / n), [u, v] = at((i + 0.5) / n);
      if (okPt(x, y)) posts.push([x, y]);
      if (okPt(u, v)) lids.push([u, v]);
    }
  };
  edge(a, { x: b.x, y: a.y }); edge({ x: b.x, y: a.y }, b); edge(b, { x: a.x, y: b.y }); edge({ x: a.x, y: b.y }, a);

  // ---- 面板连通块: 悬空的孤岛补螺丝柱，太小的去掉 ----
  const K = (x, y) => (y + 100) * 1024 + x + 100, cover = new Map(), islands = [];
  // 以 2×2 方块为单位做连通，保证连接处至少 2mm 宽
  const cell = (x, y) => x >= outer.x0 && x < outer.x1 && y >= outer.y0 && y < outer.y1 && !(x >= 0 && y >= 0 && x < W && y < D && occ.has(y * 1024 + x));
  const isCover = (x, y) => cell(x, y) && cell(x + 1, y) && cell(x, y + 1) && cell(x + 1, y + 1);
  const flood = (sx, sy, tag) => {
    const q = [[sx, sy]], cells = []; cover.set(K(sx, sy), tag);
    while (q.length) {
      const [x, y] = q.pop(); cells.push([x, y]);
      for (const [u, v] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (isCover(u, v) && !cover.has(K(u, v))) { cover.set(K(u, v), tag); q.push([u, v]); }
    }
    return cells;
  };
  flood(outer.x0, outer.y0, 0);
  const freeCells = new Set(), drop = [];
  for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) if (!occ.has(y * 1024 + x)) {
    freeCells.add(y * 1024 + x);
    if (isCover(x, y) && !cover.has(K(x, y))) islands.push(flood(x, y, islands.length + 1));
  }
  const spots = squares(freeCells, 7).map(([x, y]) => [x + 3.5, y + 3.5]).filter(([x, y]) => okPt(x, y));
  const near = (x, y, list) => Math.min(1e9, ...list.map(p => Math.hypot(p[0] - x, p[1] - y)));
  islands.forEach((cells, i) => {
    const s = spots.filter(([x, y]) => cover.get(K(Math.floor(x), Math.floor(y))) === i + 1);
    if (s.length) posts.push(s[s.length >> 1]);
    else { for (const [x, y] of cells) drop.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]); if (cells.length > 8) warnings.push(`一小块被按键包围的面板 (约 ${cells.length}mm²) 放不下固定柱，已省略`); }
  });
  for (const [x, y] of spots) if (near(x, y, posts) > 45) posts.push([x, y]);

  // ---- 底盖上的小支撑柱，防止底板中部下沉 ----
  const pillars = [];
  for (let y = 4; y < D - 3; y += 2) for (let x = 4; x < W - 3; x += 2) {
    if (hit(bay, x, y, 2) || near(x, y, [...posts, ...lids]) < 7) continue;
    if (mechs.some(m => Math.abs(m.x - x) < T_HALF + 1.8 && Math.abs(m.y - y) < T_HALF + 1.8)) continue;
    if (near(x, y, [...posts, ...lids, ...pillars]) > 34) pillars.push([x, y]);
  }
  return { mechs, bay, strip, outer, cable, posts, lids, pillars, drop, warnings, occ };
}
export { SCREWS };
