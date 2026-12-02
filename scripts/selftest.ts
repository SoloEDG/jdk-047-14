/**
 * 模板特性自测：npx tsx scripts/selftest.ts
 * 不依赖测试框架，使用 node:assert；覆盖演化兼容、环绕投影、计数语义、
 * 相消来源、旋转复验、联合最少求解、录制校验与旧曲目重演。
 */
import assert from 'node:assert/strict';
import { evolve } from '../src/features/grid/lib/evolve';
import { sampleCell, projectOffset } from '../src/features/template/lib/sample';
import { verifyLocks } from '../src/features/template/lib/verify';
import { synthesizeTemplate } from '../src/features/template/lib/synthesize';
import {
  createDefaultTemplate, makeTap, rotateTemplate, templateFromTaps, normalizeTemplate,
} from '../src/features/template/model/template';
import { buildDemoScenario } from '../src/features/template/model/demoScenario';
import { createTake, appendFrame } from '../src/features/recording/model/take';
import { validatePerformance } from '../src/features/recording/lib/validate';
import { mapEvents } from '../src/features/mapping/lib/mapEvents';
import { defaultVoices } from '../src/features/mapping/model/voices';
import { gridHash } from '../src/shared/grid';
import type { Rule } from '../src/shared/types';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (error) {
    console.error(`  ✗ ${name}`);
    throw error;
  }
}

function gridWith(size: number, alive: Array<[number, number]>): number[] {
  const grid = new Array<number>(size * size).fill(0);
  for (const [x, y] of alive) grid[y * size + x] = 1;
  return grid;
}

console.log('1. 经典八邻域演化与旧规则兼容');
await test('B3/S23 闪烁器横→竖，事件与哈希稳定', () => {
  const size = 5;
  const grid = gridWith(size, [[1, 2], [2, 2], [3, 2]]);
  const rule: Rule = { birth: [3], survive: [2, 3], boundary: 'wrap' };
  const out = evolve(grid, size, rule);
  assert.equal(out.grid[1 * size + 2], 1); // (2,1)
  assert.equal(out.grid[2 * size + 2], 1); // (2,2)
  assert.equal(out.grid[3 * size + 2], 1); // (2,3)
  assert.equal(out.grid[2 * size + 1], 0); // (1,2) 消亡
  assert.equal(out.grid[2 * size + 3], 0); // (3,2) 消亡
  assert.ok(out.events.some(e => e.kind === 'birth'));
  assert.equal(gridHash(out.grid), gridHash(JSON.parse(JSON.stringify(out.grid))));
});

console.log('2. 真实棋盘投影与环绕别名');
await test('wrap 下 (1,0) 与 (25,0) 在 24 棋盘投到同一格', () => {
  const size = 24;
  const grid = gridWith(size, [[5, 0]]);
  assert.deepEqual(projectOffset(4, 0, 1, 0, size, 'wrap'), { sx: 5, sy: 0, sourceIndex: 5, inside: true });
  assert.deepEqual(projectOffset(4, 0, 25, 0, size, 'wrap'), { sx: 5, sy: 0, sourceIndex: 5, inside: true });
  const wall = projectOffset(4, 0, 25, 0, size, 'wall');
  assert.equal(wall.inside, false);
  assert.equal(wall.sourceIndex, null);
});

await test('taps 语义：别名抽头逐计累加（+1,+1 → 和 2）且保留彼此来源', () => {
  const size = 24;
  const grid = gridWith(size, [[5, 0]]);
  const template = normalizeTemplate({
    counting: 'taps',
    taps: [makeTap(1, 0, 1), makeTap(25, 0, 1)],
    birth: { min: 1, max: 3 }, survive: { min: 1, max: 4 },
  })!;
  const sample = sampleCell(grid, size, 4, 0, template, 'wrap');
  assert.equal(sample.sum, 2);
  assert.equal(sample.contributions.length, 2);
  assert.ok(sample.contributions.every(c => c.sourceIndex === 5));
  assert.equal(sample.contributions[0].aliasedTapIds.length, 1);
  assert.equal(sample.groups.length, 1);
  assert.equal(sample.groups[0].netWeight, 2);
});

await test('cells 语义：同格权重求净和；+1/-1 相消为 0 但原始来源全保留', () => {
  const size = 24;
  const grid = gridWith(size, [[5, 0], [6, 0]]);
  const template = normalizeTemplate({
    counting: 'cells',
    taps: [makeTap(1, 0, 1), makeTap(25, 0, -1), makeTap(2, 0, 1)],
    birth: { min: 1, max: 3 }, survive: { min: 1, max: 4 },
  })!;
  const sample = sampleCell(grid, size, 4, 0, template, 'wrap');
  // 同格 (5,0) 上 +1 与 -1 净和 0；(2,0) 抽头读 (6,0) 活格贡献 +1
  assert.equal(sample.sum, 1);
  const aliasGroup = sample.groups.find(g => g.sourceIndex === 5)!;
  assert.equal(aliasGroup.netWeight, 0);
  assert.equal(aliasGroup.canceled, true);
  assert.equal(aliasGroup.tapIds.length, 2);
  assert.equal(sample.contributions.length, 3, '相消后仍保留三个原始抽头来源');
  const canceledRows = sample.contributions.filter(c => c.sourceIndex === 5);
  assert.deepEqual(canceledRows.map(c => c.raw).sort(), [-1, 1]);
});

await test('wall 边界越界抽头贡献 0 且标记 inside=false', () => {
  const size = 8;
  const grid = gridWith(size, [[0, 0]]);
  const template = templateFromTaps([{ dx: -1, dy: 0, weight: 5 }], 'taps', { min: 0, max: 9 }, { min: 0, max: 9 });
  const sample = sampleCell(grid, size, 0, 0, template, 'wall');
  assert.equal(sample.sum, 0);
  assert.equal(sample.contributions[0].inside, false);
});

console.log('3. 旋转与旋转后复验');
await test('旋转偏移与方向：东 (+1,0) 顺时针 90° → 南 (0,+1)，四圈还原', () => {
  const tap = makeTap(1, 0, 2);
  const once = rotateTemplate({ counting: 'taps', taps: [tap], birth: { min: 0, max: 9 }, survive: { min: 0, max: 9 } }, 1);
  assert.equal(once.taps[0].dx, 0);
  assert.equal(once.taps[0].dy, 1);
  assert.equal(once.taps[0].dir, 1);
  const four = rotateTemplate(once, 3);
  assert.equal(four.taps[0].dx, 1);
  assert.equal(four.taps[0].dy, 0);
  assert.equal(four.taps[0].dir, 0);
  assert.equal(four.taps[0].weight, 2); // 权重不随旋转改变
});

await test('旋转模板后锁定复验结果随真实投影更新', () => {
  const size = 24;
  const grid = gridWith(size, [[5, 0], [4, 5]]);
  const locks = [{ id: 'l1', x: 4, y: 0, expected: 1 as const }];
  // 初始：向东抽头读 (5,0)，出生区间 [1,1] → 通过
  const t0 = templateFromTaps([{ dx: 1, dy: 0, weight: 1 }], 'taps', { min: 1, max: 1 }, { min: 1, max: 1 });
  const r0 = verifyLocks(grid, size, t0, locks, 'wrap')!;
  assert.ok(r0.allPass);
  // 顺时针旋转后抽头向南：(4,1) 为空 → 和 0 → 冲突
  const t1 = rotateTemplate(t0, 1);
  const r1 = verifyLocks(grid, size, t1, locks, 'wrap')!;
  assert.equal(r1.allPass, false);
  assert.equal(r1.conflicts[0].sum, 0);
  // 再转三次回到原方向 → 重新通过
  const t2 = rotateTemplate(t1, 3);
  assert.ok(verifyLocks(grid, size, t2, locks, 'wrap')!.allPass);
});

console.log('4. 联合最少抽头求解');
await test('演示场景：求解器返回共享模板、抽头数最少且全部锁定复验通过', () => {
  const demo = buildDemoScenario(24);
  const result = synthesizeTemplate({
    size: 24, grid: demo.grid, locks: demo.locks.map(l => ({ x: l.x, y: l.y, expected: l.expected })),
    boundary: 'wrap', counting: 'taps', autoFit: false,
    birthInterval: demo.template.birth, surviveInterval: demo.template.survive,
    individual: true,
  });
  console.log('    演示求解:', result.ok, 'taps=', result.tapCount, 'minimal=', result.minimal, 'nodes=', result.checkedNodes, '|', result.message);
  assert.ok(result.ok, result.message);
  assert.ok(result.template);
  assert.ok(result.tapCount >= 1 && result.tapCount <= 2, `期望 1~2 抽头，实际 ${result.tapCount}`);
  assert.equal(result.minimal, true);
  assert.ok(result.report?.allPass);
  // 结果模板必须通过同一 verify 入口
  const recheck = verifyLocks(demo.grid, 24, result.template, demo.locks, 'wrap');
  assert.ok(recheck?.allPass);
  assert.ok(result.individual.length === 4);
});

await test('单抽头共享解场景：一个 (0,2)+ 抽头同时满足两个锁定', () => {
  const size = 24;
  // 两个锁定 (10,4) 与 (10,2)，同一向南 2 格偏移分别命中源 (10,6) 与 (10,4)
  const grid = gridWith(size, [[10, 6], [10, 4]]);
  const locks = [
    { x: 10, y: 4, expected: 1 as const },
    { x: 10, y: 2, expected: 1 as const },
  ];
  const result = synthesizeTemplate({
    size, grid, locks, boundary: 'wrap', autoFit: false,
    birthInterval: { min: 1, max: 1 }, surviveInterval: { min: 1, max: 1 },
  });
  console.log('    共享单抽头场景:', result.ok, result.tapCount, result.minimal, result.message);
  assert.ok(result.ok);
  assert.equal(result.tapCount, 1);
  assert.ok(result.minimal);
});

await test('固定过严区间 → 联合求解失败并给出冲突观测', () => {
  const demo = buildDemoScenario(24);
  const result = synthesizeTemplate({
    size: 24, grid: demo.grid, locks: demo.locks.map(l => ({ x: l.x, y: l.y, expected: l.expected })),
    boundary: 'wrap', autoFit: false,
    birthInterval: { min: 9, max: 9 }, surviveInterval: { min: 9, max: 9 }, maxTaps: 3,
  });
  assert.equal(result.ok, false);
  assert.ok(result.conflictLocks.length >= 1);
});

await test('空锁定返回提示而非异常', () => {
  const result = synthesizeTemplate({ size: 8, grid: new Array(64).fill(0), locks: [], boundary: 'wrap' });
  assert.equal(result.ok, false);
  assert.match(result.message, /至少一个/);
});

console.log('5. 模板进入录制、校验与重演');
await test('带模板的演出帧可通过校验，且用统一 evolve 复验哈希一致', () => {
  const demo = buildDemoScenario(24);
  const rule: Rule = { birth: [3], survive: [2, 3], boundary: 'wrap', template: demo.template };
  const voices = Array.from({ length: 4 }, (_, i) => ({
    name: `v${i}`, birth: 'bell' as const, death: 'pluck' as const, root: 60 + i, gain: 0.5, muted: false,
  }));
  const rhythm = { bpm: 108, gates: Array.from({ length: 4 }, () => Array.from({ length: 16 }, () => true)) };
  const doc = { size: 24, seed: [...demo.grid], rule, voices, rhythm };
  const output = evolve(demo.grid, 24, rule);
  let take = createTake(24);
  take = appendFrame(take, doc as never, demo.grid, 0, output.grid);
  assert.equal(take.frames.length, 1);
  // 校验不应抛错
  validatePerformance(JSON.parse(JSON.stringify(take)));
  const frame = take.frames[0];
  const replayed = evolve(frame.input, 24, frame.rule);
  assert.equal(gridHash(replayed.grid), frame.outputHash);
  assert.ok(frame.rule.template && frame.rule.template.taps.length === 2);
  assert.equal(frame.rule.template.counting, 'taps');
  assert.ok(frame.rule.template.taps.every(t => Number.isInteger(t.dir) && t.dir >= 0 && t.dir <= 3));
  assert.ok(frame.rule.template.taps.some(t => t.weight < 0));
});

await test('旧八邻域演出帧（无 template）仍通过校验并按原结果重演', () => {
  const size = 24;
  const grid = gridWith(size, [[12, 12], [11, 12], [13, 12], [12, 11], [12, 13]]); // 十字
  const legacyRule: Rule = { birth: [3], survive: [2, 3], boundary: 'wrap' };
  const output = evolve(grid, size, legacyRule);
  const legacyTake = {
    version: 1 as const, id: 'legacy-1', name: '旧曲目', created: new Date().toISOString(), size: 24,
    frames: [{
      generation: 0, input: grid, rule: legacyRule,
      voices: Array.from({ length: 4 }, (_, i) => ({ name: `v${i}`, birth: 'bell' as const, death: 'pluck' as const, root: 60 + i, gain: 0.5, muted: false })),
      rhythm: { bpm: 100, gates: Array.from({ length: 4 }, () => Array.from({ length: 16 }, () => true)) },
      outputHash: gridHash(output.grid),
    }],
  };
  validatePerformance(JSON.parse(JSON.stringify(legacyTake)));
  const replayed = evolve(legacyTake.frames[0].input, 24, legacyTake.frames[0].rule);
  assert.equal(gridHash(replayed.grid), legacyTake.frames[0].outputHash);
  assert.equal(legacyTake.frames[0].rule.template, undefined);
});

await test('默认模板结构完整且可驱动整盘演化产生事件', () => {
  const template = createDefaultTemplate();
  assert.ok(template.taps.length >= 3);
  assert.ok(template.taps.some(t => t.weight < 0));
  const grid = gridWith(24, [[4, 6], [6, 4], [10, 6], [22, 20], [2, 2], [21, 21]]);
  const rule: Rule = { birth: [3], survive: [2, 3], boundary: 'wrap', template };
  const out = evolve(grid, 24, rule);
  assert.equal(out.grid.length, 576);
  // 再演化一代不抛异常且长度正确
  const out2 = evolve(out.grid, 24, rule);
  assert.equal(out2.grid.length, 576);
});

console.log('6. 模板演化事件进入音高映射');
await test('模板产生的 CellEvent 经 mapEvents 映射为合法音符（区域/乐器/音高/声像）', () => {
  const demo = buildDemoScenario(24);
  const rule: Rule = { birth: [3], survive: [2, 3], boundary: 'wrap', template: demo.template };
  const out = evolve(demo.grid, 24, rule);
  assert.ok(out.events.length > 0, '演示模板在该棋盘上应产生状态变化事件');
  const notes = mapEvents(out.events, structuredClone(defaultVoices), 24);
  assert.ok(notes.length > 0, '事件应映射出音符');
  for (const note of notes) {
    assert.ok(note.region >= 0 && note.region <= 3);
    assert.ok(note.midi >= 24 && note.midi <= 108);
    assert.ok(['bell', 'pluck', 'bass', 'drum'].includes(note.instrument));
    assert.ok(note.pan >= -1 && note.pan <= 1);
    assert.ok(note.duration > 0);
  }
  // 被节奏门控后仍可过滤
  const gated = notes.filter(note => note.region === 0);
  assert.ok(Array.isArray(gated));
});

console.log(`\n全部 ${passed} 组自测通过 ✅`);
