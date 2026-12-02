import type { Evolution, Grid, Rule } from '../../../shared/types';
import { normalizeTemplate } from '../../template/model/template';
import { evolveTemplate } from '../../template/lib/evolveTemplate';

/**
 * 统一演化入口：
 * - rule.template 存在且可归一化为模板时，走有向远邻加权和区间演化；
 * - 否则走经典八邻域计数（B/S 集合），行为与历史版本完全一致，
 *   旧演出帧（rule 中没有 template）的 outputHash 仍可逐代校验通过。
 */
export function evolve(grid: Grid, size: number, rule: Rule): Evolution {
  if (normalizeTemplate(rule.template)) {
    return evolveTemplate(grid, size, rule);
  }
  const next = Array<number>(grid.length).fill(0);
  const events: Evolution['events'] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          let nx = x + dx;
          let ny = y + dy;
          if (rule.boundary === 'wrap') {
            nx = (nx + size) % size;
            ny = (ny + size) % size;
          }
          if (nx >= 0 && nx < size && ny >= 0 && ny < size) count += grid[ny * size + nx];
        }
      }
      const index = y * size + x;
      const alive = grid[index] === 1;
      next[index] = (alive ? rule.survive : rule.birth).includes(count) ? 1 : 0;
      if (next[index] !== grid[index]) events.push({ index, x, y, kind: next[index] ? 'birth' : 'death' });
    }
  }
  return { grid: next, events };
}
