import { PRESETS } from './presets.js';
import { LIMITS, MIN_KEY, makeKey, rectRuns, runsToSet, setToRuns, bbox, ownerMap, keyProblem, projectProblems, loadProject, newId, mechCenter } from './model.js';
import { KEYCODES, MODS, keyName, baseOf, modsOf, fromEvent, autoLegend, CUSTOM } from './keycodes.js';
import { ICONS, textPixels } from './glyphs.js';
import { keyPixels } from './legend.js';
import { layout, stack, resolveFeel } from './layout.js';
import { SPRINGS, estimate, rankFeel, redForce } from './springs.js';
import { build } from './geometry.js';
import { kernel } from './kernel.js';
import { bom, esc } from './guide.js';
import { makeKit, firmwareBin } from './kit.js';
import { flash, webSerial } from './flash.js';
import { createView } from './view3d.js';
import { keepAlive } from './alive.js';
import { mountDriver, grantSerial } from './driver.js';
import { mountTest } from './keytest.js';
import { TEMPLATES, syncNames, actionOf, newAction, actionEditor, actionState, enableAction, confirmActions } from './actions.js';

const $ = s => document.querySelector(s), clone = o => JSON.parse(JSON.stringify(o));
const COLORS = ['#f4f5f3', '#cfd4d1', '#8f9895', '#3b3d42', '#e8613c', '#e9b93a', '#5f8f7a', '#4a6fa5'];
let P = PRESETS.macro.make(), sel = new Set(), tool = 'select', view = 'draw', drag = null, hover = null, snap = true, layer = 'base', capturing = false;
let undo = [], redo = [], last = '', built = null, builtFor = '', building = null, L = null, probs = [], v3 = null, S = 6;
try { const s = localStorage.getItem('keebkit'); if (s) P = loadProject(JSON.parse(s)); } catch { /* 存档损坏则用默认 */ }
last = JSON.stringify(P);

/* ---------- 状态 ---------- */
const selected = () => P.keys.filter(k => sel.has(k.id));
function commit(quiet) { // quiet: 只存档，不重画面板(正在编辑文本框时用)
  const s = JSON.stringify(P); if (s === last) return quiet ? undefined : refresh();
  undo.push(last); if (undo.length > 100) undo.shift(); redo = []; last = s;
  try { localStorage.setItem('keebkit', s); } catch { /* 隐私模式 */ }
  if (quiet) { $('#undo').disabled = false; $('#redo').disabled = true; syncNames(P); } else refresh();
}
function restore(from, to) { if (!from.length) return; to.push(last); last = from.pop(); P = JSON.parse(last); try { localStorage.setItem('keebkit', last); } catch { /**/ } sel = new Set([...sel].filter(i => P.keys.some(k => k.id === i))); refresh(); }
function refresh() {
  syncNames(P); probs = projectProblems(P); L = null;
  if (!probs.length || (P.keys.length && !P.keys.some(k => keyProblem(k, P)))) try { L = layout(P); } catch { L = null; }
  $('#undo').disabled = !undo.length; $('#redo').disabled = !redo.length;
  fit(); side(); if (view === 'feel') feelPage(); if (view === 'make') makePage(); if (view === 'view3d') show3d();
}
function status(t) { const p = probs[0]; $('#status').innerHTML = p ? `<b>${esc(p.msg)}</b>` : esc(t ?? `${P.keys.length} 键 · ${L ? `外形 ${L.outer.x1 - L.outer.x0}×${L.outer.y1 - L.outer.y0}×${Math.round(stack(P).capTop)} mm` : ''}`); }

/* ---------- 画布 ---------- */
const cv = $('#cv'), cx = cv.getContext('2d');
const view0 = () => L ? L.outer : { x0: -8, y0: -8, x1: P.w + 8, y1: P.d + 8 };
function fit() {
  const o = view0(), st = $('#stage'), w = o.x1 - o.x0, h = o.y1 - o.y0;
  S = Math.max(3, Math.min(14, Math.floor(Math.min((st.clientWidth - 34) / w, (st.clientHeight - 34) / h)))) || 5;
  cv.width = w * S; cv.height = h * S; paint();
}
function paint() {
  const o = view0(), R = (x, y, w, h, c) => { cx.fillStyle = c; cx.fillRect((x - o.x0) * S, (y - o.y0) * S, w * S, h * S); };
  const line = (x0, y0, x1, y1, c, w = 1) => { cx.fillStyle = c; const a = (x0 - o.x0) * S, b = (y0 - o.y0) * S; cx.fillRect(a, b, Math.max(w, (x1 - x0) * S), Math.max(w, (y1 - y0) * S)); };
  cx.clearRect(0, 0, cv.width, cv.height);
  R(o.x0 + 2, o.y0, o.x1 - o.x0 - 4, o.y1 - o.y0, P.caseColor); R(o.x0, o.y0 + 2, o.x1 - o.x0, o.y1 - o.y0 - 4, P.caseColor); R(o.x0 + 1, o.y0 + 1, o.x1 - o.x0 - 2, o.y1 - o.y0 - 2, P.caseColor);
  if (S >= 5) for (let i = 0; i <= P.w; i++) line(i, 0, i, P.d, 'rgba(27,31,30,.06)'); if (S >= 5) for (let i = 0; i <= P.d; i++) line(0, i, P.w, i, 'rgba(27,31,30,.06)');
  for (let i = 0; i <= P.w; i += 10) line(i, 0, i, P.d, i % 20 ? 'rgba(27,31,30,.1)' : 'rgba(27,31,30,.24)'); for (let i = 0; i <= P.d; i += 10) line(0, i, P.w, i, i % 20 ? 'rgba(27,31,30,.1)' : 'rgba(27,31,30,.24)');
  if (L) {
    const b = L.bay; R(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0, 'rgba(27,31,30,.13)'); cx.fillStyle = '#1b1f1e';
    for (const [x, y] of textPixels('NANO', 17).px) R(Math.round((b.x0 + b.x1) / 2) - 7 + x, Math.round((b.y0 + b.y1) / 2) - 2 + y, 1, 1, 'rgba(27,31,30,.55)');
    if (b.dir === 'left') R(o.x0, (b.y0 + b.y1) / 2 - 5, 2, 10, '#1b1f1e'); else if (b.dir === 'right') R(o.x1 - 2, (b.y0 + b.y1) / 2 - 5, 2, 10, '#1b1f1e'); else R((b.x0 + b.x1) / 2 - 5, o.y0, 10, 2, '#1b1f1e');
  }
  for (const [x, y] of P.deco) R(x, y, 1, 1, 'rgba(27,31,30,.7)');
  for (const k of P.keys) drawKey(k, drag?.kind === 'move' && sel.has(k.id) ? drag.dx : 0, drag?.kind === 'move' && sel.has(k.id) ? drag.dy : 0);
  if (drag?.rect) { const r = drag.rect, ok = drag.ok; cx.fillStyle = ok ? 'rgba(47,93,255,.25)' : 'rgba(194,58,23,.3)'; cx.fillRect((r.x - o.x0) * S, (r.y - o.y0) * S, r.w * S, r.h * S); cx.strokeStyle = ok ? '#2f5dff' : '#c23a17'; cx.lineWidth = 2; cx.strokeRect((r.x - o.x0) * S, (r.y - o.y0) * S, r.w * S, r.h * S); }
  else if (hover && tool !== 'select') R(hover.x, hover.y, 1, 1, '#2f5dff');
  function drawKey(k, dx, dy) {
    const set = runsToSet(k.runs), bad = keyProblem(k, P), edges = [], G = 0.35;
    for (const [y, a, b] of k.runs) R(a + dx, y + dy, b - a, 1, k.color);
    for (const v of set) { const x = v & 1023, y = v >> 10; if (!set.has(v - 1024)) edges.push([x, y, 1, G]); if (!set.has(v + 1024)) edges.push([x, y + 1 - G, 1, G]); if (!set.has(v - 1) || !x) edges.push([x, y, G, 1]); if (!set.has(v + 1)) edges.push([x + 1 - G, y, G, 1]); }
    const s = sel.has(k.id), c = bad ? '#c23a17' : s ? '#2f5dff' : 'rgba(27,31,30,.8)';
    for (const [x, y, w, h] of edges) R(x + dx, y + dy, s || bad ? Math.max(w, .5) : w, s || bad ? Math.max(h, .5) : h, c);
    for (const [x, y] of keyPixels(k)) R(x + dx, y + dy, 1, 1, k.ink);
  }
}
const TOOLS = [['select', '选择', 'V'], ['new', '框选新键', 'N'], ['add', '扩展', 'B'], ['cut', '裁剪', 'E'], ['deco', '外壳图案', 'P']];
const HINT = { select: '点选按键，拖动移动；空白处拖动可框选多个', new: '拖出一个矩形新建按键，单击则放一个 20×20', add: '先选中一个按键，再拖框或单击，以 1mm 为单位扩展面积', cut: '先选中一个按键，再拖框或单击裁掉面积', deco: '在没有按键的外壳面板上点画，再次点击擦除' };
function toolbar() {
  $('#tools').innerHTML = TOOLS.map(([id, n, k]) => `<button data-tool="${id}" aria-pressed="${tool === id}">${n}<kbd>${k}</kbd></button>`).join('') + `<i></i><button id="snap" aria-pressed="${snap}" title="拖动时吸附到其它按键和画布边缘">吸附</button>`;
}
function setTool(t) { tool = t; toolbar(); cv.style.cursor = t === 'select' ? 'default' : 'crosshair'; status(HINT[t]); paint(); }
const cell = e => { const r = cv.getBoundingClientRect(), o = view0(); return { x: Math.floor((e.clientX - r.left) * cv.width / r.width / S) + o.x0, y: Math.floor((e.clientY - r.top) * cv.height / r.height / S) + o.y0 }; };
const inside = p => p.x >= 0 && p.y >= 0 && p.x < P.w && p.y < P.d;
const clampPt = p => ({ x: Math.max(0, Math.min(P.w - 1, p.x)), y: Math.max(0, Math.min(P.d - 1, p.y)) });
function edgesOf(skip) { const X = [0, P.w], Y = [0, P.d]; for (const k of P.keys) if (!skip.has(k.id)) { const b = bbox(k.runs); X.push(b.x0, b.x1); Y.push(b.y0, b.y1); } return [X, Y]; }
const near = (list, vals) => { let best = 0, d = 2.6; for (const a of list) for (const v of vals) if (Math.abs(a - v) < d) { d = Math.abs(a - v); best = a - v; } return best; };
function rectFrom(a, b) {
  const p = clampPt(a), q = clampPt(b); let x0 = Math.min(p.x, q.x), y0 = Math.min(p.y, q.y), x1 = Math.max(p.x, q.x) + 1, y1 = Math.max(p.y, q.y) + 1;
  if (tool === 'new') {
    if (snap) { const [X, Y] = edgesOf(new Set()); x0 += near(X, [x0]); x1 += near(X, [x1]); y0 += near(Y, [y0]); y1 += near(Y, [y1]); }
    if (x1 - x0 < MIN_KEY) { if (q.x < p.x) x0 = x1 - MIN_KEY; else x1 = x0 + MIN_KEY; } if (y1 - y0 < MIN_KEY) { if (q.y < p.y) y0 = y1 - MIN_KEY; else y1 = y0 + MIN_KEY; }
    const dx = Math.max(0, -x0) - Math.max(0, x1 - P.w), dy = Math.max(0, -y0) - Math.max(0, y1 - P.d); x0 += dx; x1 += dx; y0 += dy; y1 += dy;
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
function rectOk(r) { const m = ownerMap(P); for (const v of runsToSet(rectRuns(r.x, r.y, r.w, r.h))) if (m.has(v)) return false; return P.keys.length < LIMITS.maxKeys; }
cv.addEventListener('pointerdown', e => {
  if (e.button) return; cv.focus(); cv.setPointerCapture(e.pointerId); const p = cell(e), id = inside(p) ? ownerMap(P).get(p.y * 1024 + p.x) : null;
  if (tool === 'select') {
    if (id) { if (e.shiftKey) sel.has(id) ? sel.delete(id) : sel.add(id); else if (!sel.has(id)) sel = new Set([id]); drag = { kind: 'move', a: p, dx: 0, dy: 0 }; }
    else { if (!e.shiftKey) sel.clear(); drag = { kind: 'marquee', a: p, rect: { ...clampPt(p), w: 1, h: 1 }, ok: true }; }
    side();
  } else if (tool === 'deco') { if (!inside(p) || id) return; const on = !P.deco.some(q => q[0] === p.x && q[1] === p.y); drag = { kind: 'deco', on, at: p }; decoAt(p); }
  else {
    if (tool !== 'new' && id && !sel.has(id)) { sel = new Set([id]); side(); }
    if (tool !== 'new' && sel.size !== 1) return status('先点一下要修改的按键');
    const r = rectFrom(p, p); drag = { kind: tool, a: p, rect: r, ok: tool !== 'new' || rectOk(r) };
  }
  paint();
});
const trail = (a, b) => { const n = Math.max(1, Math.abs(b.x - a.x), Math.abs(b.y - a.y)); return Array.from({ length: n }, (_, i) => [Math.round(a.x + (b.x - a.x) * (i + 1) / n), Math.round(a.y + (b.y - a.y) * (i + 1) / n)]); };
function decoAt(p) { P.deco = P.deco.filter(q => q[0] !== p.x || q[1] !== p.y); if (drag.on && inside(p) && !ownerMap(P).has(p.y * 1024 + p.x)) P.deco.push([p.x, p.y]); }
cv.addEventListener('pointermove', e => {
  const p = cell(e); hover = inside(p) ? p : null;
  if (drag?.kind === 'move') {
    let dx = p.x - drag.a.x, dy = p.y - drag.a.y;
    if (snap && !e.altKey && (dx || dy)) { const [X, Y] = edgesOf(sel), b = bbox(selected().flatMap(k => k.runs)); dx += near(X, [b.x0 + dx, b.x1 + dx]); dy += near(Y, [b.y0 + dy, b.y1 + dy]); }
    Object.assign(drag, { dx, dy });
  } else if (drag?.kind === 'deco') { trail(drag.at, p).forEach(([x, y]) => decoAt({ x, y })); drag.at = p; }
  else if (drag) { drag.rect = rectFrom(drag.a, p); drag.ok = drag.kind !== 'new' || rectOk(drag.rect); }
  const r = drag?.rect; status(r ? `${r.w}×${r.h} mm` : hover ? `x ${p.x}  y ${p.y} mm` : undefined); paint();
});
cv.addEventListener('pointerleave', () => { hover = null; if (!drag) { status(HINT[tool]); paint(); } });
cv.addEventListener('pointercancel', () => { drag = null; P = JSON.parse(last); refresh(); });
cv.addEventListener('pointerup', () => {
  const d = drag; drag = null; if (!d) return;
  if (d.kind === 'move' && (d.dx || d.dy)) { if (!moveSel(d.dx, d.dy)) { paint(); return status('这里放不下：会和其它按键重叠或超出边界'); } }
  else if (d.kind === 'marquee') { const r = d.rect; for (const k of P.keys) { const b = bbox(k.runs); if (r.w * r.h > 1 && b.x0 < r.x + r.w && b.x1 > r.x && b.y0 < r.y + r.h && b.y1 > r.y) sel.add(k.id); } }
  else if (d.kind === 'new') { if (!d.ok) { paint(); return status(P.keys.length >= LIMITS.maxKeys ? `最多 ${LIMITS.maxKeys} 个按键` : '和已有按键重叠了'); } const k = makeKey(d.rect.x, d.rect.y, d.rect.w, d.rect.h, { color: COLORS[0] }); P.keys.push(k); sel = new Set([k.id]); }
  else if (d.kind === 'add' || d.kind === 'cut') {
    const k = selected()[0]; if (!k) return; const s = runsToSet(k.runs), m = ownerMap(P), b0 = bbox(k.runs);
    for (const v of runsToSet(rectRuns(d.rect.x, d.rect.y, d.rect.w, d.rect.h))) if (d.kind === 'cut') s.delete(v); else if (!m.has(v)) s.add(v);
    const runs = setToRuns(s), err = keyProblem({ runs }, P); if (err) { paint(); return status(err + '，未修改'); }
    k.runs = runs; const b1 = bbox(runs); if (k.pixels) k.pixels = k.pixels.map(([x, y]) => [x + b0.x0 - b1.x0, y + b0.y0 - b1.y0]);
  }
  commit();
});
function moveSel(dx, dy) {
  const m = ownerMap(P), next = new Map();
  for (const k of selected()) { const runs = k.runs.map(([y, a, b]) => [y + dy, a + dx, b + dx]); if (runs.some(([y, a, b]) => y < 0 || a < 0 || y >= P.d || b > P.w)) return false; for (const v of runsToSet(runs)) if (m.has(v) && !sel.has(m.get(v))) return false; next.set(k, runs); }
  next.forEach((r, k) => { k.runs = r; }); return true;
}
function duplicate() {
  const src = selected(); if (!src.length || P.keys.length + src.length > LIMITS.maxKeys) return; const b = bbox(src.flatMap(k => k.runs)), m = ownerMap(P);
  for (const [dx, dy] of [[b.w, 0], [0, b.h], [-b.w, 0], [0, -b.h]]) {
    const cp = src.map(k => ({ ...clone(k), id: newId(), runs: k.runs.map(([y, a, c]) => [y + dy, a + dx, c + dx]) }));
    if (cp.every(k => k.runs.every(([y, a, c]) => y >= 0 && a >= 0 && y < P.d && c <= P.w) && [...runsToSet(k.runs)].every(v => !m.has(v)))) { P.keys.push(...cp); sel = new Set(cp.map(k => k.id)); return commit(); }
  }
  status('旁边没有空位可以复制');
}
const remove = () => { P.keys = P.keys.filter(k => !sel.has(k.id)); sel.clear(); commit(); };
addEventListener('keydown', e => {
  if (capturing) {
    e.preventDefault(); const k = fromEvent(e.code); if (!k) return; const isMod = k.code >= 0xe0 && k.code < 0x100;
    if (isMod) { capturing = k; return; }
    const m = (e.ctrlKey ? 1 : 0) | (e.shiftKey ? 2 : 0) | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0); return setCode(k.code | m << 8);
  }
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return; const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (c && k === 'z') { e.preventDefault(); e.shiftKey ? restore(redo, undo) : restore(undo, redo); } else if (c && k === 'y') { e.preventDefault(); restore(redo, undo); } else if (c && k === 's') { e.preventDefault(); save(); }
  else if (view !== 'draw') return;
  else if (c && k === 'd') { e.preventDefault(); duplicate(); } else if (c && k === 'a') { e.preventDefault(); sel = new Set(P.keys.map(q => q.id)); side(); paint(); }
  else if ((k === 'delete' || k === 'backspace') && sel.size) { e.preventDefault(); remove(); }
  else if (k.startsWith('arrow') && sel.size) { e.preventDefault(); const n = e.shiftKey ? 10 : 1, d = { arrowleft: [-n, 0], arrowright: [n, 0], arrowup: [0, -n], arrowdown: [0, n] }[k]; if (moveSel(...d)) commit(); }
  else if (!c && !e.altKey) { const t = TOOLS.find(q => q[2].toLowerCase() === k); if (t) setTool(t[0]); if (k === 'escape') { sel.clear(); side(); paint(); } }
});
addEventListener('keyup', () => { if (capturing && capturing !== true) setCode(capturing.code); });
function setCode(code) { capturing = false; for (const k of selected()) k[layer] = code; commit(); }

/* ---------- 右侧面板 ---------- */
const row = (n, h) => `<label class="row"><span>${n}</span>${h}</label>`;
const swatches = (attr, cur) => `<div class="chips">${COLORS.map(c => `<button class="sw" data-${attr}="${c}" style="background:${c}" aria-label="颜色 ${c}" aria-pressed="${c === cur}"></button>`).join('')}<input type="color" data-in="${attr}" value="${cur}" aria-label="自定义颜色"></div>`;
function side() {
  const ks = selected(), A = $('#side'), top = A.scrollTop; status(HINT[tool] && !probs.length ? undefined : '');
  if (!ks.length) {
    A.innerHTML = `<h2>键盘</h2>${row('名称', `<input data-p="name" maxlength="40" value="${esc(P.name)}">`)}
      ${row('按键区 宽', `<input type="number" data-p="w" min="${LIMITS.minW}" max="${LIMITS.maxW}" value="${P.w}"> mm`)}${row('按键区 深', `<input type="number" data-p="d" min="${LIMITS.minD}" max="${LIMITS.maxD}" value="${P.d}"> mm`)}
      <p class="note">外壳会在四周各加 8mm。</p>
      <h2>连接方式</h2>${row('方式', `<select data-link><option value="vusb">免驱动，需 5 个元件</option><option value="serial">自带 USB 口 + 小驱动</option></select>`)}
      <p class="note">${P.link === 'serial' ? '不需要额外元件，但电脑上要运行 KEEBKIT-driver。以后补上元件，切回免驱动重新烧录即可，按键接线和外壳都不用改。' : '插上任何电脑都能用，需要另接一根 USB 线、3 个电阻和 2 个稳压管。'}</p><h2>外壳颜色</h2>${swatches('case', P.caseColor)}
      <h2>Nano 位置</h2>${row('放置', `<select data-n="place"><option value="auto">自动，优先用空地</option><option value="strip">总是放后侧</option></select>`)}${row('板长', `<input type="number" step="0.1" min="42" max="46" data-n="len" value="${P.nano.len}"> mm`)}
      <p class="note">${L ? (L.strip ? '按键区没有 25×47mm 的空地，已在后侧加出 26mm。' : '已放进按键区的空地。') : ''}</p>
      <h2>打印</h2>${row('打印床', `<input type="number" min="120" max="500" data-pr="bed" value="${P.print.bed}"> mm`)}${row('滑动间隙', `<input type="number" step="0.05" min="0.1" max="0.5" data-pr="clearance" value="${P.print.clearance}"> mm`)}
      <h2>从模板开始</h2><div class="chips">${Object.entries(PRESETS).map(([k, v]) => `<button data-preset="${k}">${v.title}</button>`).join('')}</div>
      ${L?.warnings.length ? `<h2>提醒</h2>${L.warnings.map(w => `<p class="bad">${esc(w)}</p>`).join('')}` : ''}`;
    $('[data-n=place]').value = P.nano.place; $('[data-link]').value = P.link;
  } else {
    const k = ks[0], one = ks.length === 1, b = bbox(k.runs), rect = runsToSet(k.runs).size === b.w * b.h, code = k[layer], act = actionOf(P, code), groups = [...new Set(KEYCODES.map(q => q.group))];
    A.innerHTML = `<h2>${one ? `按键 ${b.w}×${b.h} mm` : `${ks.length} 个按键`}</h2>
      ${one && rect ? row('宽 × 深', `<input type="number" min="20" data-k="w" value="${b.w}" aria-label="宽"><input type="number" min="20" data-k="h" value="${b.h}" aria-label="深">`) : ''}
      <div class="chips"><button data-act="dup">复制一份</button><button data-act="del">删除</button></div>
      <h2>键位</h2><div class="chips"><button data-layer="base" aria-pressed="${layer === 'base'}">默认层</button><button data-layer="fn" aria-pressed="${layer === 'fn'}">Fn 层</button></div>
      <button class="cap ${capturing ? 'on' : ''}" data-act="cap">${capturing ? '请按下键盘上的键…' : esc(keyName(code)) + '　点此录入'}</button>
      ${row('列表', `<select data-code><option value="0">无</option>${groups.map(g => `<optgroup label="${g}">${KEYCODES.filter(q => q.group === g).map(q => `<option value="${q.code}">${esc(q.name)}</option>`).join('')}</optgroup>`).join('')}<optgroup label="自定义">${P.actions.map(a => `<option value="${CUSTOM + a.slot}">${esc(a.name)}</option>`).join('')}<option value="new">＋ 新建动作…</option></optgroup></select>`)}
      ${code >> 12 ? '' : `<div class="chips">${MODS.map(([m, n]) => `<button data-mod="${m}" aria-pressed="${!!(modsOf(code) & m)}">${n}</button>`).join('')}</div>`}
      ${act ? actionEditor(P, act) : ''}
      <h2>外观</h2><p class="note">键帽</p>${swatches('color', k.color)}
      ${row('高度', `<input type="range" min="0" max="8" step="0.5" data-k="lift" value="${k.lift}"><output>+${k.lift}mm</output>`)}${row('边缘', `<select data-k="edge"><option value="soft">圆润倒角</option><option value="sharp">利落直边</option></select>`)}
      ${one ? `<h2>键帽图案</h2>${row('文字', `<input data-k="label" maxlength="12" value="${esc(k.label)}" placeholder="${esc(autoLegend(k.base).replace(/[{}]/g, '') || '自动')}">`)}
      <canvas id="px" aria-label="像素图案，点击绘制"></canvas><p class="note">1 像素 = 1mm，刻深 0.6mm。</p><div class="chips"><button data-act="pxauto">跟随文字</button><button data-act="pxclear">清空</button></div><div class="chips">${Object.keys(ICONS).map(n => `<button data-icon="${n}" title="${n}" aria-label="图标 ${n}">${iconSVG(n)}</button>`).join('')}</div>` : ''}`;
    $('[data-code]').value = baseOf(code); $('[data-k=edge]').value = k.edge; if (act) actionState(act); if (one) pixelEditor(k);
  }
  A.scrollTop = top;
}
const iconSVG = n => `<svg width="12" height="12" viewBox="0 0 ${ICONS[n][0].length} ${ICONS[n].length}" style="display:block" shape-rendering="crispEdges">${ICONS[n].map((r, y) => [...r].map((c, x) => c === '#' ? `<path d="M${x} ${y}h1v1h-1z"/>` : '').join('')).join('')}</svg>`;
function pixelEditor(k) {
  const c = $('#px'), b = bbox(k.runs), s = Math.max(3, Math.floor(Math.min(270 / b.w, 260 / b.h))), g = c.getContext('2d'), set = runsToSet(k.runs); c.width = b.w * s; c.height = b.h * s;
  const cur = () => keyPixels(k).map(([x, y]) => [x - b.x0, y - b.y0]);
  const draw = () => { for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) { const on = set.has((y + b.y0) * 1024 + x + b.x0); g.fillStyle = on ? k.color : '#eef1f0'; g.fillRect(x * s, y * s, s, s); if (on) { g.fillStyle = 'rgba(27,31,30,.1)'; g.fillRect(x * s, y * s, s, 1); g.fillRect(x * s, y * s, 1, s); } } g.fillStyle = k.ink; for (const [x, y] of cur()) g.fillRect(x * s, y * s, s, s); };
  let on = null, prev = null; const at = e => { const r = c.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) / r.width * b.w), Math.floor((e.clientY - r.top) / r.height * b.h)]; };
  const put = e => { const [X, Y] = at(e), p = { x: X, y: Y }; for (const [x, y] of trail(prev || p, p)) { k.pixels = k.pixels.filter(q => q[0] !== x || q[1] !== y); if (on) k.pixels.push([x, y]); } prev = p; draw(); };
  c.onpointerdown = e => { c.setPointerCapture(e.pointerId); k.pixels = cur(); const [x, y] = at(e); on = !k.pixels.some(q => q[0] === x && q[1] === y); put(e); }; c.onpointermove = e => { if (on !== null) put(e); }; c.onpointerup = () => { on = prev = null; commit(); };
  draw();
}
const inkFor = c => { const n = parseInt(c.slice(1), 16); return (n >> 16) * .3 + (n >> 8 & 255) * .59 + (n & 255) * .11 > 130 ? '#2a2d2c' : '#f4f1ea'; };
const setColor = c => selected().forEach(k => { k.color = c; k.ink = inkFor(c); });
$('#side').addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return; const d = t.dataset;
  if (d.preset) { P = PRESETS[d.preset].make(); sel.clear(); commit(); } else if (d.case) { P.caseColor = d.case; commit(); } else if (d.color) { setColor(d.color); commit(); }
  else if (d.layer) { layer = d.layer; side(); } else if (d.mod) { selected().forEach(k => { if (!(k[layer] >> 12)) k[layer] ^= d.mod << 8; }); commit(); }
  else if (d.icon) { const k = selected()[0]; k.pixels = null; k.label = `{${d.icon}}`; commit(); }
  else if (d.tpl) { const a = curAct(), [n, s] = TEMPLATES[d.tpl]; if (/^动作 \d+$/.test(a.name) || TEMPLATES.some(q => q[0] === a.name)) a.name = n; a.script = s; commit(); }
  else if (d.act === 'aon') enableAction(curAct()); else if (d.act === 'arun') enableAction(curAct(), true); else if (d.act === 'aserial') { P.link = 'serial'; commit(); }
  else if (d.act === 'adel') { const a = curAct(), c = CUSTOM + a.slot; P.actions = P.actions.filter(q => q !== a); for (const k of P.keys) for (const l of ['base', 'fn']) if (k[l] === c) k[l] = 0; commit(); }
  else if (d.act === 'dup') duplicate(); else if (d.act === 'del') remove(); else if (d.act === 'cap') { capturing = !capturing; t.blur(); side(); } else if (d.act === 'pxauto') { selected()[0].pixels = null; commit(); } else if (d.act === 'pxclear') { selected()[0].pixels = []; commit(); }
});
const curAct = () => actionOf(P, selected()[0]?.[layer]);
$('#side').addEventListener('input', e => {
  const d = e.target.dataset, a = curAct(); if (!a) return;
  if ('actScript' in d) a.script = e.target.value; else if ('actName' in d) { a.name = e.target.value.trim() || '动作 ' + (a.slot + 1); $(`[data-code] option[value="${CUSTOM + a.slot}"]`).textContent = a.name; $('.cap').textContent = a.name + '　点此录入'; } else return;
  actionState(a);
});
$('#side').addEventListener('change', e => {
  const t = e.target, d = t.dataset, num = () => { const v = Number(t.value); return Number.isFinite(v) ? Math.min(+t.max || 1e9, Math.max(+t.min || 0, v)) : null; };
  if ('actScript' in d || 'actName' in d) return commit(true); // 内容已在 input 里写入
  if ('link' in d) P.link = t.value; else if (d.in === 'case') P.caseColor = t.value; else if (d.in === 'color') setColor(t.value);
  else if (d.p === 'name') P.name = t.value.trim() || 'my-keyboard';
  else if (d.p) { const v = Math.round(num()); const far = P.keys.some(k => { const b = bbox(k.runs); return (d.p === 'w' ? b.x1 : b.y1) > v; }); if (far) { side(); return status('缩小前请先移走边上的按键'); } P[d.p] = v; }
  else if (d.n) P.nano[d.n] = d.n === 'len' ? num() : t.value; else if (d.pr) P.print[d.pr] = num();
  else if ('code' in d && t.value === 'new') { const a = newAction(P); if (!a) { side(); return status('最多 32 个自定义动作'); } selected().forEach(k => { k[layer] = CUSTOM + a.slot; }); commit(); return $('#ascript').focus(); }
  else if ('code' in d) selected().forEach(k => { k[layer] = +t.value; });
  else if (d.k === 'w' || d.k === 'h') { const k = selected()[0], b = bbox(k.runs), w = d.k === 'w' ? Math.round(num()) : b.w, h = d.k === 'h' ? Math.round(num()) : b.h, runs = rectRuns(b.x0, b.y0, w, h), m = ownerMap(P); if (b.x0 + w > P.w || b.y0 + h > P.d || [...runsToSet(runs)].some(v => m.has(v) && m.get(v) !== k.id)) { side(); return status('放不下这个尺寸'); } k.runs = runs; }
  else if (d.k === 'lift') selected().forEach(k => { k.lift = num(); }); else if (d.k === 'edge') selected().forEach(k => { k.edge = t.value; }); else if (d.k === 'label') { const k = selected()[0]; k.label = t.value; k.pixels = null; }
  else return; commit();
});

/* ---------- 手感 ---------- */
function curve(f) {
  const X = x => 46 + x * 130, Y = y => 236 - y * 1.9, pts = g => Array.from({ length: 81 }, (_, i) => i * f.travel / 80).map(x => `${X(x).toFixed(1)},${Y(Math.min(120, g(x))).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 600 270" font-size="12" role="img" aria-label="力-行程曲线">${[0, 30, 60, 90].map(v => `<path d="M46 ${Y(v)}H580" stroke="#b9c1be"/><text x="8" y="${Y(v) + 4}">${v}</text>`).join('')}${[0, 1, 2, 3, 4].map(v => `<text x="${X(v) - 3}" y="256">${v}</text>`).join('')}
  <path d="M${X(f.act)} 8V236" stroke="#1b1f1e" stroke-dasharray="3 3"/><text x="${X(f.act) + 6}" y="18">触发</text><polyline points="${pts(redForce)}" fill="none" stroke="#c23a17" stroke-width="2" stroke-dasharray="6 4"/><polyline points="${pts(f.force)}" fill="none" stroke="#2f5dff" stroke-width="3"/><text x="8" y="18">gf</text><text x="582" y="256">mm</text></svg>`;
}
function feelPage() {
  const f = resolveFeel(P), F = P.feel, rank = rankFeel({ act: F.act, travel: F.travel, target: F.target, measured: F.measured }).slice(0, 6), Z = stack(P, f), opts = SPRINGS.map(s => `<option>${s.id}</option>`).join('');
  $('#feel').innerHTML = `<div class="page"><h2>手感</h2><p>每个键用两根弹簧：回弹簧负责线性回弹，触点簧在触发点接入并缓冲触底。蓝线是这套设计，红色虚线是线性红轴参考。</p>${curve(f)}
  <table><tr><th></th><th>初始</th><th>触发</th><th>触底</th><th>整机高</th></tr><tr><td>本设计</td><td>${f.f0.toFixed(0)} gf</td><td>${f.fAct.toFixed(0)} gf @ ${f.act}mm</td><td>${f.fEnd.toFixed(0)} gf @ ${f.travel}mm</td><td>${Z.capTop.toFixed(1)} mm</td></tr><tr><td>红轴</td><td>30 gf</td><td>45 gf @ 2mm</td><td>60 gf @ 4mm</td><td></td></tr></table>
  ${f.warnings.map(w => `<p class="bad">${w}</p>`).join('')}
  <h2>参数</h2><div style="max-width:420px">${row('触发力', `<input type="range" data-f="target" min="25" max="90" value="${F.target}"><output>${F.target} gf</output>`)}${row('触发行程', `<input type="range" data-f="act" min="1.2" max="2.5" step="0.1" value="${F.act}"><output>${F.act} mm</output>`)}${row('总行程', `<input type="range" data-f="travel" min="3" max="4" step="0.1" value="${F.travel}"><output>${F.travel} mm</output>`)}
  ${row('弹簧', `<select data-f="auto"><option value="1">自动选最接近红轴的</option><option value="0">手动选择</option></select>`)}${F.auto ? '' : row('回弹簧', `<select data-f="r">${opts}</select>`) + row('触点簧', `<select data-f="c">${opts}</select>`)}</div>
  <h2>推荐组合</h2><table><tr><th>回弹簧</th><th>触点簧</th><th>触发</th><th>触底</th><th>整机高</th></tr>${rank.map(r => `<tr class="pick ${r.R.id === f.R.id && r.C.id === f.C.id ? 'on' : ''}" data-r="${r.R.id}" data-c="${r.C.id}"><td>${r.R.id}</td><td>${r.C.id}</td><td>${r.fAct.toFixed(0)} gf</td><td>${r.fEnd.toFixed(0)} gf</td><td>${stack(P, r).capTop.toFixed(1)} mm</td></tr>`).join('')}</table><p class="note">点一行即可选用。20mm 弹簧更软更像红轴，15mm 更薄。</p>
  <h2>校准弹簧</h2><p>刚度是按常见圈数估算的，实物可能差 30% 以上。把弹簧立在厨房秤上压短 5mm，填入读数，力度就能算准。</p><table><tr><th>弹簧</th><th>估算 5mm 读数</th><th>实测 g</th></tr>${SPRINGS.map(s => `<tr><td>${s.id}</td><td>${(estimate(s).k * 5).toFixed(0)} g</td><td><input type="number" min="0" step="1" data-m="${s.id}" aria-label="${s.id} 实测" value="${F.measured[s.id] ? Math.round(F.measured[s.id] * 5) : ''}"></td></tr>`).join('')}</table></div>`;
  $('[data-f=auto]').value = F.auto ? '1' : '0'; if (!F.auto) { $('[data-f=r]').value = F.r; $('[data-f=c]').value = F.c; }
}
$('#feel').addEventListener('change', e => { const t = e.target, d = t.dataset, F = P.feel; if (d.m) { if (+t.value > 0) F.measured[d.m] = t.value / 5; else delete F.measured[d.m]; } else if (d.f === 'auto') { const f = resolveFeel(P); F.auto = t.value === '1'; F.r = f.R.id; F.c = f.C.id; } else if (d.f === 'r' || d.f === 'c') F[d.f] = t.value; else if (d.f) F[d.f] = +t.value; const y = $('#feel').scrollTop; commit(); $('#feel').scrollTop = y; });
$('#feel').addEventListener('click', e => { const r = e.target.closest('tr.pick'); if (!r) return; Object.assign(P.feel, { auto: false, r: r.dataset.r, c: r.dataset.c }); const y = $('#feel').scrollTop; commit(); $('#feel').scrollTop = y; });

/* ---------- 生成 / 3D / 制作 ---------- */
async function ensure(progress = () => {}) {
  if (probs.length) throw new Error(probs[0].msg);
  while (building) await building.catch(() => {});
  if (built && builtFor === last) return built;
  const key = last; building = (async () => build(JSON.parse(key), await kernel(), progress))();
  try { built = await building; builtFor = key; } finally { building = null; } return built;
}
let loaded = '';
async function show3d() {
  if (!$('#glbar').children.length) { $('#glbar').innerHTML = `<label>拆开<input type="range" id="ex" min="0" max="1" step="0.01" value="0"></label><label>按下<input type="range" id="pr" min="0" max="1" step="0.01" value="0"></label><label><input type="checkbox" id="ct">剖开第一行</label>`; const m = document.createElement('div'); m.id = 'glmsg'; $('#view3d').append(m); $('#ex').oninput = e => v3?.set({ explode: +e.target.value }); $('#pr').oninput = e => v3?.set({ press: +e.target.value }); $('#ct').onchange = e => v3?.set({ cut: e.target.checked }); }
  const m = $('#glmsg'); if (loaded === last) return;
  try { m.textContent = '正在生成模型…'; const key = last, b = await ensure(t => { m.textContent = t; }); if (key !== last || view !== 'view3d') return; v3 ??= createView($('#gl')); v3.load(b, JSON.parse(key)); loaded = key; m.innerHTML = b.warnings.map(w => `<div class="bad">${esc(w)}</div>`).join(''); } catch (e) { m.innerHTML = `<span class="bad">${esc(e.message)}</span>`; }
}
function makePage() {
  const ok = !probs.length && L, B = ok ? bom(P) : null, ser = 'serial' in navigator, sl = P.link === 'serial';
  $('#make').innerHTML = `<div class="page"><h2>1. 下载套件</h2><p>包含全部 STL、改好键位的固件、烧录脚本，以及带接线图的制作说明。</p>${ok ? '' : `<p class="bad">${probs.map(p => esc(p.msg)).join('<br>') || '布局无效'}</p>`}
  <div class="acts"><button class="main" id="dl" ${ok ? '' : 'disabled'}>生成并下载 ZIP</button><span id="dlmsg"></span></div><progress id="dlp" max="1" value="0" hidden></progress>
  ${!sl && P.keys.some(k => actionOf(P, k.base) || actionOf(P, k.fn)) ? '<p class="bad">有按键用了自定义动作，但连接方式是“免驱动”，这些键不会有反应。请在画布空白处点一下，把连接方式改成小驱动。</p>' : ''}
  <h2>2. 先打试打件</h2><p>只打印 test_base 和 test_cap，装好一个键，确认滑动顺畅、触发正常，再打印整套。</p>
  ${sl ? '<h2>3. 安装小驱动</h2><p>Nano 通过自带的 USB 口传按键，由小驱动变成键盘输入。先插上 Nano，装一次就行，之后登录时自动在后台运行。</p><div id="drv"></div>' : ''}
  <h2>${sl ? 4 : 3}. 烧录 Nano</h2><p>${sl ? '' : '拔掉键盘线，'}用数据线连接 Nano 自带的 USB 口。这一步只写入固件，之后改键位也在这里重新烧录。</p>
  <div class="acts"><button class="main" id="fl" ${ok && ser ? '' : 'disabled'}>连接并烧录</button><span id="flmsg">${ser ? '' : '这个浏览器不支持串口，请用 Chrome 或 Edge，或使用套件里的脚本。'}</span></div><progress id="flp" max="1" value="0" hidden></progress>
  <h2>${sl ? 5 : 4}. 组装</h2><p>按套件里的“制作说明.html”接线和组装。${sl ? '' : '经典 Nano 不能直接被识别成键盘，所以需要另接一根 USB 线和 5 个小元件，说明里有图。'}</p>
  ${ok ? `<h2>${sl ? 6 : 5}. 测试按键</h2><div id="ktest"></div>` : ''}
  ${B ? `<h2>物料</h2><table><tr><th>物料</th><th>数量</th><th>用途</th></tr>${[...B.hw, ...B.el].map(b => `<tr><td>${esc(b.name)}</td><td>${b.q}</td><td>${esc(b.use)}</td></tr>`).join('')}</table>` : ''}</div>`;
  if (sl) mountDriver($('#drv')); if (ok) mountTest($('#ktest'), P);
}
$('#make').addEventListener('click', async e => {
  if (e.target.id === 'dl') {
    const b = e.target, m = $('#dlmsg'), p = $('#dlp'); b.disabled = true; p.hidden = false;
    try { const r = await ensure((t, v) => { m.textContent = t; p.value = v; }); m.textContent = '打包中…'; await new Promise(q => setTimeout(q, 20)); save(new Blob([makeKit(P, r)], { type: 'application/zip' }), P.name + '-kit.zip'); m.textContent = '已下载'; } catch (x) { m.innerHTML = `<span class="bad">${esc(x.message)}</span>`; }
    b.disabled = false; p.hidden = true;
  } else if (e.target.id === 'fl') {
    const b = e.target, m = $('#flmsg'), p = $('#flp'); let port; try { port = await navigator.serial.requestPort(); } catch { return; }
    b.disabled = true; p.hidden = false;
    // 小驱动在运行时会占着串口，请它先让开
    const drv = c => fetch('http://127.0.0.1:47614/' + c, { method: 'POST', signal: AbortSignal.timeout(1500) }).catch(() => {});
    const hosted = location.hostname === '127.0.0.1' && location.protocol.startsWith('http');
    try {
      if (hosted) { m.textContent = '检查串口权限，如果弹出系统授权窗口，请输入密码…'; await confirmActions(P); await grantSerial(); await drv('pause'); }
      await flash(webSerial(port), firmwareBin(P), (t, v) => { m.textContent = t; p.value = v; }); m.textContent = P.link === 'serial' ? '烧录完成。小驱动几秒内会自动连上键盘。' : '烧录完成。拔掉 Nano 的 USB，插上键盘线即可使用。'; } catch (x) { m.innerHTML = `<span class="bad">${esc(x.message)}</span>`; }
    if (location.hostname === '127.0.0.1') drv('resume');
    b.disabled = false; p.hidden = true;
  }
});

/* ---------- 顶栏 ---------- */
function save(blob = new Blob([JSON.stringify(P)], { type: 'application/json' }), name = P.name + '.keebkit.json') { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name.replace(/[\\/:*?"<>|]/g, '_'); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
$('#save').onclick = () => save(); $('#open').onclick = () => $('#file').click(); $('#undo').onclick = () => restore(undo, redo); $('#redo').onclick = () => restore(redo, undo);
$('#file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { P = loadProject(JSON.parse(await f.text())); sel.clear(); commit(); } catch (x) { status(); $('#status').innerHTML = `<b>打不开这个文件：${esc(x.message)}</b>`; } };
$('#views').onclick = e => { const v = e.target.dataset?.view; if (!v) return; view = v; for (const b of $('#views').children) b.setAttribute('aria-pressed', b.dataset.view === v); for (const s of document.querySelectorAll('.view')) s.hidden = s.id !== v; refresh(); };
$('#tools').onclick = e => { const t = e.target.closest('button'); if (!t) return; if (t.id === 'snap') { snap = !snap; toolbar(); } else setTool(t.dataset.tool); };
new ResizeObserver(() => { if (view === 'draw') fit(); }).observe($('#stage'));
keepAlive(); toolbar(); refresh(); document.fonts?.ready.then(paint);
