import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Bench } from './usbhost.js';
import { parseHex, toHex, patchFirmware } from '../src/hex.js';
import { assignWiring, buildConfig } from '../src/wiring.js';
import { PRESETS } from '../src/presets.js';
import { codeOf, CUSTOM } from '../src/keycodes.js';

const fw = parseHex(readFileSync(new URL('../assets/firmware.hex', import.meta.url), 'utf8'));
const boot = p => { const w = assignWiring(p), bin = patchFirmware(fw, buildConfig(p, w)); assert.deepEqual(parseHex(toHex(bin)), bin); const b = new Bench(bin); b.cfg = w; b.applyKeys(); return { b, w }; };
const idx = (p, w, name) => { const k = p.keys.find(q => q.base === codeOf(name)); return w.keys.find(q => q.id === k.id).idx; };

test('hex 往返不变', () => assert.deepEqual(parseHex(toHex(fw)), fw));

test('直连模式: 枚举 + 每个键 + 组合键 + 多媒体', () => {
  const p = PRESETS.macro.make(), { b, w } = boot(p), e = b.enumerate();
  assert.equal(w.mode, 'direct');
  assert.equal(e.dev.length, 18); assert.deepEqual(e.dev.slice(8, 12), [0xc0, 0x16, 0xdb, 0x27]);
  assert.deepEqual([e.cfg[14], e.cfg[15], e.cfg[16]], [3, 1, 1]); assert.equal(e.rep.length, 60); assert.equal(e.rep.at(-1), 0xc0);
  assert.equal(e.product, 'KEEBKIT');
  b.poll(30);
  for (const k of w.keys) {
    const code = p.keys.find(q => q.id === k.id).base;
    b.press(k.idx); const r = b.poll(30).at(-1); b.release(k.idx); const u = b.poll(30).at(-1);
    if (code >> 12) { assert.deepEqual(r, [2, code & 255, (code & 0xfff) >> 8]); assert.deepEqual(u, [2, 0, 0]); }
    else { assert.deepEqual(r, [1, code >> 8, code & 255, 0, 0, 0, 0, 0]); assert.deepEqual(u, [1, 0, 0, 0, 0, 0, 0, 0]); }
  }
});

test('矩阵模式: 45 键逐个正确, 6 键同按无鬼键, Fn 层, 去抖, BIOS 协议', () => {
  const p = PRESETS.compact.make(), { b, w } = boot(p); b.enumerate(); b.poll(30);
  assert.equal(w.mode, 'matrix');
  for (const k of w.keys) {
    const code = p.keys.find(q => q.id === k.id).base; if (code === 0x2000) continue;
    b.press(k.idx); const r = b.poll(20).at(-1); b.release(k.idx); b.poll(20);
    assert.deepEqual(r, code >= 0xe0 ? [1, 1 << (code & 7), 0, 0, 0, 0, 0, 0] : [1, 0, code, 0, 0, 0, 0, 0]);
  }
  const six = ['Q', 'W', 'A', 'S', 'Z', 'X'];
  b.press(...six.map(n => idx(p, w, n))); assert.deepEqual(b.poll(40).at(-1).slice(2).sort(), six.map(codeOf).sort()); b.release(...six.map(n => idx(p, w, n))); b.poll(40);
  // Fn+Q = 1; 先松 Fn 再松 Q 不卡键
  const F = idx(p, w, 'Fn 层'), Q = idx(p, w, 'Q');
  b.press(F); b.poll(20); b.press(Q); assert.equal(b.poll(30).at(-1)[2], codeOf('1'));
  b.release(F); b.poll(20); b.release(Q); assert.equal(b.poll(30).at(-1)[2], 0);
  b.press(Q); assert.equal(b.poll(30).at(-1)[2], codeOf('Q')); b.release(Q); b.poll(30);
  // 2ms 毛刺应被滤掉
  b.press(Q); b.ms(2); b.release(Q); assert.equal(b.poll(40).length, 0);
  b.control(0x21, 0x0b, 0, 0, 0); b.press(Q); assert.deepEqual(b.poll(30).at(-1), [0, 0, codeOf('Q'), 0, 0, 0, 0, 0]);
});

test('串口模式: 帧格式、波特率、心跳、按键、Fn、矩阵, 且不驱动 D2/D4', async () => {
  for (const make of [PRESETS.macro.make, PRESETS.compact.make]) {
    const p = { ...make(), link: 'serial' }; p.keys[0].base = CUSTOM; p.keys[1].base = CUSTOM + 31; const { b, w } = boot(p), log = [];
    const frames = () => { const o = [], s = b.serial.splice(0, b.serial.length - b.serial.length % 10); log.push(s);   /* 半截帧留到下次 */ for (let i = 0; i + 10 <= s.length; i += 10) { const f = s.slice(i, i + 10); assert.equal(f[0], 0xa5); assert.equal(f.reduce((x, y) => x + y, 0) & 255, 255); o.push(f); } return o; };
    b.ms(450); assert.equal(b.usart.baudRate, 117647);           // 与 Arduino 的 115200 设定相同
    const h = frames().filter(f => f[1] === 0); assert.ok(h.length >= 2); assert.equal(String.fromCharCode(...h[0].slice(2, 8)), 'KBKIT1');
    for (const k of w.keys) {
      const c = p.keys.find(q => q.id === k.id).base; if (c === 0x2000) continue;
      const t = c >> 12 ? 2 : 1, want = c >> 12 ? [c & 255, (c & 0xfff) >> 8] : c >= 0xe0 && c < 0x100 ? [1 << (c & 7), 0] : [c >> 8, c & 255];
      b.press(k.idx); b.ms(12); assert.deepEqual(frames().filter(f => f[1] === t).at(-1).slice(2, 4), want);
      b.release(k.idx); b.ms(12); assert.deepEqual(frames().filter(f => f[1] === t).at(-1).slice(2, 9), [0, 0, 0, 0, 0, 0, 0]);
    }
    assert.equal(b.cpu.data[0x2a] & 0x14, 0);
    if (process.env.DUMP && p.keys.length < 20) (await import('node:fs')).writeFileSync(process.env.DUMP, JSON.stringify(log));
  }
});
