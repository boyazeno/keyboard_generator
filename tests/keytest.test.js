import test from 'node:test'; import assert from 'node:assert/strict'; import { litKeys, snapName } from '../src/keytest.js';
const K = (id, base, fn = 0) => ({ id, base, fn }), s = (Mods, Keys = [], Media = 0) => ({ Mods, Keys, Media }), lit = (k, st) => [...litKeys(k, st)].sort().join();
test('按键测试: 状态对应到正确的键', () => {
  const k = [K('copy', 0x106), K('c', 0x06), K('ctrl', 0xe0), K('mute', 0x10e2), K('fn', 0x2000), K('x', 0x1b, 0x4c), K('none', 0), K('shiftonly', 0x200)];
  assert.equal(lit(k, s(0, [6])), 'c'); assert.equal(lit(k, s(1, [6])), 'copy'); assert.equal(lit(k, s(1)), 'ctrl'); assert.equal(lit(k, s(0, [], 0xe2)), 'mute');
  assert.equal(lit(k, s(0, [0x4c])), 'x'); assert.equal(lit(k, s(0, [6, 0x1b])), 'c,x'); assert.equal(lit(k, s(0)), ''); assert.equal(lit(k, s(2)), 'shiftonly');
  assert.equal(lit([K('ctrl', 0xe0), K('c', 6)], s(1, [6])), 'c,ctrl'); assert.equal(snapName(s(1, [6])), '左 Ctrl+C');
});
