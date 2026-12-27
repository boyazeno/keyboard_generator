// 自定义动作: 设计文件里保存脚本，点“保存并启用”后才写到这台电脑，由小驱动在按键时执行
import { esc } from './guide.js';
import { post } from './driver.js';
import { CUSTOM, CUSTOM_MAX, isCustom, customNames } from './keycodes.js';

const WIN = /win/i.test(navigator.platform);
export const TEMPLATES = WIN ? [
  ['打开 Claude', "Start-Process cmd '/k claude' -WorkingDirectory $HOME"], ['打开网页', 'Start-Process https://claude.ai'],
  ['连续几步', "Start-Process https://claude.ai\nStart-Sleep 1\nStart-Process notepad"],
] : [
  ['打开 Claude', 'gnome-terminal --working-directory="$HOME" -- bash -ic claude'], ['打开网页', 'xdg-open https://claude.ai'],
  ['连续几步', 'xdg-open https://claude.ai\nsleep 1\nxdg-open "$HOME"'],
];
const hosted = location.hostname === '127.0.0.1' && location.protocol.startsWith('http');
let enabled = null; // 这台电脑上已启用的脚本
const call = async (p, b) => { const r = await post(p, b, '/api/'); if (r === null) throw new Error('请求被拒绝'); return r; };
const load = async () => { enabled = await call('actions'); };
const same = a => enabled?.[a.slot]?.Script === a.script && enabled[a.slot].Name === a.name;
const used = P => P.actions.filter(a => a.script.trim() && P.keys.some(k => [k.base, k.fn].includes(CUSTOM + a.slot)));

export const syncNames = P => { customNames.clear(); for (const a of P.actions) customNames.set(CUSTOM + a.slot, a.name); };
export const actionOf = (P, code) => isCustom(code) ? P.actions.find(a => a.slot === code - CUSTOM) : null;
export function newAction(P) {
  const n = Array.from({ length: CUSTOM_MAX }, (_, i) => i).find(i => !P.actions.some(a => a.slot === i)); if (n === undefined) return null;
  const a = { slot: n, name: '动作 ' + (n + 1), script: '' }; P.actions.push(a); return a;
}
export const actionEditor = (P, a) => `<h2>自定义动作</h2>
  <label class="row"><span>名称</span><input data-act-name maxlength="24" value="${esc(a.name)}"></label>
  <label class="note" for="ascript">脚本，一行一步，按下时依次执行（${WIN ? 'PowerShell' : 'bash'}）</label>
  <textarea id="ascript" data-act-script rows="6" maxlength="4000" spellcheck="false" autocapitalize="off">${esc(a.script)}</textarea>
  <div class="chips tpl"><span>模板</span>${TEMPLATES.map(([n], i) => `<button data-tpl="${i}">${n}</button>`).join('')}</div>
  <div class="chips"><button class="main" data-act="aon">保存并启用</button><button data-act="arun">试运行</button><button data-act="adel">删除动作</button></div>
  <p class="note" id="amsg" role="status"></p>
  ${P.link === 'serial' ? '' : '<p class="bad">自定义动作要靠小驱动执行，当前是“免驱动”方式，按下不会有反应。</p><div class="chips"><button data-act="aserial">改用小驱动</button></div>'}`;

const msg = (t, bad) => { const m = document.querySelector('#amsg'); if (m) { m.textContent = t; m.className = bad ? 'bad' : 'note'; } };
export async function actionState(a) {
  if (!hosted) return msg('启用和试运行需要用 KEEBKIT 程序打开。');
  try { if (!enabled) await load(); } catch (e) { return msg(e.message, true); }
  msg(!a.script.trim() ? '写好脚本，或点一个模板。' : same(a) ? '已在这台电脑上启用。' : enabled[a.slot] ? '有改动，还没启用。' : '还没启用。');
}
/** 启用一个动作；run=true 时接着试运行 */
export async function enableAction(a, run) {
  if (!hosted) return actionState(a);
  if (!a.script.trim()) return msg('脚本是空的。', true);
  msg(run ? '正在运行…' : '正在保存…');
  try {
    await load(); const next = { ...enabled, [a.slot]: { Name: a.name, Script: a.script } };
    const { Running } = await call('actions/set', next); enabled = next;
    if (run) { await call('actions/run', { Slot: a.slot }); return msg('已运行，也已保存并启用。'); }
    msg(Running ? '已启用。这个键如果是新分配的，还要在“制作”页烧录一次；以后只改脚本不用再烧录。' : '已保存。小驱动没有运行，请到“制作”页安装或启动。');
  } catch (e) { msg(e.message, true); }
}
/** 烧录前: 设计里有这台电脑没启用过的脚本时，列出来让用户确认 */
export async function confirmActions(P) {
  if (!hosted || P.link !== 'serial') return;
  const list = used(P); if (!list.length) return; await load(); const fresh = list.filter(a => !same(a)); if (!fresh.length) return;
  if (!confirm(`这个设计里的按键会在这台电脑上运行下面的脚本。不认识的脚本请点“取消”（仍会烧录，只是不启用）。\n\n${fresh.map(a => `【${a.name}】\n${a.script}`).join('\n\n')}`)) return;
  const next = { ...enabled }; for (const a of fresh) next[a.slot] = { Name: a.name, Script: a.script };
  await call('actions/set', next); enabled = next;
}
