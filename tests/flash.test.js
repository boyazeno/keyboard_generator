import test from 'node:test';
import assert from 'node:assert/strict';
import { flash } from '../src/flash.js';
// 旧版 57600 bootloader 模拟器
function fake({ baud = 57600, sig = [0x1e, 0x95, 0x0f], corrupt = false } = {}) {
  const mem = new Uint8Array(32768).fill(0xff); let b = 0, out = [], addr = 0; const s = { mem, closed: 0, left: false };
  return Object.assign(s, {
    async open(x) { b = x; }, async reset() { out = []; }, async close() { s.closed++; },
    async write(d) {
      if (b !== baud) return; d = [...d]; assert.equal(d.at(-1), 0x20); const ok = (...x) => out.push(0x14, ...x, 0x10);
      if (d[0] === 0x30 || d[0] === 0x50) ok(); else if (d[0] === 0x75) ok(...sig); else if (d[0] === 0x55) { addr = (d[1] | d[2] << 8) * 2; ok(); }
      else if (d[0] === 0x64) { const n = d[1] << 8 | d[2]; assert.equal(d.length, n + 5); mem.set(d.slice(4, 4 + n), addr); if (corrupt) mem[addr] ^= 1; ok(); }
      else if (d[0] === 0x74) ok(...mem.slice(addr, addr + (d[1] << 8 | d[2]))); else if (d[0] === 0x51) { s.left = true; ok(); }
    },
    async read(n) { if (out.length < n) throw new Error('timeout'); return out.splice(0, n); },
  });
}
const bin = Uint8Array.from({ length: 3333 }, (_, i) => i * 7 & 255);
test('自动识别旧 bootloader 并写入校验', async () => { const t = fake(); await flash(t, bin); assert.deepEqual(t.mem.slice(0, bin.length), bin); assert.ok(t.left); });
test('校验失败会报错并关闭串口', async () => { const t = fake({ corrupt: true }); await assert.rejects(flash(t, bin), /校验失败/); assert.ok(t.closed); });
test('芯片不符拒绝写入', async () => { const t = fake({ sig: [0x1e, 0x98, 1] }); await assert.rejects(flash(t, bin), /不是 ATmega328/); assert.ok(t.mem.every(v => v === 255)); });
test('连不上时给出提示', async () => { await assert.rejects(flash(fake({ baud: 9600 }), bin), /连不上/); });
