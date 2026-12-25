import { describe, expect, it } from 'vitest';
import { UuidSchema, uuidv7 } from './ids.js';

const UUIDV7_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('uuidv7', () => {
  it('generates valid RFC 9562 v7 UUIDs', () => {
    const id = uuidv7();
    expect(id).toMatch(UUIDV7_REGEX);
    expect(UuidSchema.safeParse(id).success).toBe(true);
  });

  it('sorts chronologically across timestamps', () => {
    const earlier = uuidv7(1_700_000_000_000);
    const later = uuidv7(1_700_000_005_000);
    expect(earlier < later).toBe(true);
  });

  it('sorts monotonically within the same millisecond', () => {
    const ids = Array.from({ length: 20 }, () => uuidv7(1_700_000_010_000));
    for (let i = 1; i < ids.length; i += 1) {
      const prev = ids[i - 1] ?? '';
      const curr = ids[i] ?? '';
      expect(prev < curr).toBe(true);
    }
  });
});
