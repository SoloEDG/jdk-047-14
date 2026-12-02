import type { Grid, ObservationLock, SamplingTemplate } from '../../../shared/types';
import { emptyGrid } from '../../../shared/grid';
import { createLockId, makeTap } from '../model/template';

export interface DemoScenario {
  grid: Grid;
  locks: ObservationLock[];
  template: SamplingTemplate;
  title: string;
  story: string;
}

/**
 * 确定性演示场景（24×24 环绕棋盘）：
 * 稀疏放置四个远邻源格，四个观测格的期望由一套带正负权的方向模板推出。
 * 其中 (4,4) 处 +1 抽头读 (4,6)、-1 抽头读 (6,4)，加权和相消为 0，
 * 用于展示“相消后仍保留原始来源”；求解器可在此基础上寻找更少抽头的共用模板。
 */
export function buildDemoScenario(size = 24): DemoScenario {
  const grid = emptyGrid(size);
  const alive: Array<[number, number]> = [[4, 6], [6, 4], [10, 6], [22, 20]];
  for (const [x, y] of alive) grid[y * size + x] = 1;

  const template: SamplingTemplate = {
    counting: 'taps',
    taps: [makeTap(0, 2, 1), makeTap(2, 0, -1)],
    birth: { min: 1, max: 2 },
    survive: { min: 1, max: 2 },
  };

  // [观测 x, 观测 y, 锁定的下一代结果]
  const specs: Array<[number, number, 0 | 1]> = [
    [4, 4, 0],   // 和 = (+1 读 P) + (-1 读 Q) = 0，相消 → 不出生
    [10, 4, 1],  // 和 = +1 读 R = 1 → 出生
    [20, 20, 0], // 和 = -1 读 S = -1 → 不出生
    [0, 0, 0],   // 两个抽头都取空 → 和 0
  ];
  const locks: ObservationLock[] = specs.map(([x, y, expected]) => ({
    id: createLockId(), x, y, expected,
  }));

  return {
    grid,
    locks,
    template,
    title: '定向远邻 · 正负相消',
    story: '四个观测格共用一套方向模板：(10,4) 需要向南远邻正权，(4,4) 用向东负权抵消同处的正权来源。',
  };
}
