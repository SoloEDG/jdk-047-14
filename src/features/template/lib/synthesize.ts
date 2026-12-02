import type {
  Boundary,
  CountingMode,
  Grid,
  SamplingTemplate,
  WeightedInterval,
} from '../../../shared/types';
import { directionOfOffset, templateFromTaps } from '../model/template';
import { intervalContains, projectOffset } from './sample';
import { verifyLocks, type VerificationReport } from './verify';

export interface SolveLock {
  x: number;
  y: number;
  expected: 0 | 1;
}

export interface SynthesizeOptions {
  size: number;
  grid: Grid;
  /** 全部观测格：求解的是“同一个共享模板”，不允许逐格各选模板 */
  locks: SolveLock[];
  boundary: Boundary;
  counting?: CountingMode;
  /** 每个偏移允许的整数权候选，默认 ±1（带符号） */
  weights?: number[];
  /** 最多搜索的抽头数，默认 4 */
  maxTaps?: number;
  /**
   * true（默认高级行为）：允许求解器按分支自动拟合出生/存活区间；
   * false：严格使用 birthInterval / surviveInterval 作为规则阈值。
   * 工作台默认走固定区间（与编辑器里的区间一致）。
   */
  autoFit?: boolean;
  birthInterval?: WeightedInterval | null;
  surviveInterval?: WeightedInterval | null;
  /** 穷举节点预算，超出后转贪心并标记 minimal=false */
  nodeBudget?: number;
  /** 是否同时计算每个观测格单独求解的结果（用于“各自合法却无法共用”对照） */
  individual?: boolean;
}

export interface AliasNote {
  lockX: number;
  lockY: number;
  sx: number;
  sy: number;
  sourceIndex: number;
  tapIds: string[];
  netWeight: number;
  canceled: boolean;
}

export interface IndividualSolution {
  x: number;
  y: number;
  expected: 0 | 1;
  ok: boolean;
  tapCount: number;
  minimal: boolean;
  template: SamplingTemplate | null;
  message: string;
}

export interface SynthesisResult {
  ok: boolean;
  /** 找到的共享模板（已写入区间与计数语义）；失败时为 null */
  template: SamplingTemplate | null;
  tapCount: number;
  /** 是否在候选空间内完成升 k 穷举、证明抽头数最少 */
  minimal: boolean;
  truncated: boolean;
  checkedNodes: number;
  message: string;
  /** 对结果模板在全部锁定上的真实棋盘复验 */
  report: VerificationReport | null;
  /** 仍冲突的观测（含零抽头基线预测） */
  conflictLocks: Array<SolveLock & { sum: number; predicted: 0 | 1 }>;
  /** 每个观测格单独求解的对照结果 */
  individual: IndividualSolution[];
  /** 结果模板在各锁定格上发生的环绕/边界同格投影 */
  aliases: AliasNote[];
}

interface CandidateRep {
  dx: number;
  dy: number;
  weight: number;
  /** 对每个锁定格的和贡献 = weight * 投影源格值 */
  vector: number[];
}
interface OffsetGroup {
  /** 规范偏移（wrap 下为居中代表，便于旋转与展示） */
  dx: number;
  dy: number;
  reps: CandidateRep[];
}
interface SearchOutcome {
  reps: CandidateRep[];
  k: number;
  minimal: boolean;
  truncated: boolean;
  checkedNodes: number;
}

const DEFAULT_WEIGHTS = [1, -1];

function centeredClass(classValue: number, size: number): number {
  return classValue > size / 2 ? classValue - size : classValue;
}

function buildGroups(options: Required<Pick<SynthesizeOptions, 'size' | 'grid' | 'locks' | 'boundary'>> & {
  weights: number[];
}): OffsetGroup[] {
  const { size, grid, locks, boundary, weights } = options;
  const rawOffsets: Array<{ rawDx: number; rawDy: number; dx: number; dy: number }> = [];
  if (boundary === 'wrap') {
    for (let rawDy = 0; rawDy < size; rawDy++) {
      for (let rawDx = 0; rawDx < size; rawDx++) {
        rawOffsets.push({ rawDx, rawDy, dx: centeredClass(rawDx, size), dy: centeredClass(rawDy, size) });
      }
    }
  } else {
    for (let dy = -(size - 1); dy <= size - 1; dy++) {
      for (let dx = -(size - 1); dx <= size - 1; dx++) {
        rawOffsets.push({ rawDx: dx, rawDy: dy, dx, dy });
      }
    }
  }

  const groups: OffsetGroup[] = [];
  for (const offset of rawOffsets) {
    const sourceValues = locks.map(lock => {
      const projected = projectOffset(lock.x, lock.y, offset.rawDx, offset.rawDy, size, boundary);
      return projected.sourceIndex === null ? 0 : grid[projected.sourceIndex] === 1 ? 1 : 0;
    });
    // 所有锁定格在该偏移下都取到空源格 → 任何权都无贡献，跳过
    if (!sourceValues.some(value => value === 1)) continue;
    const uniqueWeights = [...new Set(weights)].filter(w => Number.isInteger(w) && w !== 0);
    const reps: CandidateRep[] = uniqueWeights.map(weight => ({
      dx: offset.dx,
      dy: offset.dy,
      weight,
      vector: sourceValues.map(value => weight * value),
    }));
    groups.push({ dx: offset.dx, dy: offset.dy, reps });
  }

  // 确定性排序：特征覆盖越广越优先，其次偏移越近、坐标字典序
  groups.sort((a, b) => {
    const nonzeroA = a.reps[0].vector.filter(v => v !== 0).length;
    const nonzeroB = b.reps[0].vector.filter(v => v !== 0).length;
    if (nonzeroB !== nonzeroA) return nonzeroB - nonzeroA;
    const radiusA = Math.abs(a.dx) + Math.abs(a.dy);
    const radiusB = Math.abs(b.dx) + Math.abs(b.dy);
    if (radiusA !== radiusB) return radiusA - radiusB;
    if (a.dx !== b.dx) return a.dx - b.dx;
    return a.dy - b.dy;
  });
  return groups;
}

interface FitContext {
  autoFit: boolean;
  birth: WeightedInterval;
  survive: WeightedInterval;
}

function branchOf(lock: SolveLock, grid: Grid, size: number): 'birth' | 'survive' {
  return grid[lock.y * size + lock.x] === 1 ? 'survive' : 'birth';
}

/** 自动拟合：每分支用“正例和的最紧连续区间”，并要求所有反例落在区间外 */
function fitInterval(sums: number[], locks: SolveLock[], wanted: 0 | 1): WeightedInterval {
  const positive = sums.filter((_, i) => locks[i].expected === wanted);
  if (positive.length > 0) return { min: Math.min(...positive), max: Math.max(...positive) };
  const negatives = sums.filter((_, i) => locks[i].expected !== wanted);
  const base = negatives.length > 0 ? Math.min(...negatives) : 0;
  return { min: base - 1, max: base - 1 };
}

interface Feasibility {
  feasible: boolean;
  predicted: number[];
  birth: WeightedInterval;
  survive: WeightedInterval;
  /** 满足的锁定数（贪心打分用） */
  correct: number;
}

function evaluateSums(sums: number[], locks: SolveLock[], grid: Grid, size: number, ctx: FitContext): Feasibility {
  let birth = ctx.birth;
  let survive = ctx.survive;
  if (ctx.autoFit) {
    // 分支内混合期望时，拟合区间由 expected=1 的锁定决定
    const birthLocks = locks.map((lock, i) => ({ lock, i })).filter(({ lock }) => branchOf(lock, grid, size) === 'birth');
    const surviveLocks = locks.map((lock, i) => ({ lock, i })).filter(({ lock }) => branchOf(lock, grid, size) === 'survive');
    const birthSums = birthLocks.map(({ i }) => sums[i]);
    const surviveSums = surviveLocks.map(({ i }) => sums[i]);
    birth = fitInterval(birthSums, birthLocks.map(({ lock }) => lock), 1);
    survive = fitInterval(surviveSums, surviveLocks.map(({ lock }) => lock), 1);
  }
  const predicted: number[] = locks.map((lock, i) => {
    const interval = branchOf(lock, grid, size) === 'birth' ? birth : survive;
    return intervalContains(interval, sums[i]) ? 1 : 0;
  });
  const correct = predicted.reduce<number>((total, pred, i) => total + (pred === locks[i].expected ? 1 : 0), 0);
  return { feasible: correct === locks.length, predicted, birth, survive, correct };
}

/** 升 k 穷举：k 从 0 开始，第一个可行 k 即候选空间内的最少抽头数 */
function exhaustiveSearch(
  groups: OffsetGroup[],
  locks: SolveLock[],
  grid: Grid,
  size: number,
  ctx: FitContext,
  maxTaps: number,
  budget: number,
): SearchOutcome {
  const sums = new Array<number>(locks.length).fill(0);
  let checkedNodes = 0;
  let truncated = false;
  let found: CandidateRep[] | null = null;

  const walk = (k: number, startGroup: number, depth: number, chosen: CandidateRep[]): boolean => {
    if (found) return true;
    if (++checkedNodes > budget) { truncated = true; return true; }
    if (depth === k) {
      const verdict = evaluateSums(sums, locks, grid, size, ctx);
      if (verdict.feasible) {
        found = [...chosen];
        return true;
      }
      return false;
    }
    const remaining = k - depth;
    for (let g = startGroup; g <= groups.length - remaining; g++) {
      for (const rep of groups[g].reps) {
        for (let i = 0; i < locks.length; i++) sums[i] += rep.vector[i];
        chosen.push(rep);
        const stop = walk(k, g + 1, depth + 1, chosen);
        chosen.pop();
        for (let i = 0; i < locks.length; i++) sums[i] -= rep.vector[i];
        if (stop || found) return true;
        if (truncated) return true;
      }
    }
    return false;
  };

  for (let k = 0; k <= maxTaps; k++) {
    walk(k, 0, 0, []);
    if (found) return { reps: found, k, minimal: true, truncated: false, checkedNodes };
    if (truncated) break;
  }
  return { reps: [], k: -1, minimal: false, truncated, checkedNodes };
}

/** 预算耗尽时的确定性前向贪心兜底 */
function greedySearch(
  groups: OffsetGroup[],
  locks: SolveLock[],
  grid: Grid,
  size: number,
  ctx: FitContext,
  maxTaps: number,
): SearchOutcome {
  const sums = new Array<number>(locks.length).fill(0);
  const chosen: CandidateRep[] = [];
  const usedGroups = new Set<number>();
  for (let step = 0; step < maxTaps; step++) {
    let best: { groupIndex: number; rep: CandidateRep; verdict: Feasibility } | null = null;
    for (let g = 0; g < groups.length; g++) {
      if (usedGroups.has(g)) continue;
      for (const rep of groups[g].reps) {
        for (let i = 0; i < locks.length; i++) sums[i] += rep.vector[i];
        const verdict = evaluateSums(sums, locks, grid, size, ctx);
        for (let i = 0; i < locks.length; i++) sums[i] -= rep.vector[i];
        if (!best || verdict.correct > best.verdict.correct ||
          (verdict.correct === best.verdict.correct && Math.abs(rep.weight) < Math.abs(best.rep.weight)) ||
          (verdict.correct === best.verdict.correct && Math.abs(rep.weight) === Math.abs(best.rep.weight) && g < best.groupIndex)) {
          best = { groupIndex: g, rep, verdict };
        }
      }
    }
    if (!best) break;
    for (let i = 0; i < locks.length; i++) sums[i] += best.rep.vector[i];
    chosen.push(best.rep);
    usedGroups.add(best.groupIndex);
    const verdict = evaluateSums(sums, locks, grid, size, ctx);
    if (verdict.feasible) break;
  }
  return { reps: chosen, k: chosen.length, minimal: false, truncated: false, checkedNodes: 0 };
}

function collectAliases(template: SamplingTemplate, locks: SolveLock[], size: number, boundary: Boundary): AliasNote[] {
  const notes: AliasNote[] = [];
  for (const lock of locks) {
    const groupMap = new Map<number, AliasNote>();
    for (const tap of template.taps) {
      const projected = projectOffset(lock.x, lock.y, tap.dx, tap.dy, size, boundary);
      if (projected.sourceIndex === null || projected.sx === null || projected.sy === null) continue;
      let note = groupMap.get(projected.sourceIndex);
      if (!note) {
        note = {
          lockX: lock.x, lockY: lock.y, sx: projected.sx, sy: projected.sy,
          sourceIndex: projected.sourceIndex, tapIds: [], netWeight: 0, canceled: false,
        };
        groupMap.set(projected.sourceIndex, note);
      }
      note.tapIds.push(tap.id);
      note.netWeight += tap.weight;
    }
    for (const note of groupMap.values()) {
      // 只汇报多个抽头投影到同一实际格的别名组
      if (note.tapIds.length >= 2) {
        note.canceled = note.netWeight === 0;
        notes.push(note);
      }
    }
  }
  return notes;
}

function solveSet(
  locks: SolveLock[],
  options: SynthesizeOptions,
  budget: number,
): { outcome: SearchOutcome; ctx: FitContext } {
  const weights = options.weights && options.weights.length ? options.weights : DEFAULT_WEIGHTS;
  const autoFit = options.autoFit !== false || !options.birthInterval || !options.surviveInterval;
  const ctx: FitContext = {
    autoFit,
    birth: options.birthInterval ? { ...options.birthInterval } : { min: 1, max: 3 },
    survive: options.surviveInterval ? { ...options.surviveInterval } : { min: 1, max: 4 },
  };
  const groups = buildGroups({ size: options.size, grid: options.grid, locks, boundary: options.boundary, weights });
  const maxTaps = Math.max(0, options.maxTaps ?? 4);
  const exact = exhaustiveSearch(groups, locks, options.grid, options.size, ctx, maxTaps, budget);
  if (exact.reps.length > 0 || exact.k === 0) {
    // k=0 可行时 found=[] 且 k=0
    return { outcome: exact, ctx };
  }
  const greedy = greedySearch(groups, locks, options.grid, options.size, ctx, maxTaps);
  // 贪心仅作预算耗尽时的兜底；是否被截断以穷举阶段的预算标志为准
  return { outcome: { ...greedy, checkedNodes: exact.checkedNodes, truncated: exact.truncated }, ctx };
}

/**
 * 联合求解：为全部观测格寻找同一个共享取样模板，使锁定结果在当前真实棋盘上成立，
 * 并在候选偏移/权空间内尽量取最少抽头。
 */
export function synthesizeTemplate(options: SynthesizeOptions): SynthesisResult {
  const { size, grid, locks, boundary } = options;
  const counting: CountingMode = options.counting ?? 'taps';
  const base: SynthesisResult = {
    ok: false, template: null, tapCount: 0, minimal: false, truncated: false,
    checkedNodes: 0, message: '', report: null, conflictLocks: [], individual: [], aliases: [],
  };
  if (locks.length === 0) {
    return { ...base, message: '请先在观测地图上锁定至少一个观测格的下一代结果。' };
  }
  if (!grid || grid.length !== size * size) {
    return { ...base, message: '当前棋盘尺寸与网格数据不一致，无法求解。' };
  }

  const budget = options.nodeBudget ?? 400_000;
  const { outcome, ctx } = solveSet(locks, options, budget);
  const checkedNodes = outcome.checkedNodes;

  // 用最终选中的抽头重建求和，判定是否真的满足（穷举成功必然满足；贪心需复验）
  const sums = new Array<number>(locks.length).fill(0);
  for (const rep of outcome.reps) {
    for (let i = 0; i < locks.length; i++) sums[i] += rep.vector[i];
  }
  const verdict = evaluateSums(sums, locks, grid, size, ctx);

  const individual: IndividualSolution[] = [];
  if (options.individual) {
    for (const lock of locks) {
      const single = solveSet([lock], { ...options, maxTaps: Math.min(options.maxTaps ?? 4, 3), nodeBudget: 60_000 }, 60_000);
      const singleSum = single.outcome.reps.reduce((total, rep) => total + (rep.vector[0] ?? 0), 0);
      const sVerdict = evaluateSums([singleSum], [lock], grid, size, single.ctx);
      const tpl = templateFromTaps(
        single.outcome.reps.map(r => ({ dx: r.dx, dy: r.dy, weight: r.weight })),
        counting, sVerdict.birth, sVerdict.survive,
      );
      individual.push({
        x: lock.x, y: lock.y, expected: lock.expected,
        ok: sVerdict.feasible, tapCount: single.outcome.reps.length,
        minimal: single.outcome.minimal && !single.outcome.truncated,
        template: tpl,
        message: sVerdict.feasible
          ? `单格可由 ${tpl.taps.length} 个抽头满足`
          : '单格在搜索空间内无解',
      });
    }
  }

  if (!verdict.feasible) {
    const conflictLocks = locks.map((lock, i) => ({ ...lock, sum: sums[i], predicted: verdict.predicted[i] as 0 | 1 }))
      .filter(item => item.predicted !== item.expected);
    return {
      ...base,
      checkedNodes,
      truncated: outcome.truncated,
      conflictLocks,
      individual,
      message: outcome.truncated
        ? '搜索预算内未能找到满足全部锁定的共享模板，已列出冲突观测；可增大抽头上限或放宽区间。'
        : '在候选远邻与权值范围内，不存在同时满足全部观测锁定的共享模板（逐格各自可行也不能拼成一个规则）。',
    };
  }

  const template = templateFromTaps(
    outcome.reps.map(rep => ({ dx: rep.dx, dy: rep.dy, weight: rep.weight })),
    counting,
    verdict.birth,
    verdict.survive,
  );
  // 求解后必须回到真实棋盘与所选计数语义复验（含环绕投影）
  const report = verifyLocks(grid, size, template, locks.map((lock, i) => ({
    id: `solve-${i}`, x: lock.x, y: lock.y, expected: lock.expected,
  })), boundary);
  const aliases = collectAliases(template, locks, size, boundary);
  const allPass = report?.allPass ?? false;
  const message = outcome.minimal
    ? `已找到满足全部 ${locks.length} 个锁定的共用模板：${template.taps.length} 个抽头，升 k 穷举证明为最少（检查 ${checkedNodes} 个组合）。`
    : `已找到 ${template.taps.length} 个抽头的共用模板（搜索预算内的贪心结果，未完成最少性证明），已在真实棋盘复验。`;

  return {
    ok: allPass,
    template: allPass ? template : null,
    tapCount: template.taps.length,
    minimal: outcome.minimal,
    truncated: outcome.truncated,
    checkedNodes,
    message: allPass ? message : '求解结果在真实棋盘复验时未通过，可能是计数语义/投影差异，请查看冲突观测。',
    report,
    conflictLocks: allPass ? [] : (report?.conflicts.map(c => ({
      x: c.x, y: c.y, expected: c.expected, sum: c.sum, predicted: c.predicted,
    })) ?? []),
    individual,
    aliases,
  };
}

/** 供 UI/测试复用：把求解出的偏移方向补齐（templateFromTaps 已自动推断，这里保留显式入口） */
export function directionForSolvedTap(dx: number, dy: number) {
  return directionOfOffset(dx, dy);
}
