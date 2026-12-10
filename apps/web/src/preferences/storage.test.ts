import { DEFAULT_PREFERENCES } from '@samaan/shared';
import { describe, expect, it } from 'vitest';
import { parsePreferencesJson } from './storage.js';

describe('preferences JSON storage parser', () => {
  it('recovers valid fields from partial JSON and rejects non-objects', () => {
    const valid = parsePreferencesJson('{"theme":"navy-gold","glassIntensity":65,"badField":123}');
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.prefs.theme).toBe('navy-gold');
      expect(valid.prefs.glassIntensity).toBe(65);
      expect(valid.prefs.language).toBe(DEFAULT_PREFERENCES.language);
    }

    expect(parsePreferencesJson('{broken')).toEqual({ ok: false });
    expect(parsePreferencesJson('[1,2,3]')).toEqual({ ok: false });
  });
});
