// 键码: 0x0MUU 普通键(M=1Ctrl 2Shift 4Alt 8Gui) / 0x1UUU 多媒体 / 0x2000 Fn
const L = [];
const add = (group, code, name, legend = name, ev) => L.push({ group, code, name, legend, ev });
for (let i = 0; i < 26; i++) { const c = String.fromCharCode(65 + i); add('字母', 4 + i, c, c, 'Key' + c); }
'1234567890'.split('').forEach((c, i) => add('数字', 0x1e + i, c, c, 'Digit' + c));
[[0x2d, '-', 'Minus'], [0x2e, '=', 'Equal'], [0x2f, '[', 'BracketLeft'], [0x30, ']', 'BracketRight'], [0x31, '\\', 'Backslash'],
 [0x33, ';', 'Semicolon'], [0x34, "'", 'Quote'], [0x35, '`', 'Backquote'], [0x36, ',', 'Comma'], [0x37, '.', 'Period'], [0x38, '/', 'Slash']]
  .forEach(([c, n, e]) => add('符号', c, n, n, e));
[[0x28, 'Enter', '{enter}', 'Enter'], [0x29, 'Esc', 'ESC', 'Escape'], [0x2a, 'Backspace', '{back}', 'Backspace'], [0x2b, 'Tab', '{tab}', 'Tab'],
 [0x2c, 'Space', '', 'Space'], [0x39, 'Caps Lock', 'CAPS', 'CapsLock'], [0x4c, 'Delete', 'DEL', 'Delete'], [0x49, 'Insert', 'INS', 'Insert'],
 [0x4a, 'Home', 'HOME', 'Home'], [0x4d, 'End', 'END', 'End'], [0x4b, 'Page Up', 'PGUP', 'PageUp'], [0x4e, 'Page Down', 'PGDN', 'PageDown'],
 [0x4f, '→', '{right}', 'ArrowRight'], [0x50, '←', '{left}', 'ArrowLeft'], [0x51, '↓', '{down}', 'ArrowDown'], [0x52, '↑', '{up}', 'ArrowUp'],
 [0x46, 'Print Screen', 'PRT', 'PrintScreen'], [0x47, 'Scroll Lock', 'SLK', 'ScrollLock'], [0x48, 'Pause', 'PAU', 'Pause'], [0x65, 'Menu', '{menu}', 'ContextMenu']]
  .forEach(([c, n, l, e]) => add('控制', c, n, l, e));
[[0xe0, '左 Ctrl', 'CTRL', 'ControlLeft'], [0xe1, '左 Shift', '{shift}', 'ShiftLeft'], [0xe2, '左 Alt', 'ALT', 'AltLeft'], [0xe3, '左 Win/⌘', '{gui}', 'MetaLeft'],
 [0xe4, '右 Ctrl', 'CTRL', 'ControlRight'], [0xe5, '右 Shift', '{shift}', 'ShiftRight'], [0xe6, '右 Alt', 'ALT', 'AltRight'], [0xe7, '右 Win/⌘', '{gui}', 'MetaRight']]
  .forEach(([c, n, l, e]) => add('修饰', c, n, l, e));
add('修饰', 0x2000, 'Fn 层', 'FN');
for (let i = 1; i <= 12; i++) add('功能', 0x39 + i, 'F' + i, 'F' + i, 'F' + i);
for (let i = 13; i <= 24; i++) add('功能', 0x5b + i, 'F' + i, 'F' + i, 'F' + i);
'1234567890'.split('').forEach((c, i) => add('小键盘', 0x59 + i, '小键盘 ' + c, c, 'Numpad' + c));
[[0x53, 'Num Lock', 'NUM', 'NumLock'], [0x54, '小键盘 /', '/', 'NumpadDivide'], [0x55, '小键盘 *', '*', 'NumpadMultiply'], [0x56, '小键盘 -', '-', 'NumpadSubtract'],
 [0x57, '小键盘 +', '+', 'NumpadAdd'], [0x58, '小键盘 Enter', '{enter}', 'NumpadEnter'], [0x63, '小键盘 .', '.', 'NumpadDecimal']]
  .forEach(([c, n, l, e]) => add('小键盘', c, n, l, e));
[[0xe9, '音量 +', '{volup}'], [0xea, '音量 −', '{voldn}'], [0xe2, '静音', '{mute}'], [0xcd, '播放/暂停', '{play}'], [0xb5, '下一曲', '{next}'],
 [0xb6, '上一曲', '{prev}'], [0x6f, '亮度 +', 'BR+'], [0x70, '亮度 −', 'BR-'], [0x192, '计算器', 'CALC']]
  .forEach(([c, n, l]) => add('多媒体', 0x1000 | c, n, l));

export const KEYCODES = L;
const byCode = new Map(L.map(k => [k.code, k]));
const byEv = new Map(L.filter(k => k.ev).map(k => [k.ev, k]));
export const fromEvent = ev => byEv.get(ev);
export const MODS = [[1, 'Ctrl'], [2, 'Shift'], [4, 'Alt'], [8, 'Win/⌘']];
export const baseOf = code => (code >> 12) === 0 ? code & 0xff : code;
export const modsOf = code => (code >> 12) === 0 ? (code >> 8) & 15 : 0;
// 自定义动作: 借用多媒体页的保留区 0x3A0-0x3BF，由小驱动截下并执行脚本
export const CUSTOM = 0x13a0, CUSTOM_MAX = 32, customNames = new Map();
export const isCustom = c => c >= CUSTOM && c < CUSTOM + CUSTOM_MAX;
export function keyName(code) {
  if (!code) return '—'; if (isCustom(code)) return customNames.get(code) || '动作 ' + (code - CUSTOM + 1);
  const m = MODS.filter(([b]) => modsOf(code) & b).map(([, n]) => n), b = byCode.get(baseOf(code));
  if (baseOf(code)) m.push(b ? b.name : '0x' + baseOf(code).toString(16));
  return m.join('+');
}
export const autoLegend = code => isCustom(code) ? '>_' : (modsOf(code) ? '' : byCode.get(baseOf(code))?.legend ?? '');
export const codeOf = name => L.find(k => k.name === name)?.code ?? 0;
