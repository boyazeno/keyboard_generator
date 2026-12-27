// 按键测试面板: 布局图上点亮按下的键。
// 串口模式的数据来自小驱动(键盘实际发出的)，免驱动模式只能看浏览器收到的按键
import { esc } from './guide.js';
import { runsToSet, bbox } from './model.js';
import { keyPixels } from './legend.js';
import { fromEvent, keyName, baseOf, modsOf } from './keycodes.js';

/** 一个键码是否包含在当前按下的状态里 */
export function matches(code, s) {
  if (!code || code === 0x2000) return false;
  if (code >> 12 === 1) return s.Media === (code & 0xfff);
  const u = baseOf(code), m = modsOf(code) | (u >= 0xe0 ? 1 << (u & 7) : 0);
  return (s.Mods & m) === m && (u === 0 || u >= 0xe0 || s.Keys.includes(u));
}
/** 点亮哪些键。复制(Ctrl+C)与单独的 C 同时存在时，优先更具体的那个 */
export function litKeys(keys, s) {
  const hits = keys.flatMap(k => [k.base, k.fn].filter(c => matches(c, s)).map(c => ({ id: k.id, c })));
  const best = new Map(); // 普通键: 每个 usage 取修饰键最多的
  for (const { c } of hits) if (c >> 12 === 0) { const u = baseOf(c); best.set(u, Math.max(best.get(u) ?? 0, modsOf(c))); }
  // 修饰键可能是组合键带出来的，这时不点亮单独的修饰键
  let used = 0; for (const [u, m] of best) if (u && u < 0xe0) used |= m;
  return new Set(hits.filter(({ c }) => c >> 12 || (modsOf(c) === best.get(baseOf(c)) && !(baseOf(c) >= 0xe0 && (used >> (baseOf(c) & 7)) & 1))).map(h => h.id));
}
export const testable = k => [k.base, k.fn].some(c => c && c !== 0x2000);
/** 当前状态的文字，如 "左 Ctrl+C" */
export function snapName(s) {
  const o = []; for (let i = 0; i < 8; i++) if (s.Mods >> i & 1) o.push(keyName(0xe0 + i));
  return [...o, ...s.Keys.map(k => keyName(k)), ...(s.Media ? [keyName(0x1000 | s.Media)] : [])].join('+');
}
function outline(runs) {
  const set = runsToSet(runs), has = (x, y) => x >= 0 && y >= 0 && set.has(y * 1024 + x); let d = '';
  for (const v of set) { const x = v & 1023, y = v >> 10; if (!has(x, y - 1)) d += `M${x} ${y}h1`; if (!has(x, y + 1)) d += `M${x} ${y + 1}h1`; if (!has(x - 1, y)) d += `M${x} ${y}v1`; if (!has(x + 1, y)) d += `M${x + 1} ${y}v1`; }
  return d;
}
const board = P => {
  const b = P.keys.map(k => bbox(k.runs)), x0 = Math.min(...b.map(q => q.x0)) - 1, y0 = Math.min(...b.map(q => q.y0)) - 1, w = Math.max(...b.map(q => q.x1)) + 1 - x0, h = Math.max(...b.map(q => q.y1)) + 1 - y0;
  return `<svg viewBox="${x0} ${y0} ${w} ${h}" style="max-width:${Math.min(w * 4, 800)}px" shape-rendering="crispEdges" role="img" aria-label="键盘布局">${P.keys.map(k => `<g data-id="${esc(k.id)}" class="${testable(k) ? '' : 'mute'}"><title>${esc(keyName(k.base) + (k.fn ? ' / Fn: ' + keyName(k.fn) : ''))}</title><path class="b" d="${k.runs.map(([y, a, c]) => `M${a} ${y}H${c}v1H${a}z`).join('')}"/><path class="o" d="${outline(k.runs)}"/><path class="t" d="${keyPixels(k).map(([x, y]) => `M${x} ${y}h1v1h-1z`).join('')}"/></g>`).join('')}</svg>`;
};
const EMPTY = { Mods: 0, Keys: [], Media: 0 };
const WAIT = { connecting: '正在连接键盘…', waiting: '没有找到键盘，请插上 Nano', paused: '正在烧录，稍等…', wrong: '这个串口上还不是 KEEBKIT 键盘，请先烧录', error: '键盘连接断开，请看上面“安装小驱动”一节的提示' };

let stopOld = () => {};
export function mountTest(el, P) {
  stopOld();
  const viaDriver = P.link === 'serial' && location.hostname === '127.0.0.1' && location.protocol.startsWith('http');
  const total = P.keys.filter(testable), seen = new Set(), held = new Set(); let on = false, timer = 0, seq = -1, cur = EMPTY, hist = [];
  el.innerHTML = `<p>点“开始测试”，然后逐个按下键盘上的键。按住时变蓝，测过的键变黑。</p>
    <div class="acts"><button class="main" data-t="go">开始测试</button><span role="status"></span></div>
    <div class="ktest" tabindex="0" role="group" aria-label="按键测试区" hidden>${board(P)}<table>${viaDriver ? '<tr><th>键盘发出</th><td data-o="dev">—</td></tr>' : ''}<tr><th>系统收到</th><td data-o="sys">—</td></tr><tr><th>最近按下</th><td data-o="hist">—</td></tr></table><p class="note" data-o="tip"></p></div>`;
  const q = s => el.querySelector(s), box = q('.ktest'), go = q('[data-t=go]'), msg = t => { const m = q('[role=status]'); if (m.innerHTML !== t) m.innerHTML = t; }, out = (k, t) => { const o = q(`[data-o=${k}]`); if (o) o.textContent = t || (k === 'tip' ? '' : '—'); };
  const count = () => msg(`已测 ${seen.size} / ${total.length}${seen.size === total.length ? '，全部测到' : ''}`);
  const tip = extra => { out('tip', extra || (viaDriver && document.activeElement !== box ? '点一下上面的布局图，才能看到“系统收到”。' : `${P.keys.some(k => [k.base, k.fn].includes(0x2000)) ? 'Fn 键自己不发送按键，按住它再按其它键来测试。' : ''}${viaDriver ? '' : '这种连接方式分不清按键来自哪个键盘，测试时请只按新键盘。多媒体键可能被系统直接处理，不在这里显示。'}`)); };
  const show = s => { // 处理一次状态变化
    const lit = litKeys(P.keys, s), fresh = s.Keys.some(k => !cur.Keys.includes(k)) || (s.Media && s.Media !== cur.Media) || (s.Mods & ~cur.Mods);
    lit.forEach(i => seen.add(i));
    for (const g of box.querySelectorAll('g')) { g.classList.toggle('on', lit.has(g.dataset.id)); g.classList.toggle('ok', seen.has(g.dataset.id)); }
    if (fresh) { hist = [snapName(s), ...hist].slice(0, 8); out('hist', hist.join('  ')); }
    if (viaDriver) out('dev', snapName(s));
    tip(fresh && !lit.size ? '当前设计里没有这个键。如果改过键位，请重新烧录。' : ''); count(); cur = s;
  };
  const stop = () => { on = false; clearTimeout(timer); go.textContent = '重新测试'; go.disabled = false; for (const g of box.querySelectorAll('.on')) g.classList.remove('on'); };
  stopOld = stop;
  const call = async (p, body = {}) => { const r = await fetch('/api/driver/' + p, { method: 'POST', body: JSON.stringify(body) }), j = await r.json(); if (j.error) throw new Error(j.error); return j.data; };
  const poll = async () => {
    if (!on) return; if (!el.isConnected || el.closest('[hidden]')) return stop();
    try {
      const d = await call('test'); if (!on) return;
      if (d.Outdated) { msg('正在更新小驱动，如果弹出系统授权窗口，请输入密码…'); await call('update'); seq = -1; }
      else if (d.State === 'off') { stop(); return msg('<span class="bad">小驱动没有运行，请先在“安装小驱动”一节安装或启动。</span>'); }
      else {
        if (d.Log.length && d.Log.at(-1).Seq < seq) seq = -1; // 驱动重启过
        for (const s of d.Log) if (s.Seq > seq) { seq = s.Seq; show(s); }
        d.State === 'connected' ? count() : msg(WAIT[d.State] || '');
      }
    } catch (e) { stop(); return msg(`<span class="bad">${esc(e.message)}</span>`); }
    if (on) timer = setTimeout(poll, 80);
  };
  go.onclick = () => {
    if (on) { stop(); return; }
    on = true; seen.clear(); held.clear(); hist = []; seq = -1; cur = EMPTY; go.textContent = '停止测试'; box.hidden = false; out('hist'); out('dev'); out('sys');
    box.focus({ preventScroll: true }); box.scrollIntoView({ block: 'nearest' }); show(EMPTY); if (viaDriver) poll();
  };
  // 测试区获得焦点时接住所有按键，避免 Enter、Tab、F5 之类误操作页面
  const sys = () => { const s = { Mods: 0, Keys: [], Media: 0 }; for (const c of held) c >= 0xe0 ? s.Mods |= 1 << (c & 7) : s.Keys.push(c); return s; };
  box.addEventListener('keydown', e => {
    if (!on) return; e.preventDefault(); e.stopPropagation(); if (e.repeat) return;
    const k = fromEvent(e.code); if (!k) return out('sys', e.key); held.add(k.code); out('sys', snapName(sys())); if (!viaDriver) show(sys());
  });
  box.addEventListener('keyup', e => { if (!on) return; e.preventDefault(); e.stopPropagation(); const k = fromEvent(e.code); if (k) held.delete(k.code); out('sys', snapName(sys())); if (!viaDriver) show(sys()); });
  box.addEventListener('blur', () => { held.clear(); if (on) { out('sys'); if (!viaDriver) show(EMPTY); tip(); } });
  box.addEventListener('focus', () => { if (on) tip(); });
}
