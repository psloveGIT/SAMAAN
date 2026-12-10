import { describe, expect, it } from 'vitest';
import { isStorageClassMismatch, mapnaToTuga, tugaToMapna } from './storageClass.js';

describe('MAPNA ⇄ TUGA storage class translator', () => {
  it('maps bidirectionally between MAPNA classes and TUGA levels', () => {
    expect(mapnaToTuga('A')).toBe('Level_D');
    expect(mapnaToTuga('B')).toBe('Level_C');
    expect(mapnaToTuga('C')).toBe('Level_B');
    expect(mapnaToTuga('D')).toBe('Level_A');

    expect(tugaToMapna('Level_D')).toBe('A');
    expect(tugaToMapna('Level_A')).toBe('D');
  });

  it('detects insufficient storage protection mismatches', () => {
    expect(isStorageClassMismatch('D', 'A')).toBe(true);
    expect(isStorageClassMismatch('C', 'B')).toBe(true);
    expect(isStorageClassMismatch('B', 'C')).toBe(false);
    expect(isStorageClassMismatch('D', 'D')).toBe(false);
  });
});
