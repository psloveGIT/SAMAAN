import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFERENCES, parsePreferences, resolveTheme } from './preferences.js';

describe('user preferences schema and theme resolution', () => {
  it('merges valid partial preferences and recovers gracefully from garbage values', () => {
    expect(parsePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('not-an-object')).toEqual(DEFAULT_PREFERENCES);

    const parsed = parsePreferences({
      theme: 'green-orange',
      glassIntensity: 75,
      fontScale: 999, // invalid → fallback to 1
      eyeCare: { enabled: true, intensity: 45, start: 'bad-time' },
    });

    expect(parsed.theme).toBe('green-orange');
    expect(parsed.glassIntensity).toBe(75);
    expect(parsed.fontScale).toBe(1);
    expect(parsed.eyeCare.enabled).toBe(true);
    expect(parsed.eyeCare.intensity).toBe(45);
    expect(parsed.eyeCare.start).toBe('18:00');
  });

  it('resolves auto theme cleanly to white-blue (Light) or navy-gold (Dark)', () => {
    expect(resolveTheme('auto', false)).toBe('white-blue');
    expect(resolveTheme('auto', true)).toBe('navy-gold');
    expect(resolveTheme('black-silver', false)).toBe('black-silver');
  });
});
