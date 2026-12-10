import { describe, expect, it } from 'vitest';
import { scryptHasher } from './password.js';

describe('scryptHasher', () => {
  it('hashes and verifies passwords with unique random salts', async () => {
    const h1 = await scryptHasher.hash('Samaan#2026Secure');
    const h2 = await scryptHasher.hash('Samaan#2026Secure');

    expect(h1).not.toBe(h2);
    expect(await scryptHasher.verify('Samaan#2026Secure', h1)).toBe(true);
    expect(await scryptHasher.verify('WrongPassword123', h1)).toBe(false);
    expect(await scryptHasher.verify('anything', 'malformed-hash')).toBe(false);
  });
});
