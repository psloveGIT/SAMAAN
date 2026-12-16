import { describe, expect, it } from 'vitest';
import {
  isStorageClassMismatch,
  MapnaStorageClassSchema,
  STORAGE_CLASS_LABELS,
} from './storageClass.js';

describe('MAPNA MD1 storage classes', () => {
  it('validates canonical MAPNA A-D classes with bilingual labels', () => {
    for (const cls of ['A', 'B', 'C', 'D'] as const) {
      expect(MapnaStorageClassSchema.parse(cls)).toBe(cls);
      expect(STORAGE_CLASS_LABELS[cls].fa).toContain(`کلاس ${cls}`);
      expect(STORAGE_CLASS_LABELS[cls].en).toContain(`Class ${cls}`);
    }
    expect(MapnaStorageClassSchema.safeParse('Level_A').success).toBe(false);
    expect(MapnaStorageClassSchema.safeParse('E').success).toBe(false);
  });

  it('detects insufficient storage protection mismatches', () => {
    expect(isStorageClassMismatch('D', 'A')).toBe(true);
    expect(isStorageClassMismatch('C', 'B')).toBe(true);
    expect(isStorageClassMismatch('B', 'C')).toBe(false);
    expect(isStorageClassMismatch('D', 'D')).toBe(false);
  });
});
