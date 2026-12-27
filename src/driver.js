// 小驱动安装面板。只有由主程序打开(有 /api)时可用，直接打开 HTML 时给出手动说明
import { esc } from './guide.js';
const STATE = {
  connected: ['键盘已连接，可以使用了', ''], connecting: ['正在连接键盘…', ''], waiting: ['运行中，等待键盘插入', ''], paused: ['已让出串口，等待烧录完成', ''],
  wrong: ['这个串口上还不是 KEEBKIT 键盘', '还没烧录的话，继续下一步烧录即可；已经烧录过就检查串口有没有选错。'], error: ['连接断开，正在重试', ''],
};
export const post = async (p, body = {}, root = '/api/driver/') => { const r = await fetch(root + p, { method: 'POST', body: JSON.stringify(body) }); if (r.status === 403) return null; const j = await r.json(); if (j.error) throw new Error(j.error); return j.data; };
/** 烧录前确保有串口权限；系统不支持小驱动(macOS)时无需处理 */
export const grantSerial = () => post('grant');
let timer = 0;
export function mountDriver(el) {
  clearInterval(timer);
  let last = '', st = null, ports = null, choosing = false, busy = '', err = '';
  const api = location.hostname === '127.0.0.1' && location.protocol.startsWith('http');
  const manual = '<p class="note">自动安装需要用 KEEBKIT 程序打开（release 文件夹里的 KEEBKIT-linux 或 KEEBKIT-windows.exe）。也可以手动运行同一文件夹里的 KEEBKIT-driver。</p>';
  if (!api) { el.innerHTML = manual; return; }
  const draw = () => {
    const pick = !st.running || choosing, denied = st.running && st.state === 'error' && /permission denied/i.test(st.detail), s = denied ? ['没有串口权限', '点“授权”并输入一次系统密码即可，不用重新安装。'] : STATE[st.state] || ['运行中', ''];
    const h = !st.supported ? '<p class="bad">小驱动暂不支持这个系统。请改用“免驱动”连接方式。</p>' : `
      ${st.running ? `<p>${st.state === 'connected' ? '● ' : '○ '}${s[0]}${st.detail && !denied ? '：' + esc(st.detail) : ''}</p>${s[1] ? `<p class="note">${s[1]}</p>` : ''}` : ''}
      ${pick ? `<div style="max-width:460px"><label class="row"><span>串口</span><select id="dport">${ports === null ? '<option value="">正在查找…</option>' : ports.length ? '<option value="">请选择</option>' + ports.map(p => `<option value="${esc(p.ID)}">${esc(p.Dev + '  ' + p.Label)}</option>`).join('') : '<option value="">没有找到，请插上 Nano 后刷新</option>'}</select><button data-d="ports" ${busy ? 'disabled' : ''}>刷新</button></label></div>
        <p class="note">不要选正在工作的 3D 打印机，打开串口会让它复位。不确定时拔掉 Nano 再刷新，看少了哪一项。</p>` : ''}
      <div class="acts">${denied ? `<button class="main" data-d="grant" ${busy ? 'disabled' : ''}>授权</button>` : ''}${pick ? `<button class="main" data-d="install" ${busy ? 'disabled' : ''}>${st.running ? '使用这个串口' : st.installed ? '启动小驱动' : '安装小驱动'}</button>` : `<button class="line" data-d="choose" ${busy ? 'disabled' : ''}>换串口</button>`}
      ${choosing && st.running ? '<button data-d="cancel">取消</button>' : ''}${st.running ? `<button data-d="uninstall" ${busy ? 'disabled' : ''}>卸载</button>` : ''}<span role="status">${busy || (err ? `<span class="bad">${esc(err)}</span>` : '')}</span></div>`;
    if (h === last) return; const cur = el.querySelector('#dport')?.value; el.innerHTML = last = h;
    const sel = el.querySelector('#dport'); if (sel) { if (cur && ports?.some(p => p.ID === cur)) sel.value = cur; else if (ports?.length === 1) sel.value = ports[0].ID; }
  };
  const poll = async () => { if (!el.isConnected || el.closest('[hidden]')) return clearInterval(timer); try { st = await (await fetch('/api/driver')).json(); } catch { return; } draw(); };
  const load = async () => { ports = null; draw(); try { ports = await post('ports'); } catch (e) { ports = []; err = e.message; } draw(); };
  el.onclick = async e => {
    const d = e.target.dataset?.d; if (!d) return; err = '';
    if (d === 'ports') return load(); if (d === 'choose') { choosing = true; return load(); } if (d === 'cancel') { choosing = false; return draw(); }
    const port = el.querySelector('#dport')?.value;
    if (d === 'install' && !port) { err = '请先选择串口'; return draw(); }
    busy = d === 'install' ? '正在安装，如果弹出系统授权窗口，请输入密码…' : d === 'grant' ? '请在系统授权窗口输入密码…' : '正在卸载…'; draw();
    try { await post(d, { Port: port }); choosing = false; } catch (x) { err = x.message; }
    busy = ''; await poll(); if (d === 'uninstall') load();
  };
  poll().then(() => { if (!st?.supported) return; timer = setInterval(poll, 1500); if (!st.running) load(); });
}
