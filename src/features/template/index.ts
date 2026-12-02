export {
  createTapId,
  createLockId,
  createDefaultTemplate,
  templateFromTaps,
  normalizeTemplate,
  normalizeCounting,
  normalizeInterval,
  rotateOffset,
  rotateTap,
  rotateTemplate,
  directionOfOffset,
  directionGlyph,
  directionName,
  COUNTING_LABELS,
  COUNTING_DESCRIPTIONS,
  templateCode,
  tapSignature,
  makeTap,
} from './model/template';
export type {
  CountingMode,
  SamplingTemplate,
  TemplateTap,
  TapDirection,
  WeightedInterval,
  ObservationLock,
} from '../../shared/types';
export {
  projectOffset,
  sampleCell,
  transitionAt,
  intervalContains,
} from './lib/sample';
export type { CellSample, CellSourceGroup, TapContribution, CellTransition, ProjectedSource } from './lib/sample';
export { evolveTemplate } from './lib/evolveTemplate';
export { verifyLocks, reverifyAfterRotation } from './lib/verify';
export type { VerificationReport, LockVerification } from './lib/verify';
export { synthesizeTemplate } from './lib/synthesize';
export type {
  SynthesizeOptions,
  SynthesisResult,
  SolveLock,
  IndividualSolution,
  AliasNote,
} from './lib/synthesize';
export { TemplateEditor } from './ui/TemplateEditor';
export { TemplateWorkbench } from './ui/TemplateWorkbench';
export { TemplateMapCanvas } from './ui/TemplateMapCanvas';
export { LockGridCanvas } from './ui/LockGridCanvas';
