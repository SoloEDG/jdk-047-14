import type {
  CountingMode,
  SamplingTemplate,
  TapDirection,
  TemplateTap,
  WeightedInterval,
} from '../../../shared/types';

let tapSequence = 0;
/** 生成稳定且唯一的抽头 id（同一页面会话内足够，序列化时也保留） */
export function createTapId(): string {
  tapSequence += 1;
  return `tap-${Date.now().toString(36)}-${tapSequence.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
export function createLockId(): string {
  return `lock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** 屏幕坐标系（x 右、y 下）中，四分之一圈顺时针旋转偏移 */
export function rotateOffset(dx: number, dy: number, turns: number): { dx: number; dy: number } {
  const t = ((Math.trunc(turns) % 4) + 4) % 4;
  let x = dx;
  let y = dy;
  for (let i = 0; i < t; i++) {
    // 顺时针 90°：(1,0) 东 -> (0,1) 南
    const nextX = -y;
    const nextY = x;
    x = nextX;
    y = nextY;
  }
  // 消除 -0，保证序列化、输入框与严格相等断言稳定
  return { dx: x === 0 ? 0 : x, dy: y === 0 ? 0 : y };
}

/** 由偏移向量推断主方向（用于在模板地图上落点时自动带方向） */
export function directionOfOffset(dx: number, dy: number): TapDirection {
  if (dx === 0 && dy === 0) return 0;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 0 : 2;
  return dy >= 0 ? 1 : 3;
}

export const directionGlyph: Record<TapDirection, string> = { 0: '→', 1: '↓', 2: '←', 3: '↑' };
export const directionName: Record<TapDirection, string> = {
  0: '向右（东）',
  1: '向下（南）',
  2: '向左（西）',
  3: '向上（北）',
};

export function makeTap(dx: number, dy: number, weight = 1, dir?: TapDirection): TemplateTap {
  return {
    id: createTapId(),
    dx: Math.trunc(dx),
    dy: Math.trunc(dy),
    weight: Math.trunc(weight) || 0,
    dir: dir ?? directionOfOffset(Math.trunc(dx), Math.trunc(dy)),
  };
}

/** 单个抽头旋转（同时旋转偏移与方向标记） */
export function rotateTap(tap: TemplateTap, turns: number): TemplateTap {
  const rotated = rotateOffset(tap.dx, tap.dy, turns);
  const dir = (((tap.dir + Math.trunc(turns)) % 4) + 4) % 4 as TapDirection;
  return { ...tap, dx: rotated.dx, dy: rotated.dy, dir };
}

/** 整个模板旋转：所有抽头的偏移与方向一起旋转，权重与区间不变 */
export function rotateTemplate(template: SamplingTemplate, turns: number): SamplingTemplate {
  return { ...template, taps: template.taps.map(tap => rotateTap(tap, turns)) };
}

export const COUNTING_LABELS: Record<CountingMode, string> = {
  taps: '抽头逐计 · 同格落点累加',
  cells: '源格合并 · 同格权重先求净和',
};
export const COUNTING_DESCRIPTIONS: Record<CountingMode, string> = {
  taps: '每个抽头独立计算 权 × 源格值；环绕网格上多个偏移投到同一格时，该格会被多个抽头重复取样累加。',
  cells: '先把投影到同一实际棋盘格的抽头权重相加（正负相消），再乘该格细胞值；原始抽头来源仍保留在贡献明细中。',
};

/** 把外部/旧数据里的计数语义归一到规范值，兼容布尔与别名写法 */
export function normalizeCounting(value: unknown, fallback: CountingMode = 'taps'): CountingMode {
  if (value === 'taps' || value === 'accumulate' || value === 'sum' || value === 'per-tap' || value === 'tap') return 'taps';
  if (value === 'cells' || value === 'merge' || value === 'merged' || value === 'per-cell' || value === 'cell') return 'cells';
  if (typeof value === 'boolean') return value ? 'taps' : 'cells';
  return fallback;
}

function toInteger(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

export function normalizeInterval(value: unknown, fallback: WeightedInterval): WeightedInterval {
  const raw = value as Partial<WeightedInterval> | null | undefined;
  const min = toInteger(raw?.min, fallback.min);
  const max = toInteger(raw?.max, fallback.max);
  return { min: Math.min(min, max), max: Math.max(min, max) };
}

/** 归一化模板：钳制/规整字段，保证引擎与序列化数据一致；不丢弃有效抽头 */
export function normalizeTemplate(value: unknown): SamplingTemplate | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<SamplingTemplate> & { accumulate?: boolean };
  const taps = Array.isArray(raw.taps) ? raw.taps : [];
  const normalizedTaps: TemplateTap[] = [];
  for (const item of taps) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Partial<TemplateTap>;
    const dx = toInteger(t.dx, 0);
    const dy = toInteger(t.dy, 0);
    const weight = toInteger(t.weight, 1);
    const dirRaw = toInteger(t.dir, directionOfOffset(dx, dy));
    const dir = (((dirRaw % 4) + 4) % 4) as TapDirection;
    normalizedTaps.push({
      id: typeof t.id === 'string' && t.id ? t.id.slice(0, 80) : createTapId(),
      dx: Math.max(-64, Math.min(64, dx)),
      dy: Math.max(-64, Math.min(64, dy)),
      weight: Math.max(-99, Math.min(99, weight)),
      dir,
    });
  }
  return {
    taps: normalizedTaps,
    counting: normalizeCounting(raw.counting ?? raw.accumulate, 'taps'),
    birth: normalizeInterval(raw.birth, { min: 1, max: 3 }),
    survive: normalizeInterval(raw.survive, { min: 1, max: 4 }),
  };
}

/** 模板的紧凑代码，用于标题徽章，例如 T[E2:+1,N-1:-1] B[2..3]/S[1..4] */
export function templateCode(template: SamplingTemplate): string {
  const arrow = (dir: TapDirection) => directionGlyph[dir];
  const taps = template.taps.map(t => `${arrow(t.dir)}(${t.dx},${t.dy})${t.weight >= 0 ? '+' : ''}${t.weight}`).join(' ');
  const range = (r: WeightedInterval) => `${r.min}..${r.max}`;
  return `T${template.counting === 'cells' ? 'M' : 'A'}[${taps || '∅'}] B[${range(template.birth)}]/S[${range(template.survive)}]`;
}

/** 面向列表/录制摘要的抽头签名：方向、偏移、权、计数语义 */
export function tapSignature(tap: TemplateTap): string {
  return `${directionGlyph[tap.dir]} offset(${tap.dx},${tap.dy}) w${tap.weight >= 0 ? '+' : ''}${tap.weight}`;
}

/**
 * 首次进入模板模式时的默认“有向远邻”模板：
 * 东西向两个远邻正权 + 南北向两个远邻正权 + 一个西南斜向负权，
 * 直观展示带符号权与方向；区间为加权和闭区间。
 */
export function createDefaultTemplate(): SamplingTemplate {
  return {
    counting: 'taps',
    taps: [
      makeTap(2, 0, 1),
      makeTap(-2, 0, 1),
      makeTap(0, 2, 1),
      makeTap(0, -2, 1),
      makeTap(-1, 1, -1),
    ],
    birth: { min: 2, max: 3 },
    survive: { min: 1, max: 4 },
  };
}

/** 求解器成功后构造模板（方向由偏移自动推断） */
export function templateFromTaps(
  taps: Array<{ dx: number; dy: number; weight: number }>,
  counting: CountingMode,
  birth: WeightedInterval,
  survive: WeightedInterval,
): SamplingTemplate {
  return {
    counting,
    birth: { ...birth },
    survive: { ...survive },
    taps: taps.map(t => makeTap(t.dx, t.dy, t.weight)),
  };
}
