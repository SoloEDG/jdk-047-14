import type { Boundary, Grid, ObservationLock, SamplingTemplate } from '../../../shared/types';
import { transitionAt, type CellTransition } from './sample';

export interface LockVerification {
  lock: ObservationLock;
  index: number;
  x: number;
  y: number;
  currentAlive: boolean;
  branch: 'birth' | 'survive';
  sum: number;
  interval: { min: number; max: number };
  predicted: 0 | 1;
  expected: 0 | 1;
  ok: boolean;
  transition: CellTransition;
}

export interface VerificationReport {
  total: number;
  passed: number;
  failed: number;
  allPass: boolean;
  results: LockVerification[];
  /** 未通过的观测格（冲突观测） */
  conflicts: LockVerification[];
}

/**
 * 用同一个共享模板在“当前真实棋盘”上逐个检验所有观测锁定。
 * 投影严格走当前 boundary（wrap 环绕 / wall 边界），不做无限平面假设。
 */
export function verifyLocks(
  grid: Grid,
  size: number,
  template: SamplingTemplate | null | undefined,
  locks: ObservationLock[],
  boundary: Boundary,
): VerificationReport | null {
  if (!template) return null;
  const results: LockVerification[] = locks.map(lock => {
    const transition = transitionAt(grid, size, lock.x, lock.y, template, boundary);
    const currentAlive = grid[lock.y * size + lock.x] === 1;
    const ok = transition.next === lock.expected;
    return {
      lock,
      index: lock.y * size + lock.x,
      x: lock.x,
      y: lock.y,
      currentAlive,
      branch: transition.branch,
      sum: transition.sum,
      interval: transition.interval,
      predicted: transition.next,
      expected: lock.expected,
      ok,
      transition,
    };
  });
  const conflicts = results.filter(result => !result.ok);
  return {
    total: results.length,
    passed: results.length - conflicts.length,
    failed: conflicts.length,
    allPass: results.length > 0 && conflicts.length === 0,
    results,
    conflicts,
  };
}

/** 旋转模板后重新检验：旋转由调用方先作用于模板，这里只是同一检验入口 */
export function reverifyAfterRotation(
  grid: Grid,
  size: number,
  template: SamplingTemplate,
  locks: ObservationLock[],
  boundary: Boundary,
): VerificationReport {
  return verifyLocks(grid, size, template, locks, boundary) ?? {
    total: 0, passed: 0, failed: 0, allPass: false, results: [], conflicts: [],
  };
}
