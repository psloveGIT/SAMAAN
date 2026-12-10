export const IMPORT_STAGES = [
  'upload',
  'parse',
  'staging',
  'cleaning',
  'validation',
  'review',
  'commit',
] as const;

export type ImportStage = (typeof IMPORT_STAGES)[number];
