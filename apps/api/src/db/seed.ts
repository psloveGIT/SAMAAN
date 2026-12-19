import { pathToFileURL } from 'node:url';
import {
  DEFAULT_TRUSTED_EMAIL_DOMAINS,
  isTrustedEmail,
  type MapnaStorageClass,
  normalizeCode,
  type PartyRole,
  resolveFeatureFlags,
  STANDARD_PLANT_UNITS,
  STANDARD_WAREHOUSE_ZONES,
  uuidv7,
} from '@samaan/shared';
import { and, eq } from 'drizzle-orm';
import { type PasswordHasher, scryptHasher } from '../auth/password.js';
import { loadConfig } from '../config.js';
import { createDb, type DbHandle } from './client.js';
import { ensureSchema } from './migrate.js';
import {
  devices,
  entityAliases,
  importMappingProfiles,
  locations,
  organizations,
  parties,
  projectMemberships,
  projects,
  registrationRequests,
  units,
  users,
  warehouses,
} from './schema.js';

/**
 * Synthetic dev-only credentials (NEVER used in production; public-repo safe).
 */
export const DEV_SEED_ACCOUNTS = {
  owner: {
    fullNameFa: 'آرش ذوقی',
    fullNameEn: 'Arash Zoghi',
    email: 'arash@mapnagroup.com',
    username: 'arash.zoghi',
    mobile: '09120000001',
    password: 'SamaanOwner#1405',
    jobTitle: 'کارشناس ارشد انبار تجهیزات (مالک سامانه)',
    organizationText: 'مپنا توسعه یک (MD1)',
  },
  storekeeper: {
    fullNameFa: 'رضا کریمی (آزمایشی)',
    fullNameEn: 'Reza Karimi (Demo)',
    email: 'reza.storekeeper@mapnagroup.com',
    username: 'reza.storekeeper',
    mobile: '09120000002',
    password: 'SamaanStore#1405',
    jobTitle: 'انباردار کارگاه',
    organizationText: 'مپنا توسعه یک (MD1)',
  },
  contractor: {
    fullNameFa: 'مهدی رضایی (پیمانکار آزمایشی)',
    fullNameEn: 'Mehdi Rezaei (Demo Contractor)',
    email: 'contractor.demo@iran.ir',
    username: 'contractor.demo',
    mobile: '09120000003',
    password: 'SamaanGuest#1405',
    jobTitle: 'نماینده پیمانکار نصب',
    organizationText: 'پیمانکار نصب آزمایشی',
  },
  pendingUser: {
    fullNameFa: 'سارا محمدی (آزمایشی)',
    fullNameEn: 'Sara Mohammadi (Demo)',
    email: 'sara.pending@mapnagroup.com',
    username: 'sara.pending',
    mobile: '09120000004',
    password: 'SamaanWait#1405',
    jobTitle: 'کارشناس کنترل مواد',
    organizationText: 'مپنا توسعه یک (MD1)',
  },
} as const;

export const DEV_OWNER_DEFAULT_PIN = '1234';
export const DEV_DEFAULT_DEVICE_ID = 'dev-default-device';

export interface SeedResult {
  organizationId: string;
  projectId: string;
  ownerUserId: string;
  storekeeperUserId: string;
  contractorUserId: string;
  pendingUserId: string;
  unitIds: Record<string, string>;
  warehouseIds: Record<string, string>;
}

const DEFAULT_NK_LOCATIONS: ReadonlyArray<{
  warehouseCode: string;
  code: string;
  levelLabel: string;
  mapna: MapnaStorageClass;
  notes: string;
}> = [
  {
    warehouseCode: 'W1',
    code: 'W1-A1',
    levelLabel: 'قفسه A طبقه ۱',
    mapna: 'C',
    notes: 'تجهیزات ابزاردقیق و برقی سرپوشیده بسته',
  },
  {
    warehouseCode: 'W1',
    code: 'W1-B4',
    levelLabel: 'قفسه B طبقه ۴',
    mapna: 'C',
    notes: 'قطعات مکانیکی و شیرآلات صنعتی',
  },
  {
    warehouseCode: 'S/SS',
    code: 'S/SS-01',
    levelLabel: 'زون عمومی سوله',
    mapna: 'B',
    notes: 'پالت‌ها و متریال پایپینگ سوله سرپوشیده',
  },
  {
    warehouseCode: 'S/SS',
    code: 'S/SS-CHEM',
    levelLabel: 'اتاق رنگ و شیمیایی',
    mapna: 'D',
    notes: 'رنگ، تینر و مواد شیمیایی با کنترل دما و رطوبت',
  },
  {
    warehouseCode: 'CR',
    code: 'CR-01',
    levelLabel: 'اتاق اقلیم کنترل‌شده ۱',
    mapna: 'D',
    notes: 'کارت‌های الکترونیکی و تجهیزات حساس توربین',
  },
  {
    warehouseCode: 'YD1',
    code: 'YD1-N1',
    levelLabel: 'محوطه باز شمالی ۱',
    mapna: 'A',
    notes: 'اسکلت فلزی، سازه و تجهیزات سنگین محوطه باز',
  },
];

const DEFAULT_NK_PARTIES: ReadonlyArray<{
  shortCode: string;
  nameFa: string;
  nameEn: string;
  roles: PartyRole[];
}> = [
  {
    shortCode: 'NK-CLIENT',
    nameFa: 'کارفرمای نیروگاه سیکل ترکیبی نکا (آزمایشی)',
    nameEn: 'Neka CCPP Client (Synthetic)',
    roles: ['client', 'operator'],
  },
  {
    shortCode: 'MOSHANIR',
    nameFa: 'دستگاه نظارت / مشاور (مشانیـر — آزمایشی)',
    nameEn: 'Moshanir Supervision Consultant (Synthetic)',
    roles: ['consultant'],
  },
  {
    shortCode: 'MAPNA-TURBINE',
    nameFa: 'گروه ساخت توربین مپنا (آزمایشی)',
    nameEn: 'MAPNA Turbine Manufacturing (Synthetic)',
    roles: ['manufacturer', 'supplier'],
  },
  {
    shortCode: 'ERECT-DEMO',
    nameFa: 'پیمانکار نصب سازه و مکانیک (آزمایشی)',
    nameEn: 'Synthetic Erection Contractor',
    roles: ['erection_contractor'],
  },
];

/**
 * Idempotently seeds Employer MD1, Project NK, units, warehouses/locations,
 * synthetic parties, and synthetic dev accounts (safe to run multiple times).
 */
export async function seedDevDatabase(
  db: DbHandle,
  hasher: PasswordHasher = scryptHasher,
): Promise<SeedResult> {
  await ensureSchema(db);
  const orm = db.orm;
  const now = new Date();

  // 1. Organization: MAPNA MD1
  const md1CodeNorm = normalizeCode('MD1');
  let [org] = await orm
    .select()
    .from(organizations)
    .where(eq(organizations.codeNorm, md1CodeNorm))
    .limit(1);

  if (!org) {
    const orgId = uuidv7();
    [org] = await orm
      .insert(organizations)
      .values({
        id: orgId,
        code: 'MD1',
        codeNorm: md1CodeNorm,
        nameFa: 'مپنا توسعه یک',
        nameEn: 'MAPNA Development 1',
        createdAt: now,
        updatedAt: now,
        version: 1,
      })
      .returning();
  } else if (org.nameFa === 'مپنا توسعه یک (MD1)') {
    [org] = await orm
      .update(organizations)
      .set({ nameFa: 'مپنا توسعه یک', nameEn: 'MAPNA Development 1', updatedAt: now })
      .where(eq(organizations.id, org.id))
      .returning();
  }
  if (!org) {
    throw new Error('Failed to create or load organization MD1');
  }

  // 2. Project: Neka Combined Cycle Power Plant (NK)
  const nkCodeNorm = normalizeCode('NK');
  let [project] = await orm
    .select()
    .from(projects)
    .where(and(eq(projects.organizationId, org.id), eq(projects.codeNorm, nkCodeNorm)))
    .limit(1);

  if (!project) {
    const projectId = uuidv7();
    const resolvedFlags = resolveFeatureFlags('standard');
    [project] = await orm
      .insert(projects)
      .values({
        id: projectId,
        organizationId: org.id,
        code: 'NK',
        codeNorm: nkCodeNorm,
        nameFa: 'نیروگاه سیکل ترکیبی نکا',
        nameEn: 'Neka Combined Cycle Power Plant',
        status: 'active',
        registrationMode: 'open_with_approval',
        trustedEmailDomains: [...DEFAULT_TRUSTED_EMAIL_DOMAINS],
        settings: {
          default_currency: 'IRR',
          timezone: 'Asia/Tehran',
        },
        featureFlags: resolvedFlags,
        procurementLimits: {
          project_manager_ceiling_irr: '5000000000',
        },
        createdAt: now,
        updatedAt: now,
        version: 1,
        changeSeq: 1,
      })
      .returning();
  } else if (project.nameFa === 'نیروگاه سیکل ترکیبی نکا (NK)') {
    [project] = await orm
      .update(projects)
      .set({
        nameFa: 'نیروگاه سیکل ترکیبی نکا',
        nameEn: 'Neka Combined Cycle Power Plant',
        updatedAt: now,
      })
      .where(eq(projects.id, project.id))
      .returning();
  }
  if (!project) {
    throw new Error('Failed to create or load project NK');
  }

  // 3. Dynamic Plant Units
  const unitIds: Record<string, string> = {};
  for (const presetUnit of STANDARD_PLANT_UNITS) {
    const codeNorm = normalizeCode(presetUnit.code);
    let [existing] = await orm
      .select()
      .from(units)
      .where(and(eq(units.projectId, project.id), eq(units.codeNorm, codeNorm)))
      .limit(1);

    if (!existing) {
      [existing] = await orm
        .insert(units)
        .values({
          id: uuidv7(),
          projectId: project.id,
          code: presetUnit.code,
          codeNorm,
          nameFa: presetUnit.name_fa,
          nameEn: presetUnit.name_en,
          sortOrder: presetUnit.sort_order,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
    }
    if (existing) {
      unitIds[presetUnit.code] = existing.id;
    }
  }

  // 4. Warehouses / Storage Zones (W1, S/SS, CR, YD1)
  const warehouseIds: Record<string, string> = {};
  for (const zone of STANDARD_WAREHOUSE_ZONES) {
    const codeNorm = normalizeCode(zone.code);
    let [existing] = await orm
      .select()
      .from(warehouses)
      .where(and(eq(warehouses.projectId, project.id), eq(warehouses.codeNorm, codeNorm)))
      .limit(1);

    if (!existing) {
      [existing] = await orm
        .insert(warehouses)
        .values({
          id: uuidv7(),
          projectId: project.id,
          code: zone.code,
          codeNorm,
          nameFa: zone.name_fa,
          nameEn: zone.name_en,
          type: zone.type,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
    }
    if (existing) {
      warehouseIds[zone.code] = existing.id;
    }
  }

  // 5. Locations with official MAPNA MD1 storage classes (A-D)
  for (const loc of DEFAULT_NK_LOCATIONS) {
    const warehouseId = warehouseIds[loc.warehouseCode];
    if (!warehouseId) continue;
    const codeNorm = normalizeCode(loc.code);
    const [existing] = await orm
      .select()
      .from(locations)
      .where(and(eq(locations.projectId, project.id), eq(locations.codeNorm, codeNorm)))
      .limit(1);

    if (!existing) {
      await orm.insert(locations).values({
        id: uuidv7(),
        projectId: project.id,
        warehouseId,
        code: loc.code,
        codeNorm,
        levelLabel: loc.levelLabel,
        storageClassMapna: loc.mapna,
        capacityNotes: loc.notes,
        active: true,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  // Migrate legacy TUGA synthetic party code before inserting defaults (avoids unique collision)
  await orm
    .update(parties)
    .set({
      shortCode: 'MAPNA-TURBINE',
      shortCodeNorm: normalizeCode('MAPNA-TURBINE'),
      nameFa: 'گروه ساخت توربین مپنا (آزمایشی)',
      nameEn: 'MAPNA Turbine Manufacturing (Synthetic)',
      updatedAt: now,
    })
    .where(
      and(eq(parties.projectId, project.id), eq(parties.shortCodeNorm, normalizeCode('TUGA'))),
    );

  // 6. Synthetic Parties
  for (const p of DEFAULT_NK_PARTIES) {
    const shortCodeNorm = normalizeCode(p.shortCode);
    const [existing] = await orm
      .select()
      .from(parties)
      .where(and(eq(parties.projectId, project.id), eq(parties.shortCodeNorm, shortCodeNorm)))
      .limit(1);

    if (!existing) {
      await orm.insert(parties).values({
        id: uuidv7(),
        projectId: project.id,
        nameFa: p.nameFa,
        nameEn: p.nameEn,
        shortCode: p.shortCode,
        shortCodeNorm,
        roles: p.roles,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  // Helper to idempotently upsert a dev user + NK membership
  const ensureUser = async (spec: {
    fullNameFa: string;
    fullNameEn: string;
    email: string;
    username: string;
    mobile: string;
    password: string;
    jobTitle: string;
    organizationText: string;
    status: 'active' | 'pending_approval';
    isOwner: boolean;
    role: 'owner' | 'storekeeper' | 'viewer' | 'specialist';
    membershipStatus: 'active' | 'pending';
  }): Promise<string> => {
    let [existingUser] = await orm
      .select()
      .from(users)
      .where(eq(users.mobile, spec.mobile))
      .limit(1);

    if (!existingUser) {
      const passwordHash = await hasher.hash(spec.password);
      const emailNorm = spec.email.trim().toLowerCase();
      const usernameNorm = spec.username.trim().toLowerCase();
      [existingUser] = await orm
        .insert(users)
        .values({
          id: uuidv7(),
          fullNameFa: spec.fullNameFa,
          fullNameEn: spec.fullNameEn,
          mobile: spec.mobile,
          email: spec.email,
          emailNorm,
          username: spec.username,
          usernameNorm,
          passwordHash,
          jobTitle: spec.jobTitle,
          organizationText: spec.organizationText,
          status: spec.status,
          isOwner: spec.isOwner,
          allowMultiSession: false,
          maxActiveSessions: 1,
          trustedEmailBadge: isTrustedEmail(spec.email, DEFAULT_TRUSTED_EMAIL_DOMAINS),
          mustChangePassword: false,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
    }

    if (!existingUser) {
      throw new Error(`Failed to ensure dev user ${spec.username}`);
    }

    const [existingMembership] = await orm
      .select()
      .from(projectMemberships)
      .where(
        and(
          eq(projectMemberships.userId, existingUser.id),
          eq(projectMemberships.projectId, project.id),
        ),
      )
      .limit(1);

    if (!existingMembership) {
      await orm.insert(projectMemberships).values({
        id: uuidv7(),
        userId: existingUser.id,
        projectId: project.id,
        role: spec.role,
        requestedRole: spec.role,
        status: spec.membershipStatus,
        approvedAt: spec.membershipStatus === 'active' ? now : null,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (spec.membershipStatus === 'pending') {
      const [existingReq] = await orm
        .select()
        .from(registrationRequests)
        .where(
          and(
            eq(registrationRequests.userId, existingUser.id),
            eq(registrationRequests.projectId, project.id),
          ),
        )
        .limit(1);

      if (!existingReq) {
        await orm.insert(registrationRequests).values({
          id: uuidv7(),
          userId: existingUser.id,
          projectId: project.id,
          requestedRole: spec.role,
          jobTitle: spec.jobTitle,
          organizationText: spec.organizationText,
          status: 'pending',
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    return existingUser.id;
  };

  const ownerUserId = await ensureUser({
    ...DEV_SEED_ACCOUNTS.owner,
    status: 'active',
    isOwner: true,
    role: 'owner',
    membershipStatus: 'active',
  });

  const storekeeperUserId = await ensureUser({
    ...DEV_SEED_ACCOUNTS.storekeeper,
    status: 'active',
    isOwner: false,
    role: 'storekeeper',
    membershipStatus: 'active',
  });

  const contractorUserId = await ensureUser({
    ...DEV_SEED_ACCOUNTS.contractor,
    status: 'active',
    isOwner: false,
    role: 'viewer',
    membershipStatus: 'active',
  });

  const pendingUserId = await ensureUser({
    ...DEV_SEED_ACCOUNTS.pendingUser,
    status: 'pending_approval',
    isOwner: false,
    role: 'specialist',
    membershipStatus: 'pending',
  });

  // Clean up any stale '(در انتظار تأیید)' suffix and legacy seed values from earlier local PGlite DBs
  await orm
    .update(users)
    .set({
      fullNameFa: DEV_SEED_ACCOUNTS.pendingUser.fullNameFa,
      fullNameEn: DEV_SEED_ACCOUNTS.pendingUser.fullNameEn,
      updatedAt: now,
    })
    .where(and(eq(users.id, pendingUserId), eq(users.fullNameFa, 'سارا محمدی (در انتظار تأیید)')));

  await orm
    .update(users)
    .set({
      email: DEV_SEED_ACCOUNTS.contractor.email,
      emailNorm: DEV_SEED_ACCOUNTS.contractor.email.toLowerCase(),
      updatedAt: now,
    })
    .where(
      and(
        eq(users.id, contractorUserId),
        eq(users.emailNorm, 'contractor.demo@example-contractor.ir'),
      ),
    );

  // Idempotently seed default dev PIN (1234) for Super Admin on local PGlite API
  const [existingOwnerPinDevice] = await orm
    .select()
    .from(devices)
    .where(and(eq(devices.userId, ownerUserId), eq(devices.deviceId, DEV_DEFAULT_DEVICE_ID)))
    .limit(1);

  if (!existingOwnerPinDevice) {
    const pinHash = await hasher.hash(DEV_OWNER_DEFAULT_PIN);
    const pinExpiresAt = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    await orm.insert(devices).values({
      id: uuidv7(),
      userId: ownerUserId,
      deviceId: DEV_DEFAULT_DEVICE_ID,
      deviceLabel: 'SAMAAN Dev Workstation',
      pinHash,
      pinSetAt: now,
      pinExpiresAt,
      pinFailedAttempts: 0,
      lastSeenAt: now,
      createdAt: now,
    });
  }

  await ensureDefaultImportConfig(orm, project.id, ownerUserId);

  return {
    organizationId: org.id,
    projectId: project.id,
    ownerUserId,
    storekeeperUserId,
    contractorUserId,
    pendingUserId,
    unitIds,
    warehouseIds,
  };
}

export const DEFAULT_IMPORT_PROFILE_NAME = 'MAPNA MD1 Standard (20/32/52/8)';
export const DEFAULT_IMPORT_PROFILE_DESC = 'Default Neka combined-cycle 4-sheet mapping profile';
export const DEFAULT_IMPORT_UNIT_ALIASES = [
  { sourceValue: '1', canonicalValue: 'GAS1' },
  { sourceValue: '2', canonicalValue: 'GAS2' },
] as const;

/**
 * Idempotently seeds the default MAPNA MD1 mapping profile and default unit aliases
 * for a project when it has none yet (never overwrites user-managed rows).
 */
export async function ensureDefaultImportConfig(
  orm: DbHandle['orm'],
  projectId: string,
  createdBy: string | null = null,
): Promise<void> {
  const now = new Date();
  const [existingProfile] = await orm
    .select({ id: importMappingProfiles.id })
    .from(importMappingProfiles)
    .where(eq(importMappingProfiles.projectId, projectId))
    .limit(1);
  if (!existingProfile) {
    await orm.insert(importMappingProfiles).values({
      id: uuidv7(),
      projectId,
      name: DEFAULT_IMPORT_PROFILE_NAME,
      description: DEFAULT_IMPORT_PROFILE_DESC,
      sheetAliases: {},
      columnMappings: {},
      headerRowHints: {},
      options: { date_pivot: 50, max_rows_per_sheet: 100_000 },
      isDefault: true,
      createdBy,
      createdAt: now,
      updatedAt: now,
    });
  }

  const [existingAlias] = await orm
    .select({ id: entityAliases.id })
    .from(entityAliases)
    .where(eq(entityAliases.projectId, projectId))
    .limit(1);
  if (!existingAlias) {
    for (const a of DEFAULT_IMPORT_UNIT_ALIASES) {
      await orm.insert(entityAliases).values({
        id: uuidv7(),
        projectId,
        aliasType: 'unit',
        sourceValue: a.sourceValue,
        sourceValueNorm: a.sourceValue.trim().toLowerCase(),
        canonicalValue: a.canonicalValue,
        createdBy,
        createdAt: now,
      });
    }
  }
}

// Direct CLI execution support: `pnpm --filter @samaan/api db:seed`
const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  try {
    process.loadEnvFile('.env');
  } catch {
    // .env is optional for local PGlite development
  }
  const config = loadConfig(process.env);
  const db = await createDb({
    driver: config.dbDriver,
    pgliteDataDir: config.pgliteDataDir,
    databaseUrl: config.databaseUrl,
  });
  try {
    const seeded = await seedDevDatabase(db);
    console.log('[samaan-api] Idempotent dev seed completed:', {
      organization: 'MD1',
      project: 'NK',
      organizationId: seeded.organizationId,
      projectId: seeded.projectId,
      unitsCount: Object.keys(seeded.unitIds).length,
      warehousesCount: Object.keys(seeded.warehouseIds).length,
    });
  } finally {
    await db.close();
  }
}
