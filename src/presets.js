import { defaultProject, makeKey } from './model.js';
import { codeOf as c } from './keycodes.js';
const K = (x, y, w, h, base, o = {}) => makeKey(x, y, w, h, { base: typeof base === 'string' ? c(base) : base, ...o });
const INK = '#f4f1ea', DARK = '#3b3d42', ACC = '#d9674a', MID = '#cfcabf';
export const PRESETS = {
  macro: { title: '宏键盘 3×3', make: () => { const p = { ...defaultProject(), name: 'macropad', w: 60, d: 60 };
    [['复制', 0x106, 'COPY'], ['粘贴', 0x119, 'PSTE'], ['撤销', 0x11d, 'UNDO'], [0, c('上一曲')], [0, c('播放/暂停')], [0, c('下一曲')], [0, c('音量 −')], [0, c('静音')], [0, c('音量 +')]]
      .forEach(([, b, l], i) => p.keys.push(K(i % 3 * 20, (i / 3 | 0) * 20, 20, 20, b, { label: l || '', ...(i === 4 ? { color: ACC, ink: INK } : {}) }))); return p; } },
  numpad: { title: '数字小键盘', make: () => { const p = { ...defaultProject(), name: 'numpad', w: 80, d: 100 }, d = { color: DARK, ink: INK };
    p.keys = [K(0, 0, 20, 20, 'Num Lock', d), K(20, 0, 20, 20, '小键盘 /', d), K(40, 0, 20, 20, '小键盘 *', d), K(60, 0, 20, 20, '小键盘 -', d),
      ...['7', '8', '9', '4', '5', '6', '1', '2', '3'].map((n, i) => K(i % 3 * 20, 20 + (i / 3 | 0) * 20, 20, 20, '小键盘 ' + n)),
      K(60, 20, 20, 40, '小键盘 +', d), K(60, 60, 20, 40, '小键盘 Enter', { color: ACC, ink: INK }), K(0, 80, 40, 20, '小键盘 0'), K(40, 80, 20, 20, '小键盘 .')]; return p; } },
  compact: { title: '紧凑 45 键', make: () => { const p = { ...defaultProject(), name: 'compact45', w: 240, d: 80 }, m = { color: MID }, a = { color: ACC, ink: INK };
    const row = (y, list) => { let x = 0; for (const [n, w = 20, o] of list) { p.keys.push(K(x, y, w, 20, n, o)); x += w; } };
    const Q = s => [...s].map(q => [q]);
    row(0, [['Esc', 20, a], ...Q('QWERTYUIOP'), ['Backspace', 20, m]]);
    row(20, [['Tab', 20, m], ...Q("ASDFGHJKL;'")]);
    row(40, [['左 Shift', 20, m], ...Q('ZXCVBNM,./'), ['Enter', 20, a]]);
    row(60, [['左 Ctrl', 20, m], ['左 Win/⌘', 20, m], ['左 Alt', 20, m], ['Fn 层', 20, m], ['Space', 80], ['←', 20, m], ['↓', 20, m], ['↑', 20, m], ['→', 20, m]]);
    const fn = (b, f) => { const k = p.keys.find(q => q.base === c(b)); if (k) k.fn = c(f); };
    [...'QWERTYUIOP'].forEach((q, i) => fn(q, '1234567890'[i])); fn('A', '`'); fn('S', '-'); fn('D', '='); fn('F', '['); fn('G', ']'); fn('H', '\\'); fn('Backspace', 'Delete');
    fn('←', 'Home'); fn('→', 'End'); fn('↑', 'Page Up'); fn('↓', 'Page Down'); fn('M', '静音'); fn(',', '音量 −'); fn('.', '音量 +'); return p; } },
  blank: { title: '空白画布', make: () => ({ ...defaultProject(), name: 'my-keyboard', w: 100, d: 60 }) },
};
