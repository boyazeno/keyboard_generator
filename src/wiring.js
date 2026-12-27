import { mechCenter } from './model.js';
// 引脚号 0-13 = D0-D13, 14-19 = A0-A5。D2/D4 给 USB，D0/D1 留给烧录串口。
export const pinName = p => p < 14 ? 'D' + p : 'A' + (p - 14);
const DIRECT = [3, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19];   // 15 个，不含带 LED 的 D13

/** 返回 {mode, rows, cols, keys:[{id, idx, row, col, x, y}]}; idx 即固件里的键序号 */
export function assignWiring(project) {
  const pts = project.keys.map(k => { const c = mechCenter(k.runs) || [0, 0]; return { id: k.id, x: c[0], y: c[1] }; });
  pts.sort((a, b) => a.y - b.y || a.x - b.x);
  if (pts.length <= DIRECT.length) {
    return { mode: 'direct', rows: [], cols: DIRECT.slice(0, pts.length), keys: pts.map((p, i) => ({ ...p, idx: i, row: 0, col: i })) };
  }
  // 物理行聚类；每行按左右分成 h 段，尽量让电气行列与实际排布一致，走线短
  const lines = [];
  for (const p of pts) { const l = lines[lines.length - 1]; if (l && p.y - l[0].y <= 8) l.push(p); else lines.push([p]); }
  lines.forEach(l => l.sort((a, b) => a.x - b.x));
  let nr = 0, nc = 0, keys = null;
  for (let h = 1; h <= 4 && !keys; h++) {
    nr = lines.length * h; nc = Math.max(...lines.map(l => Math.ceil(l.length / h)));
    if (nr <= 8 && nc <= 8) keys = lines.flatMap((l, y) => { const s = Math.ceil(l.length / h); return l.map((p, i) => ({ ...p, row: y + lines.length * Math.floor(i / s), col: i % s })); });
  }
  if (!keys) {      // 不规则布局: 依次填满
    nc = Math.max(4, Math.ceil(pts.length / 8)); nr = Math.ceil(pts.length / nc);
    if (nc > 8) throw new Error('按键太多');
    keys = lines.flat().map((p, i) => ({ ...p, row: Math.floor(i / nc), col: i % nc }));
  }
  keys.forEach(k => { k.idx = k.row * 8 + k.col; });
  const rows = [13, 12, 11, 10, 9, 8, 7, 6].slice(0, nr), cols = [14, 15, 16, 17, 18, 19, 3, 5].slice(0, nc);   // D13 有 LED，只做驱动脚
  return { mode: 'matrix', rows, cols, keys };
}

export function buildConfig(project, w = assignWiring(project)) {
  const base = Array(64).fill(0), fn = Array(64).fill(0);
  for (const k of w.keys) { const s = project.keys.find(q => q.id === k.id); base[k.idx] = s.base; fn[k.idx] = s.fn; }
  return { mode: w.mode === 'matrix' ? 1 : 0, nkeys: w.keys.length, rows: w.rows, cols: w.cols, debounce: 5, base, fn, link: project.link === 'serial' ? 1 : 0 };
}
