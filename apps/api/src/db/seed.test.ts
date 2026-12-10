import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOwnerAccount, resetOwnerPassword } from '../cli/owner.js';
import { createDb, type DbHandle } from './client.js';
import { locations, organizations, projects, units, users, warehouses } from './schema.js';
import { DEV_SEED_ACCOUNTS, seedDevDatabase } from './seed.js';

describe('Idempotent Dev Seed & Owner CLI (live PGlite)', () => {
  let db: DbHandle;

  beforeAll(async () => {
    db = await createDb({ driver: 'pglite', pgliteDataDir: ':memory:' });
  });

  afterAll(async () => {
    if (db) {
      await db.close();
    }
  });

  it('seeds MD1, NK, flexible units, warehouses/locations, and dev accounts idempotently', async () => {
    const first = await seedDevDatabase(db);
    const second = await seedDevDatabase(db);

    expect(second.organizationId).toBe(first.organizationId);
    expect(second.projectId).toBe(first.projectId);
    expect(second.ownerUserId).toBe(first.ownerUserId);

    const orgRows = await db.orm.select().from(organizations);
    const projRows = await db.orm.select().from(projects);
    const unitRows = await db.orm.select().from(units);
    const whRows = await db.orm.select().from(warehouses);
    const locRows = await db.orm.select().from(locations);
    const userRows = await db.orm.select().from(users);

    expect(orgRows).toHaveLength(1);
    expect(orgRows[0]?.code).toBe('MD1');

    expect(projRows).toHaveLength(1);
    expect(projRows[0]?.code).toBe('NK');

    const unitCodes = unitRows.map((u) => u.code);
    for (const expected of [
      'GAS1',
      'GAS2',
      'STEAM1',
      'STEAM2',
      'STG',
      'HRSG',
      'COMMON',
      'SUBSTATION',
    ]) {
      expect(unitCodes).toContain(expected);
    }

    const whCodes = whRows.map((w) => w.code);
    for (const expected of ['W1', 'S/SS', 'CR', 'YD1']) {
      expect(whCodes).toContain(expected);
    }

    expect(locRows.length).toBeGreaterThanOrEqual(6);
    const crLoc = locRows.find((l) => l.code === 'CR-01');
    expect(crLoc?.storageClassMapna).toBe('D');
    expect(crLoc?.storageClassTuga).toBe('Level_A');

    expect(userRows).toHaveLength(4);
    const owner = userRows.find((u) => u.email === DEV_SEED_ACCOUNTS.owner.email);
    expect(owner?.isOwner).toBe(true);
    expect(owner?.trustedEmailBadge).toBe(true);
    expect(owner?.maxActiveSessions).toBe(1);
  });

  it('provisions a single owner via CLI and recovers owner password cleanly on a fresh DB', async () => {
    const freshDb = await createDb({ driver: 'pglite', pgliteDataDir: ':memory:' });
    try {
      const created = await createOwnerAccount(freshDb, {
        fullNameFa: 'مالک آزمایشی',
        mobile: '۰۹۱۲-۹۹۹-۸۸۷۷',
        email: 'owner.cli@mapnagroup.com',
        username: 'owner.cli',
        password: 'OwnerCli#Secure2026',
      });

      expect(created.mobile).toBe('09129998877');
      expect(created.trustedEmailBadge).toBe(true);

      await expect(
        createOwnerAccount(freshDb, {
          fullNameFa: 'مالک دوم',
          mobile: '09121112233',
          password: 'Another#Secure2026',
        }),
      ).rejects.toThrow('already exists');

      const reset = await resetOwnerPassword(freshDb, 'OwnerCli#Rotated2026');
      expect(reset.userId).toBe(created.userId);
    } finally {
      await freshDb.close();
    }
  });
});
