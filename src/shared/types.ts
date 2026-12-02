export type Grid = number[];
export type Boundary = 'wrap' | 'wall';
/**
 * 抽头方向，以四分之一圈为单位：
 * 0 = 右(东)，1 = 下(南，屏幕顺时针)，2 = 左(西)，3 = 上(北)。
 * 方向与抽头偏移向量保持一致，旋转操作会同时旋转偏移与方向。
 */
export type TapDirection = 0 | 1 | 2 | 3;
/**
 * 多个抽头投影到同一实际棋盘格时的计数语义：
 * - 'taps' 抽头逐计：每个抽头独立贡献 weight * 源格值，落点重复也累加；
 * - 'cells' 源格合并：先按投影后的棋盘格把同格抽头权重求净和，再乘源格值；
 *   正负权相消为 0 时仍保留全部原始抽头来源以便解释结果。
 */
export type CountingMode = 'taps' | 'cells';
export interface TemplateTap {
  id: string;
  /** 相对观测格中心的列偏移（整数，支持远邻，可超过棋盘边长） */
  dx: number;
  /** 相对观测格中心的行偏移（整数，支持远邻） */
  dy: number;
  /** 带符号整数权（正权促进、负权抑制） */
  weight: number;
  /** 可旋转方向（四分之一圈），与 (dx, dy) 一致 */
  dir: TapDirection;
}
/** 加权和闭区间 [min, max] */
export interface WeightedInterval { min: number; max: number }
/** 有向远邻取样模板：一组带权有向抽头 + 计数语义 + 出生/存活加权和区间 */
export interface SamplingTemplate {
  taps: TemplateTap[];
  counting: CountingMode;
  birth: WeightedInterval;
  survive: WeightedInterval;
}
export interface Rule {
  birth: number[];
  survive: number[];
  boundary: Boundary;
  /**
   * 存在（非 null）时启用有向远邻加权模板演化：
   * 出生/存活由加权和是否落入对应闭区间决定。
   * 缺省或 null 时沿用经典八邻域计数与 birth/survive 集合，保证旧曲目原样重演。
   */
  template?: SamplingTemplate | null;
}
/** 观测格锁定：锁定某格在“当前棋盘”上的下一代应有结果 */
export interface ObservationLock {
  id: string;
  x: number;
  y: number;
  /** 1 = 下一代应为活（出生或存活），0 = 下一代应为死（不出生或消亡） */
  expected: 0 | 1;
}
export type Instrument = 'bell' | 'pluck' | 'bass' | 'drum';
export type EventKind = 'birth' | 'death';
export interface CellEvent { index: number; x: number; y: number; kind: EventKind }
export interface Voice {
  name: string;
  birth: Instrument;
  death: Instrument;
  root: number;
  gain: number;
  muted: boolean;
}
export interface Rhythm { bpm: number; gates: boolean[][] }
export interface BandDocument {
  size: number;
  seed: Grid;
  rule: Rule;
  voices: Voice[];
  rhythm: Rhythm;
  /** 模板求解用的观测格锁定（编辑期状态，不写入演出帧） */
  locks?: ObservationLock[];
}
export interface Note {
  index: number;
  region: number;
  kind: EventKind;
  instrument: Instrument;
  midi: number;
  pan: number;
  gain: number;
  duration: number;
}
export interface PerformanceFrame {
  generation: number;
  input: Grid;
  rule: Rule;
  voices: Voice[];
  rhythm: Rhythm;
  outputHash: string;
}
export interface Performance {
  version: 1;
  id: string;
  name: string;
  created: string;
  size: number;
  frames: PerformanceFrame[];
}
export interface Evolution {
  grid: Grid;
  events: CellEvent[];
}
