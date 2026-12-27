import test from 'node:test';
import assert from 'node:assert/strict';
import { assignWiring } from '../src/wiring.js';
import { defaultProject, makeKey, loadProject, projectProblems } from '../src/model.js';
import { PRESETS } from '../src/presets.js';
test('1-64 键、规则/错落布局: 引脚与索引都不冲突', () => {
  for (const jitter of [0, 1]) for (let n = 1; n <= 64; n++) {
    const p = { ...defaultProject(), w: 400, d: 200 };
    for (let i = 0; i < n; i++) p.keys.push(makeKey(i % 13 * 28 + (i % 3) * jitter, (i / 13 | 0) * 38 + (i * 7 % 18) * jitter, 20, 20));
    const w = assignWiring(p), pins = [...w.rows, ...w.cols];
    assert.equal(new Set(w.keys.map(k => k.idx)).size, n); assert.equal(new Set(pins).size, pins.length);
    assert.ok(!pins.some(x => [0, 1, 2, 4].includes(x) || x > 19)); assert.ok(w.keys.every(k => k.col < w.cols.length && (w.mode === 'direct' || k.row < w.rows.length)));
  }
});
test('项目文件往返与恶意输入', () => {
  for (const { make } of Object.values(PRESETS)) { const p = make(), q = loadProject(JSON.parse(JSON.stringify(p))); assert.deepEqual(q.keys.map(k => k.runs), p.keys.map(k => k.runs)); if (p.keys.length) assert.deepEqual(projectProblems(q), []); }
  assert.throws(() => loadProject({}));
  const q = loadProject({ w: 1e9, d: 'x', keys: [{ runs: [[0, 0, 1e9]], color: '"><script>', base: 'zz' }, null].filter(Boolean) });
  assert.equal(q.w, 400); assert.equal(q.keys.length, 0);
  const a = loadProject({ keys: [], actions: [{ slot: 3, name: 'x', script: 'a\nb' }, { slot: 3 }, { slot: 32 }, { slot: -1 }, null, 5] }).actions; assert.deepEqual(a, [{ slot: 3, name: 'x', script: 'a\nb' }]); assert.deepEqual(loadProject({ keys: [] }).actions, []);
});
