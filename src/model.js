// 项目数据模型。画布坐标: 1 格 = 1mm, 原点左上, y 向下(朝使用者)。
export const MIN_KEY = 20;
export const LIMITS = { minW: 40, maxW: 400, minD: 20, maxD: 200, maxKeys: 64 };

let seq = 1;
export const newId = () => 'k' + (seq++).toString(36) + Math.random().toString(36).slice(2, 5);

export const defaultProject = () => ({
  version: 1, name: 'my-keyboard', link: 'vusb', w: 80, d: 80, keys: [], deco: [], actions: [],
  caseColor: '#e9e6df',
  feel: { auto: true, r: '0.3x4x20', c: '0.3x4x20', act: 2, travel: 3.5, target: 45, measured: {} },
  print: { bed: 220, clearance: 0.25 },
  nano: { place: 'auto', len: 43.3 },
});

export const makeKey = (x, y, w, h, extra = {}) => ({
  id: newId(), runs: rectRuns(x, y, w, h), label: '', pixels: null, color: '#f7f5f0', ink: '#3a3a38',
  lift: 0, edge: 'soft', base: 0, fn: 0, ...extra,
});

/* ---- 形状: runs = [[y, x0, x1), ...] ---- */
export const rectRuns = (x, y, w, h) => Array.from({ length: h }, (_, i) => [y + i, x, x + w]);

export function runsToSet(runs) {
  const s = new Set();
  for (const [y, a, b] of runs) for (let x = a; x < b; x++) s.add(y * 1024 + x);
  return s;
}
export function setToRuns(set) {
  const a = [...set].sort((p, q) => p - q), out = [];
  for (const v of a) {
    const y = v >> 10, x = v & 1023, l = out[out.length - 1];
    if (l && l[0] === y && l[2] === x) l[2]++; else out.push([y, x, x + 1]);
  }
  return out;
}
export function bbox(runs) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [y, a, b] of runs) { x0 = Math.min(x0, a); x1 = Math.max(x1, b); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}
export function connected(set) {
  if (!set.size) return false;
  const start = set.values().next().value, seen = new Set([start]), q = [start];
  while (q.length) {
    const v = q.pop();
    for (const n of [v - 1, v + 1, v - 1024, v + 1024]) if (set.has(n) && !seen.has(n)) { seen.add(n); q.push(n); }
  }
  return seen.size === set.size;
}
/** 所有能完整放进形状的 n×n 方块左上角 */
export function squares(set, n) {
  const dp = new Map(), out = [];
  for (const v of [...set].sort((a, b) => b - a)) {   // 从右下往左上
    const m = Math.min(dp.get(v + 1) || 0, dp.get(v + 1024) || 0, dp.get(v + 1025) || 0) + 1;
    dp.set(v, m);
    if (m >= n) out.push([v & 1023, v >> 10]);
  }
  return out;
}
/** 轴芯(20×20)所在位置: 取最接近形状重心的一个 */
export function mechCenter(runs) {
  const set = runsToSet(runs), sq = squares(set, MIN_KEY);
  if (!sq.length) return null;
  let sx = 0, sy = 0;
  for (const v of set) { sx += (v & 1023) + 0.5; sy += (v >> 10) + 0.5; }
  sx /= set.size; sy /= set.size;
  let best = null, bd = 1e9;
  for (const [x, y] of sq) { const d = (x + 10 - sx) ** 2 + (y + 10 - sy) ** 2; if (d < bd - 1e-9) { bd = d; best = [x + 10, y + 10]; } }
  return best;
}
/** 大键的辅助导向柱位置(每个占 9×9) */
export function guidePosts(runs, mech) {
  const set = runsToSet(runs), b = bbox(runs), G = 9;
  if (Math.max(b.x1 - mech[0], mech[0] - b.x0, b.y1 - mech[1], mech[1] - b.y0) <= 18) return [];
  const c = squares(set, G).map(([x, y]) => [x + G / 2, y + G / 2])
    .filter(([x, y]) => Math.abs(x - mech[0]) >= 14.5 || Math.abs(y - mech[1]) >= 14.5);
  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]), out = [];
  // 贪心取最远点，同分时靠近键的中线
  while (out.length < 4) {
    let best = null, bs = 0;
    for (const p of c) {
      const s = Math.min(dist(p, mech), ...out.map(q => dist(p, q))) - 1.5 * Math.min(Math.abs(p[0] - mech[0]), Math.abs(p[1] - mech[1]));
      if (s > bs) { bs = s; best = p; }
    }
    if (!best || bs < 13) break;
    out.push(best);
  }
  return out;
}

export function keyProblem(key, project) {
  const set = runsToSet(key.runs);
  if (!set.size) return '按键是空的';
  if (!connected(set)) return '按键被切成了不相连的几块';
  if (!mechCenter(key.runs)) return '放不下 20×20 的轴芯方块';
  const b = bbox(key.runs);
  if (project && (b.x0 < 0 || b.y0 < 0 || b.x1 > project.w || b.y1 > project.d)) return '超出键盘范围';
  return null;
}
export function ownerMap(project) {
  const m = new Map();
  for (const k of project.keys) for (const [y, a, b] of k.runs) for (let x = a; x < b; x++) m.set(y * 1024 + x, k.id);
  return m;
}
export function projectProblems(p) {
  const out = [];
  if (!p.keys.length) out.push({ msg: '还没有按键' });
  if (p.keys.length > LIMITS.maxKeys) out.push({ msg: `按键超过 ${LIMITS.maxKeys} 个，Nano 引脚不够` });
  p.keys.forEach((k, i) => { const e = keyProblem(k, p); if (e) out.push({ id: k.id, msg: `第 ${i + 1} 键: ${e}` }); });
  let cells = 0;
  for (const k of p.keys) for (const [, a, b] of k.runs) cells += b - a;
  if (ownerMap(p).size !== cells) out.push({ msg: '有按键互相重叠' });
  return out;
}

/** 读入外部 JSON: 只取已知字段并检查类型 */
export function loadProject(o) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.keys)) throw new Error('不是 KEEBKIT 项目文件');
  const d = defaultProject(), int = (v, a, b, f) => Number.isFinite(+v) ? Math.min(b, Math.max(a, Math.round(+v))) : f;
  const num = (v, a, b, f) => Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : f;
  const col = (v, f) => /^#[0-9a-f]{6}$/i.test(v) ? v : f;
  const p = {
    ...d, name: String(o.name || d.name).slice(0, 40),
    w: int(o.w, LIMITS.minW, LIMITS.maxW, d.w), d: int(o.d, LIMITS.minD, LIMITS.maxD, d.d),
    caseColor: col(o.caseColor, d.caseColor), link: o.link === 'serial' ? 'serial' : 'vusb',
  };
  const f = o.feel || {}, ids = SP_IDS;
  p.feel = {
    auto: f.auto !== false, r: ids.includes(f.r) ? f.r : d.feel.r, c: ids.includes(f.c) ? f.c : d.feel.c,
    act: num(f.act, 1.2, 2.5, 2), travel: num(f.travel, 3, 4, 3.5), target: num(f.target, 25, 90, 45), measured: {},
  };
  for (const id of ids) if (+f.measured?.[id] > 0) p.feel.measured[id] = +f.measured[id];
  p.print = { bed: int(o.print?.bed, 120, 500, 220), clearance: num(o.print?.clearance, 0.1, 0.5, 0.25) };
  p.nano = { place: ['auto', 'strip'].includes(o.nano?.place) ? o.nano.place : 'auto', len: num(o.nano?.len, 42, 46, 43.3) };
  const pix = a => Array.isArray(a) ? a.filter(q => Array.isArray(q) && q.length === 2 && q.every(Number.isInteger)).map(q => [q[0], q[1]]) : null;
  p.deco = pix(o.deco) || [];
  for (const a of Array.isArray(o.actions) ? o.actions : []) {
    if (!a || !Number.isInteger(a.slot) || a.slot < 0 || a.slot > 31 || p.actions.some(q => q.slot === a.slot)) continue;
    p.actions.push({ slot: a.slot, name: String(a.name || '动作 ' + (a.slot + 1)).slice(0, 24), script: String(a.script || '').slice(0, 4000) });
  }
  p.keys = o.keys.slice(0, LIMITS.maxKeys).map(k => ({
    ...makeKey(0, 0, 1, 1), label: String(k.label || '').slice(0, 12), pixels: pix(k.pixels),
    color: col(k.color, '#f7f5f0'), ink: col(k.ink, '#3a3a38'), lift: num(k.lift, 0, 8, 0), edge: k.edge === 'sharp' ? 'sharp' : 'soft',
    base: int(k.base, 0, 0x2fff, 0), fn: int(k.fn, 0, 0x2fff, 0),
    runs: setToRuns(runsToSet((Array.isArray(k.runs) ? k.runs : []).filter(r => Array.isArray(r) && r.every(Number.isInteger) && r[0] >= 0 && r[1] >= 0 && r[0] < p.d && r[2] <= p.w))),
  })).filter(k => k.runs.length);
  return p;
}
const SP_IDS = ['0.3x4', '0.4x5', '0.5x6'].flatMap(a => [10, 15, 20].map(l => `${a}x${l}`));
