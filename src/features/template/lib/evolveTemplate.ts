import type { Evolution, Grid, Rule } from '../../../shared/types';
import { normalizeTemplate } from '../model/template';
import { transitionAt } from './sample';

/** 有向远邻加权模板的整盘演化；事件语义与经典演化一致（状态翻转才产生事件） */
export function evolveTemplate(grid: Grid, size: number, rule: Rule): Evolution {
  const template = normalizeTemplate(rule.template);
  if (!template) {
    // 理论上不会进入（调用方已判断），退化为全空，避免抛断演奏循环
    return { grid: Array<number>(grid.length).fill(0), events: [] };
  }
  const next = Array<number>(grid.length).fill(0);
  const events: Evolution['events'] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const result = transitionAt(grid, size, x, y, template, rule.boundary);
      const index = y * size + x;
      next[index] = result.next;
      if (next[index] !== grid[index]) {
        events.push({ index, x, y, kind: next[index] ? 'birth' : 'death' });
      }
    }
  }
  return { grid: next, events };
}
