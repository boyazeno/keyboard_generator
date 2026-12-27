import { layout, stack } from './layout.js';
import { assignWiring, pinName } from './wiring.js';
import { keyName, CUSTOM } from './keycodes.js';
import { redForce } from './springs.js';
export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const f1 = v => (Math.round(v * 10) / 10).toString();

export function bom(project, L = layout(project), Z = stack(project), w = assignWiring(project)) {
  const n = project.keys.length, m = new Map(), add = (k, q, use) => { const e = m.get(k) || m.set(k, { q: 0, use: [] }).get(k); e.q += q; e.use.push(use); };
  add(`弹簧 ${Z.feel.R.id} mm`, n, `回弹簧 ×${n}`); add(`弹簧 ${Z.feel.C.id} mm`, n, `触点簧 ×${n}`);
  add('沉头 M3×4', n, `键帽内导电桥 ×${n}`);
  add(`沉头 ${Z.R.m}×${Z.R.len}`, n, `回弹簧端子 ×${n}`); add(`沉头 ${Z.C.m}×${Z.C.len}`, n, `触点簧端子 ×${n}`);
  add('沉头 M2×8', n * 2, `键帽防脱 ×${n * 2}`);
  add('沉头 M2.5×8', L.posts.length + L.lids.length, `上壳 ×${L.posts.length}，底盖 ×${L.lids.length}`);
  add('沉头 M2×5', 4, 'Nano 压板 ×4');
  const hw = [...m].map(([name, e]) => ({ name, q: e.q, use: e.use.join('；') }));
  const el = [
    { name: 'Arduino Nano (ATmega328P, 16MHz, 5V)', q: 1, use: Z.headerOk ? '主控，带不带排针都放得下' : '主控，这个高度只能用没焊排针的' },
    ...(project.link === 'serial' ? [{ name: 'Nano 用的 USB 数据线', q: 1, use: '供电、烧录和传按键，要能传数据的线' }] : [
    { name: 'USB-A 数据线（剪断，用 A 头一侧）', q: 1, use: '键盘本体的连接线' },
    { name: '电阻 68Ω', q: 2, use: 'D+ / D− 串联' }, { name: '电阻 2.2kΩ', q: 1, use: 'D− 上拉到 5V' },
    { name: '稳压管 3.6V ≤0.5W（如 BZX55C3V6）', q: 2, use: 'D+ / D− 限幅到 3.6V' }]),
    ...(w.mode === 'matrix' ? [{ name: '二极管 1N4148', q: n, use: '每键一个，防鬼键' }] : []),
    { name: '细导线 AWG28–30', q: 1, use: '约 ' + Math.ceil(n * 0.15 + 1) + ' m' },
  ];
  return { hw, el };
}

/** 从背面看的接线图 (左右镜像) */
export function wiringSVG(project, L = layout(project), w = assignWiring(project)) {
  const O = L.outer, W = O.x1 - O.x0, H = O.y1 - O.y0, X = x => f1(O.x1 - x), Y = y => f1(y - O.y0), Z = stack(project), o = [];
  const line = (pts, c, d = '') => o.push(`<polyline points="${pts.map(p => X(p[0]) + ',' + Y(p[1])).join(' ')}" fill="none" stroke="${c}" stroke-width=".7" ${d}/>`);
  const text = (x, y, t, s = 3, a = 'middle', c = '#1b1f1e') => o.push(`<text x="${X(x)}" y="${Y(y)}" font-size="${s}" text-anchor="${a}" fill="${c}">${esc(t)}</text>`);
  o.push(`<rect x="0" y="0" width="${W}" height="${H}" rx="6" fill="#f3f5f4" stroke="#1b1f1e" stroke-width=".5"/>`);
  const B = L.bay; o.push(`<rect x="${X(B.x1)}" y="${Y(B.y0)}" width="${f1(B.x1 - B.x0)}" height="${f1(B.y1 - B.y0)}" fill="#dfe5e3" stroke="#1b1f1e" stroke-width=".3"/>`);
  text((B.x0 + B.x1) / 2, (B.y0 + B.y1) / 2 + 1.5, 'NANO', 5);
  const CR = '#2f5dff', CC = '#d4481f';
  w.keys.forEach((k, i) => {
    o.push(`<rect x="${f1(O.x1 - k.x - 8.2)}" y="${f1(k.y - 8.2 - O.y0)}" width="16.4" height="16.4" rx="1" fill="#fff" stroke="#9aa3a0" stroke-width=".3"/>`);
    text(k.x, k.y - 4.6, i + 1, 4);
    for (const [dx, c] of [[-Z.R.x, CR], [Z.C.x, CC]]) o.push(`<circle cx="${X(k.x + dx)}" cy="${Y(k.y)}" r="1.7" fill="${c}"/>`);
  });
  const chain = (list, dx, dy, c) => line(list.flatMap(k => [[k.x + dx, k.y + dy], [k.x + dx, k.y], [k.x + dx, k.y + dy]]), c);
  if (w.mode === 'direct') {
    const rows = new Map(); w.keys.forEach(k => { const r = Math.round(k.y / 12); (rows.get(r) || rows.set(r, []).get(r)).push(k); });
    for (const r of rows.values()) chain(r.sort((a, b) => a.x - b.x), -Z.R.x, 5, CR);
    w.keys.forEach(k => text(k.x + Z.C.x, k.y + 5, pinName(w.cols[k.col]), 3, 'middle', CC));
  } else {
    w.rows.forEach((p, r) => { const l = w.keys.filter(k => k.row === r); chain(l, -Z.R.x, 5, CR); text(l[0].x - 8, l[0].y + 7.6, '行' + (r + 1) + ' ' + pinName(p), 2.6, 'end', CR); });
    w.cols.forEach((p, c) => { const l = w.keys.filter(k => k.col === c); line(l.map(k => [k.x + Z.C.x, k.y]), CC, 'stroke-dasharray="1.6 1"'); text(l[0].x + Z.C.x, l[0].y - 2.4, pinName(p), 2.6, 'middle', CC); });
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 ${W + 2} ${H + 2}" font-family="ui-monospace,monospace" role="img" aria-label="背面接线图">${o.join('')}</svg>`;
}

/** 单键剖面图，数值来自实际几何参数 */
export function sectionSVG(Z) {
  const o = [], X = x => f1(x + 13), Y = z => f1(Z.capTop - z + 1), ink = '#1b1f1e';
  const r = (x0, x1, z0, z1, f) => o.push(`<rect x="${X(x0)}" y="${Y(z1)}" width="${f1(x1 - x0)}" height="${f1(z1 - z0)}" fill="${f}"/>`);
  const P = '#9aa3a0', K = '#d3d9d7', M = '#1b1f1e';
  r(-10, 10, 0, 2, '#c3cac7'); r(-10, 10, Z.plateBot, Z.plateTop, P); r(-8.2, 8.2, Z.plateBot, Z.towerTop, P);
  for (const [T, s] of [[Z.R, -1], [Z.C, 1]]) r(s * T.x - T.r, s * T.x + T.r, T.seat, Z.towerTop, '#fff');
  r(-9.65, 9.65, Z.capTop - 1.6, Z.capTop, K); r(-9.65, -8.45, Z.skirtBot, Z.capTop, K); r(8.45, 9.65, Z.skirtBot, Z.capTop, K);
  r(-Z.R.x - Z.R.r - 0.9, Z.C.x + Z.C.r + 0.9, Z.zH, Z.capTop - 1, K);
  r(-2.75, 2.75, Z.zH - 0.2, Z.zH + 0.9, M); r(-1.3, 1.3, Z.zH + 0.9, Z.zH + 3.8, M);
  for (const [T, s] of [[Z.R, -1], [Z.C, 1]]) { r(s * T.x - 2.2, s * T.x + 2.2, T.seat - 1, T.seat + 0.2, M); r(s * T.x - 1.1, s * T.x + 1.1, T.seat - T.len + 0.4, T.seat, M); }
  const coil = (x, od, z0, z1, n, c) => { let d = ''; for (let i = 0; i <= n * 2; i++) d += (i ? 'L' : 'M') + X(x + (i % 2 ? 1 : -1) * (od / 2 - 0.2)) + ' ' + Y(z0 + (z1 - z0) * i / (n * 2)); o.push(`<path d="${d}" fill="none" stroke="${c}" stroke-width=".45"/>`); };
  coil(-Z.R.x, Z.feel.R.od, Z.R.seat + 0.3, Z.zH - 0.3, 11, '#2f5dff'); coil(Z.C.x, Z.feel.C.od, Z.C.seat + 0.3, Z.C.seat + Z.feel.C.len, 11, '#d4481f');
  const lab = (z, t) => o.push(`<line x1="${X(10.4)}" x2="${X(13)}" y1="${Y(z)}" y2="${Y(z)}" stroke="${ink}" stroke-width=".15"/><text x="${X(13.5)}" y="${f1(+Y(z) + 0.6)}" font-size="1.7" fill="${ink}">${t}</text>`);
  lab(Z.capTop - 0.8, '键帽'); lab(Z.zH, 'M3×4 导电桥'); lab(Z.C.seat + Z.feel.C.len, `触点簧顶端，间隙 ${f1(Z.feel.act)}mm = 触发点`); lab(Z.towerTop, `轴座顶面 = 触底限位 (${f1(Z.t)}mm)`);
  lab(Z.R.seat, `回弹簧端子 ${Z.R.m}×${Z.R.len}`); lab(Z.C.seat, `触点簧端子 ${Z.C.m}×${Z.C.len}`); lab(1, '底盖');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 66 ${f1(Z.capTop + 2)}" font-family="system-ui,sans-serif" role="img" aria-label="单键剖面">${o.join('')}</svg>`;
}

const USB = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 62" font-family="ui-monospace,monospace" font-size="4" role="img" aria-label="USB 接线">
<g fill="none" stroke="#1b1f1e" stroke-width=".6"><rect x="2" y="6" width="28" height="50"/><rect x="118" y="6" width="28" height="50"/>
<path d="M30 14H118M30 28H62M78 28H118M30 40H62M78 40H118M30 52H118"/><rect x="62" y="25.5" width="16" height="5"/><rect x="62" y="37.5" width="16" height="5"/>
<path d="M50 14V17M50 25V28" /><rect x="47.5" y="17" width="5" height="8"/><path d="M92 28V44M92 48V52M104 40V44M104 48V52"/><path d="M89 44h6M101 44h6" stroke-width="1"/><path d="M89.500 48L92 44L94.500 48ZM101.500 48L104 44L106.500 48Z" fill="#1b1f1e"/></g>
<g fill="#1b1f1e"><circle cx="50" cy="14" r="1"/><circle cx="50" cy="28" r="1"/><circle cx="92" cy="28" r="1"/><circle cx="104" cy="40" r="1"/><circle cx="92" cy="52" r="1"/><circle cx="104" cy="52" r="1"/>
<text x="4" y="15.500">红 5V</text><text x="4" y="29.500">白 D−</text><text x="4" y="41.500">绿 D+</text><text x="4" y="53.500">黑 GND</text>
<text x="121" y="15.500">5V</text><text x="121" y="29.500">D4</text><text x="121" y="41.500">D2</text><text x="121" y="53.500">GND</text>
<text x="65" y="24">68Ω</text><text x="65" y="36">68Ω</text><text x="54" y="22.500">2.2k</text><text x="78" y="48">3.6V</text><text x="108" y="48">3.6V</text><text x="6" y="4">USB 线</text><text x="122" y="4">NANO</text></g></svg>`;

const DRIVER = `<h2>7. 小驱动</h2><p>在 KEEBKIT 的“制作”页点“安装小驱动”，选好串口，按提示输入一次系统密码即可（Windows 不用密码）。装好后登录时自动在后台运行，关掉 KEEBKIT 也不影响。支持 Linux 和 Windows。</p>
<p>小驱动运行时键盘才有效，所以开机密码界面和 BIOS 里不能用。Linux 上的授权会允许当前登录用户的程序创建虚拟键盘，在“制作”页点“卸载”会一并撤销。</p>
<div class="w">选串口时不要选正在工作的 3D 打印机，打开串口会让它复位。</div>
<h3>手动安装（不打开 KEEBKIT 时）</h3><pre>sudo ./KEEBKIT-driver-linux setup     # Linux 授权，只需一次
./KEEBKIT-driver-linux install        # 选串口并设为自动启动
./KEEBKIT-driver-linux                # 立即运行
KEEBKIT-driver-windows.exe install    # Windows</pre>`;

export function guideHTML(project, parts = [], warnings = []) {
  const L = layout(project), Z = stack(project), w = assignWiring(project), B = bom(project, L, Z, w), F = Z.feel, key = id => project.keys.find(k => k.id === id);
  const tr = a => a.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join(''), O = L.outer;
  const sl = project.link === 'serial', dir = { left: '左侧', right: '右侧', back: '后侧' }[L.bay.dir], est = !F.R.measured || !F.C.measured;
  const custom = (project.actions || []).filter(a => project.keys.some(k => [k.base, k.fn].includes(CUSTOM + a.slot)));
  return `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(project.name)} 制作说明</title>
<style>body{font:16px/1.7 system-ui,"PingFang SC","Noto Sans CJK SC",sans-serif;color:#1b1f1e;background:#fff;max-width:860px;margin:0 auto;padding:40px 20px}h1{font-size:30px;margin:0}h2{font-size:21px;margin:44px 0 10px;border-top:2px solid;padding-top:12px}h3{font-size:16px;margin:22px 0 4px}table{border-collapse:collapse;width:100%;font-size:14px}td,th{border-bottom:1px solid #cfd5d3;padding:5px 8px;text-align:left}svg{width:100%;height:auto}code,pre{font-family:ui-monospace,monospace;background:#eef1f0;padding:1px 5px}pre{padding:10px;overflow:auto}.w{border:2px solid #d4481f;padding:8px 14px;margin:14px 0}li{margin:5px 0}b.r{color:#2f5dff}b.c{color:#d4481f}@media print{h2{break-after:avoid}svg,tr{break-inside:avoid}}</style>
<h1>${esc(project.name)}</h1><p>${project.keys.length} 键，外形 ${O.x1 - O.x0} × ${O.y1 - O.y0} × ${f1(Z.capTop)} mm。Nano 的 USB 口在${dir}。</p>
${warnings.length ? `<div class="w">${warnings.map(esc).join('<br>')}</div>` : ''}
<div class="w"><b>先打试打件。</b> 先只打印 <code>stl/test_base.stl</code> 和 <code>stl/test_cap.stl</code>，装好一个键，确认滑动顺畅、手感和触发都满意，再打印整套。</div>
<h2>1. 物料</h2><table><tr><th>五金</th><th>数量</th><th>用途</th></tr>${tr(B.hw.map(b => [b.name, b.q, b.use]))}<tr><th>电子</th><th>数量</th><th>用途</th></tr>${tr(B.el.map(b => [b.name, b.q, b.use]))}</table>
<h2>2. 打印</h2><p>PLA，0.4 mm 喷嘴，层高 0.2 mm，3 圈壁，填充 20%，<b>不需要支撑</b>。STL 已经摆好朝向，直接切片。</p>
<ul><li><code>shell</code> 和键帽是正面朝下打印的，表面效果取决于打印床；用纹理 PEI 板最好看。</li><li>打开“象脚补偿”约 0.15 mm，否则键帽边缘会蹭到。</li><li><code>caps_*</code> 按颜色排好了整盘；<code>caps/</code> 里是单个键帽。</li>${parts.some(p => /plate_2/.test(p)) ? '<li>零件超过打印床，已自动分块。底板和上壳的接缝错开，拧上螺丝后互相锁住。</li>' : ''}</ul>
${parts.length ? `<p>${parts.map(p => `<code>${esc(p)}</code>`).join(' ')}</p>` : ''}
<h2>3. 单键结构</h2>${sectionSVG(Z)}
<p><b class="r">回弹簧</b>一直受压，负责回弹。按下 ${f1(F.act)} mm 时，键帽里的 M3 螺丝头碰到<b class="c">触点簧</b>，两根弹簧经螺丝头接通。触点簧会继续压缩，所以触发后还能往下走 ${f1(F.travel - F.act)} mm。</p>
<table><tr><th></th><th>本设计${est ? '（估算）' : ''}</th><th>线性红轴参考</th></tr>${tr([['初始', f1(F.f0) + ' gf', '约 30 gf'], [`触发 ${f1(F.act)} mm`, f1(F.fAct) + ' gf', '45 gf'], [`触底 ${f1(F.travel)} mm`, f1(F.fEnd) + ' gf', f1(redForce(F.travel)) + ' gf']])}</table>
${est ? '<p>弹簧刚度是按常见节距估算的，不同厂家可能差 30% 以上。在软件“手感”页填入厨房秤实测值后重新导出，会准得多。</p>' : ''}
<h2>4. 组装</h2>
<h3>键座</h3><ol><li>底板 <code>plate</code> 的背面刻有键号。每个键座有两个弹簧孔：正面看，左边是<b class="r">回弹簧</b>，右边是<b class="c">触点簧</b>。</li>
<li>导线剥 5–10 mm，从底板背面的小槽穿上去，线头露出座面约 2 mm。${w.mode === 'matrix' ? '回弹簧一侧可以直接插二极管引脚（<b>没有色环</b>的一端朝上）。' : ''}</li>
<li>从正面拧入端子螺丝（左 ${Z.R.m}×${Z.R.len}，右 ${Z.C.m}×${Z.C.len}），把线头压在螺丝头下面。拧到螺丝头贴住座面即可，PLA 不要用大力。</li>
<li>用万用表确认：每根线与自己的螺丝头导通，左右两边互不导通。</li></ol>
<h3>键帽</h3><ol><li>键帽内侧中央拧入 M3×4，螺丝头应比周围高出约 0.2 mm。用酒精擦净螺丝头。</li><li>两个孔里各放一根弹簧，盖上键帽。</li><li>按住键帽，从底板背面拧入两颗 M2×8，<b>轻轻拧到底</b>（螺丝顶到孔底）。松手后键帽停在最高点，上下滑动应当顺畅。</li></ol>
<h3>Nano 与外壳</h3><ol><li>Nano <b>元件面朝下</b>放进托架：有芯片、按钮和 USB 口的一面朝底板，背面朝上。USB 口朝外，四角用 M2×5 压住板边。</li>${sl ? '<li>上壳后侧的小圆孔留给以后的免驱动键盘线，现在空着。</li>' : '<li>键盘线先从上壳后侧的圆孔穿入，在里面打个结防拉。</li>'}<li>按下面的图接线，Nano 下方的窗口露出全部引脚，可以固定好板子后从底板背面直接焊线。引脚按板上印的名字认。</li><li>先烧录、测试每个键，再盖上壳，从底板背面拧 ${L.posts.length} 颗 M2.5×8。</li><li>装底盖，拧 ${L.lids.length} 颗 M2.5×8，贴防滑脚垫。</li></ol>
<h2>5. 接线</h2>${sl ? `<h3>USB</h3><p>不用接。键盘通过 Nano 自带的 USB 口供电和传按键，由电脑上的小驱动变成键盘输入。<b>D2 和 D4 不要接任何东西</b>，它们留给以后升级成免驱动。</p>
<details><summary>以后升级成免驱动的接线图</summary><p>按图加焊，在软件里把“连接方式”改成免驱动，重新烧录即可。按键接线不用动。</p>${USB}<p>键盘线和 Nano 自带的 USB 口不要同时插着。</p></details>` : `<h3>USB</h3><p>经典 Nano 自带的 USB 口只是串口，电脑不会把它认成键盘。所以键盘信号从 D2/D4 走另一根 USB 线，由固件直接实现 USB 键盘协议，插上就能用，电脑不用装驱动。</p>${USB}
<p>稳压管有色环的一端接信号线，另一端接 GND。线色偶尔不标准，先用万用表对着 USB 头确认。</p>
<div class="w">键盘线和 Nano 自带的 USB 口<b>不要同时插着</b>，否则两路 5V 会互相倒灌。</div>`}
<h3>按键（从背面看，左右已镜像）</h3>${wiringSVG(project, L, w)}
<p>${w.mode === 'direct' ? '<b class="r">蓝色</b>端子全部连在一起接 GND；<b class="c">橙色</b>端子各接一个引脚。这个布局不需要二极管。' : '<b class="r">蓝色</b>端子各串一个 1N4148 后接到行线，<b>有色环的一端朝行线</b>；<b class="c">橙色</b>端子按列连起来（虚线）。'}</p>
<table><tr><th>键号</th><th>映射</th><th>Fn 层</th>${w.mode === 'direct' ? '<th>引脚</th>' : '<th>行</th><th>列</th>'}</tr>${tr(w.keys.map((k, i) => [i + 1, esc(keyName(key(k.id).base)), esc(keyName(key(k.id).fn)), ...(w.mode === 'direct' ? [pinName(w.cols[k.col])] : [pinName(w.rows[k.row]), pinName(w.cols[k.col])])]))}</table>
${custom.length ? `<h3>自定义动作</h3><p>脚本保存在电脑上，不在键盘里。换一台电脑时，用 KEEBKIT 打开 project.keebkit.json，选中按键后点“保存并启用”。需要小驱动连接方式。</p><table>${tr(custom.map(a => [esc(a.name), `<pre>${esc(a.script)}</pre>`]))}</table>` : ''}
<h2>6. 烧录</h2><p>${sl ? '' : '先<b>拔掉键盘线</b>，'}用数据线连接 Nano 自带的 USB 口。三种方法任选一种：</p>
<h3>A. 在 KEEBKIT 里烧录（推荐）</h3><p>用 Chrome 或 Edge 打开软件，进入“制作”页，点“连接并烧录”，选择 Nano 的串口。新旧 bootloader 会自动识别。</p>
<h3>B. 脚本</h3><p>装好 <code>avrdude</code>，在 <code>firmware</code> 文件夹运行：</p><pre>Linux / macOS:  sh flash.sh
Windows:        flash.bat COM3</pre>
<h3>C. Arduino IDE</h3><p>打开 <code>firmware/keebkit/keebkit.ino</code>，开发板选 Arduino Nano，处理器选 ATmega328P（上传失败就换 Old Bootloader），点上传。</p>
${sl ? DRIVER : '<p>完成后拔掉 Nano 的 USB，插上键盘线，电脑会出现名为 KEEBKIT 的键盘。</p>'}
<h2>${sl ? 8 : 7}. 排查</h2><table>${tr([
    ...(sl ? [['驱动提示设备不是 KEEBKIT', '确认“连接方式”选的是小驱动后重新烧录过；或者串口选错了，在“制作”页点“换串口”。'],
      ['Ubuntu 插上后马上没有串口', '盲文软件 brltty 可能抢占了 CH340。不使用盲文设备的话可以卸载：<code>sudo apt remove brltty</code>。'],
      ['分不清是键盘还是驱动的问题', '先退出正在运行的驱动，再运行 <code>KEEBKIT-driver-linux test</code>（或 Windows 版），按键会直接显示在窗口里。'],
      ['Windows 某些窗口里没反应', '以管理员身份运行的程序不接受普通程序的按键，需要时以管理员身份运行驱动。']] : []),
    ['Nano 找不到串口', '兼容板多用 CH340 芯片，Windows / 旧版 macOS 需装 CH340 驱动。Linux 需要把用户加入 <code>dialout</code> 组。'],
    ...(sl ? [] : [['电脑提示无法识别 USB 设备', '多半是 D+ / D− 接反，或稳压管方向、阻值不对。D− 静止电压应在 3–3.6V 左右，D+ 接近 0V。']]),
    ['某个键没反应', '按下时测该键两个端子是否导通。不通就擦净 M3 螺丝头，或检查线头有没有压紧。'],
    ['某个键一直触发', '触点簧静止时碰到了螺丝头：检查弹簧长度，以及端子螺丝是否拧到位。'],
    ['键帽发涩', '在软件里把“滑动间隙”加大 0.05 mm 重打试打件，或用砂纸轻磨轴座四角，再抹一点干性 PTFE 润滑。'],
    ['太软 / 太硬', '在“手感”页填入实测弹簧刚度，重新导出底板和键帽。']])}</table></html>`;
}

export const FLASH_SH = `#!/bin/sh
# 用法: sh flash.sh [串口]
cd "$(dirname "$0")" || exit 1
command -v avrdude >/dev/null || { echo "请先安装 avrdude"; exit 1; }
PORT="$1"
if [ -z "$PORT" ]; then
  for p in /dev/ttyUSB* /dev/ttyACM* /dev/cu.usbserial* /dev/cu.wchusbserial* /dev/cu.usbmodem*; do [ -e "$p" ] && PORT="$p" && break; done
fi
[ -n "$PORT" ] || { echo "没有找到 Nano 的串口"; exit 1; }
echo "串口: $PORT"
for BAUD in 115200 57600; do
  avrdude -p m328p -c arduino -P "$PORT" -b $BAUD -D -U flash:w:firmware.hex:i && { echo "烧录完成"; exit 0; }
done
echo "烧录失败"; exit 1
`;
export const FLASH_BAT = ['@echo off', 'chcp 65001 >nul', 'cd /d "%~dp0"', 'if "%1"=="" (echo 用法: flash.bat COM3 & exit /b 1)',
  'avrdude -p m328p -c arduino -P %1 -b 115200 -D -U flash:w:firmware.hex:i && goto ok', 'avrdude -p m328p -c arduino -P %1 -b 57600 -D -U flash:w:firmware.hex:i && goto ok',
  'echo 烧录失败', 'exit /b 1', ':ok', 'echo 烧录完成', ''].join('\r\n');
