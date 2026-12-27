// 弹簧数据与手感求解。力的单位 gf，长度 mm。
export const SPRINGS = [];
for (const [wire, od] of [[0.3, 4], [0.4, 5], [0.5, 6]])
  for (const len of [10, 15, 20]) SPRINGS.push({ id: `${wire}x${od}x${len}`, wire, od, len });

const G = 70000;        // 304 不锈钢剪切模量 N/mm²
const GF = 101.97;      // N → gf

/** 估算: 市售压簧的节距约为 0.35×中径，两端各并 1 圈。 */
export function estimate(s) {
  const D = s.od - s.wire;
  const coils = s.len / (0.35 * D);
  const active = coils - 2;
  return { k: (G * s.wire ** 4) / (8 * D ** 3 * active) * GF, solid: (coils + 1) * s.wire };
}

export const spring = id => SPRINGS.find(s => s.id === id);

/** measured: { [id]: gf/mm } 实测刚度优先于估算值 */
export function springInfo(id, measured = {}) {
  const s = spring(id), e = estimate(s);
  return { ...s, solid: e.solid, k: measured[id] > 0 ? measured[id] : e.k, measured: measured[id] > 0 };
}

// 线性红轴的参考曲线: 初始 30gf, 2.0mm 触发 45gf, 4.0mm 触底约 60gf
export const redForce = x => 30 + 7.5 * x;

/**
 * 每键两根弹簧:
 *   R 回弹簧  始终受压，提供红轴式线性回弹，同时是电极 A
 *   C 触点簧  按下 act 毫米后才被压到，接通电路并缓冲触底，是电极 B
 */
export function solveFeel({ r, c, act = 2, travel = 3.5, target = 45, measured }) {
  const R = springInfo(r, measured), C = springInfo(c, measured);
  const maxPre = R.len - R.solid - travel - 0.8;
  const want = target / R.k - act;
  const preload = Math.max(0.6, Math.min(maxPre, want));
  const force = x => R.k * (preload + x) + C.k * Math.max(0, x - act);
  const over = travel - act;
  const warnings = [];
  if (maxPre < 0.6) warnings.push('回弹簧压缩余量不足');
  if (C.len - C.solid - over < 0.8) warnings.push('触点簧压缩余量不足');
  let err = 0, n = 0;
  for (let x = 0; x <= travel + 1e-6; x += 0.25) { err += (force(x) - redForce(x)) ** 2; n++; }
  const rms = Math.sqrt(err / n);
  return {
    R, C, act, travel, preload, force, warnings, rms,
    f0: force(0), fAct: force(act), fEnd: force(travel),
    match: Math.max(0, Math.round(100 - rms * 2)),
  };
}

/** 所有组合按与红轴的接近程度排序 */
export function rankFeel(opts) {
  const out = [];
  for (const a of SPRINGS) for (const b of SPRINGS) {
    const f = solveFeel({ ...opts, r: a.id, c: b.id });
    if (!f.warnings.length) out.push(f);
  }
  return out.sort((x, y) => x.rms - y.rms);
}

/** 可用的沉头螺丝。dk=头径 k=头高 pilot=PLA 自攻底孔 */
export const SCREWS = {
  M2: { d: 2, dk: 3.8, k: 1.2, pilot: 1.65, clear: 2.4, lens: [4, 5, 6, 8] },
  'M2.5': { d: 2.5, dk: 4.7, k: 1.5, pilot: 2.1, clear: 2.9, lens: [4, 5, 6, 8] },
  M3: { d: 3, dk: 5.5, k: 1.65, pilot: 2.6, clear: 3.4, lens: [4, 5] },
};
/** 不超过 max 的最长规格 */
export const pickScrew = (m, max) => {
  const l = SCREWS[m].lens.filter(x => x <= max + 1e-6);
  return l.length ? l[l.length - 1] : SCREWS[m].lens[0];
};
