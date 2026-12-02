import type {
  Boundary,
  Grid,
  SamplingTemplate,
  TemplateTap,
  WeightedInterval,
} from '../../../shared/types';
import { normalizeTemplate } from '../model/template';

export interface ProjectedSource {
  /** 投影后的实际棋盘坐标（wall 且越界时为 null） */
  sx: number | null;
  sy: number | null;
  sourceIndex: number | null;
  inside: boolean;
}

/**
 * 把观测中心 (x,y) 加上抽头偏移后投影到“当前这一块”棋盘。
 * wrap：模 size 环绕，不同偏移可能投到同一格；
 * wall：越界即为空（不取样），不做环绕。
 * 注意：绝不在无限平面上合并偏移——一切合并都发生在投影之后。
 */
export function projectOffset(
  x: number,
  y: number,
  dx: number,
  dy: number,
  size: number,
  boundary: Boundary,
): ProjectedSource {
  if (boundary === 'wrap') {
    const sx = ((x + dx) % size + size) % size;
    const sy = ((y + dy) % size + size) % size;
    return { sx, sy, sourceIndex: sy * size + sx, inside: true };
  }
  const sx = x + dx;
  const sy = y + dy;
  if (sx < 0 || sx >= size || sy < 0 || sy >= size) {
    return { sx: null, sy: null, sourceIndex: null, inside: false };
  }
  return { sx, sy, sourceIndex: sy * size + sx, inside: true };
}

export interface TapContribution {
  tapId: string;
  dx: number;
  dy: number;
  weight: number;
  dir: TemplateTap['dir'];
  /** 投影到的实际棋盘格 */
  sx: number | null;
  sy: number | null;
  sourceIndex: number | null;
  inside: boolean;
  /** 源格当前值（越界按 0） */
  sourceValue: number;
  /** 该抽头自身的原始乘积 weight * sourceValue（相消前来源） */
  raw: number;
  /** 所属投影格在 cells 语义下的净权重（同格所有抽头权重之和） */
  mergedWeight: number;
  /** 按所选计数语义计入加权和的量 */
  counted: number;
  /** 与哪些抽头投影到同一实际格 */
  aliasedTapIds: string[];
}

export interface CellSourceGroup {
  sourceIndex: number;
  sx: number;
  sy: number;
  /** 投影到该格的全部抽头 id（保留原始来源） */
  tapIds: string[];
  /** 同格抽头权重净和 */
  netWeight: number;
  sourceValue: number;
  /** netWeight * sourceValue */
  contribution: number;
  /** 是否发生了正负权相消 */
  canceled: boolean;
}

export interface CellSample {
  x: number;
  y: number;
  index: number;
  centerAlive: boolean;
  /** 按计数语义计算的最终加权和 */
  sum: number;
  contributions: TapContribution[];
  groups: CellSourceGroup[];
  counting: SamplingTemplate['counting'];
}

export function intervalContains(range: WeightedInterval, value: number): boolean {
  return Number.isFinite(value) && value >= range.min && value <= range.max;
}

/** 计算单个观测格在给定模板下的加权取样与完整贡献明细 */
export function sampleCell(
  grid: Grid,
  size: number,
  x: number,
  y: number,
  template: SamplingTemplate,
  boundary: Boundary,
): CellSample {
  const normalized = normalizeTemplate(template) ?? template;
  const contributions: TapContribution[] = normalized.taps.map(tap => {
    const projected = projectOffset(x, y, tap.dx, tap.dy, size, boundary);
    const sourceValue = projected.sourceIndex === null ? 0 : grid[projected.sourceIndex] ?? 0;
    return {
      tapId: tap.id,
      dx: tap.dx,
      dy: tap.dy,
      weight: tap.weight,
      dir: tap.dir,
      sx: projected.sx,
      sy: projected.sy,
      sourceIndex: projected.sourceIndex,
      inside: projected.inside,
      sourceValue,
      raw: tap.weight * sourceValue,
      mergedWeight: tap.weight,
      counted: 0,
      aliasedTapIds: [],
    };
  });

  // 先按“投影后的实际棋盘格”分组（wrap 下偏移同余即同格；wall 下坐标相同才同格）
  const groupMap = new Map<number, CellSourceGroup>();
  for (const contribution of contributions) {
    if (contribution.sourceIndex === null || contribution.sx === null || contribution.sy === null) continue;
    const key = contribution.sourceIndex;
    let group = groupMap.get(key);
    if (!group) {
      group = {
        sourceIndex: key,
        sx: contribution.sx,
        sy: contribution.sy,
        tapIds: [],
        netWeight: 0,
        sourceValue: contribution.sourceValue,
        contribution: 0,
        canceled: false,
      };
      groupMap.set(key, group);
    }
    group.tapIds.push(contribution.tapId);
    group.netWeight += contribution.weight;
  }
  const groups = [...groupMap.values()].map(group => {
    group.contribution = group.netWeight * group.sourceValue;
    group.canceled = group.tapIds.length > 1 && group.netWeight === 0;
    return group;
  });

  const byTapId = new Map(contributions.map(c => [c.tapId, c]));
  for (const group of groups) {
    for (const id of group.tapIds) {
      const contribution = byTapId.get(id)!;
      contribution.mergedWeight = group.netWeight;
      contribution.aliasedTapIds = group.tapIds.filter(other => other !== id);
    }
  }

  let sum = 0;
  if (normalized.counting === 'cells') {
    // 源格合并语义：先按投影后的实际格把同格抽头权重求净和，每格以净系数计一次；
    // 正负相消为 0 时该组贡献 0，但 contributions 仍保留每个原始抽头。
    sum = groups.reduce((total, group) => total + group.contribution, 0);
  } else {
    // 抽头逐计语义：每个抽头独立累加，同格重复落点不合并
    sum = contributions.reduce((total, contribution) => total + contribution.raw, 0);
  }
  // 每个原始抽头自身的加权贡献（解释来源用；cells 模式下它是该格净系数的线性份额）
  for (const contribution of contributions) contribution.counted = contribution.raw;

  const index = y * size + x;
  return {
    x,
    y,
    index,
    centerAlive: grid[index] === 1,
    sum,
    contributions,
    groups,
    counting: normalized.counting,
  };
}

export interface CellTransition {
  next: 0 | 1;
  sum: number;
  branch: 'birth' | 'survive';
  interval: WeightedInterval;
  sample: CellSample;
}

/** 按模板区间判定单个格子的下一代状态 */
export function transitionAt(
  grid: Grid,
  size: number,
  x: number,
  y: number,
  template: SamplingTemplate,
  boundary: Boundary,
): CellTransition {
  const normalized = normalizeTemplate(template) ?? template;
  const sample = sampleCell(grid, size, x, y, normalized, boundary);
  const branch: 'birth' | 'survive' = sample.centerAlive ? 'survive' : 'birth';
  const interval = branch === 'birth' ? normalized.birth : normalized.survive;
  const next: 0 | 1 = intervalContains(interval, sample.sum) ? 1 : 0;
  return { next, sum: sample.sum, branch, interval, sample };
}
