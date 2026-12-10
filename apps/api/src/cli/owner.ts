import { pathToFileURL } from 'node:url';
import {
  DEFAULT_TRUSTED_EMAIL_DOMAINS,
  evaluatePasswordStrength,
  isTrustedEmail,
  normalizeIranMobile,
  uuidv7,
} from '@samaan/shared';
import { eq } from 'drizzle-orm';
import { type PasswordHasher, scryptHasher } from '../auth/password.js';
import { loadConfig } from '../config.js';
import { createDb, type DbHandle } from '../db/client.js';
import { ensureSchema } from '../db/migrate.js';
import { devices, projectMemberships, projects, sessions, users } from '../db/schema.js';

export interface CreateOwnerInput {
  fullNameFa: string;
  fullNameEn?: string;
  mobile: string;
  email?: string;
  username?: string;
  password: string;
}

/**
 * Server-CLI-only owner provisioning (per docs/02 & docs/10).
 * Never exposed on any public HTTP endpoint.
 */
export async function createOwnerAccount(
  db: DbHandle,
  input: CreateOwnerInput,
  hasher: PasswordHasher = scryptHasher,
): Promise<{ userId: string; mobile: string; trustedEmailBadge: boolean }> {
  await ensureSchema(db);
  const normalizedMobile = normalizeIranMobile(input.mobile);
  if (!normalizedMobile) {
    throw new Error('Invalid Iranian mobile number (expected 09XXXXXXXXX)');
  }

  const strength = evaluatePasswordStrength(input.password, {
    mobile: normalizedMobile,
    username: input.username,
    email: input.email,
  });
  if (!strength.valid) {
    throw new Error(`Weak password rejected: ${strength.reasons.join(', ')}`);
  }

  const [existingOwner] = await db.orm
    .select({ id: users.id })
    .from(users)
    .where(eq(users.isOwner, true))
    .limit(1);

  if (existingOwner) {
    throw new Error('An owner account already exists. Use reset-owner to rotate credentials.');
  }

  const email = input.email?.trim() || null;
  const emailNorm = email ? email.toLowerCase() : null;
  const username = input.username?.trim().toLowerCase() || null;
  const trustedEmailBadge = email ? isTrustedEmail(email, DEFAULT_TRUSTED_EMAIL_DOMAINS) : false;
  const passwordHash = await hasher.hash(input.password);
  const userId = uuidv7();
  const now = new Date();

  await db.orm.insert(users).values({
    id: userId,
    fullNameFa: input.fullNameFa.trim(),
    fullNameEn: input.fullNameEn?.trim() || null,
    mobile: normalizedMobile,
    email,
    emailNorm,
    username,
    usernameNorm: username,
    passwordHash,
    jobTitle: 'مالک سامانه سمان',
    organizationText: 'MAPNA MD1',
    status: 'active',
    isOwner: true,
    allowMultiSession: false,
    maxActiveSessions: 1,
    trustedEmailBadge,
    mustChangePassword: false,
    createdAt: now,
    updatedAt: now,
  });

  // Grant owner membership on any already-existing projects
  const allProjects = await db.orm.select({ id: projects.id }).from(projects);
  for (const proj of allProjects) {
    await db.orm
      .insert(projectMemberships)
      .values({
        id: uuidv7(),
        userId,
        projectId: proj.id,
        role: 'owner',
        requestedRole: 'owner',
        status: 'active',
        approvedBy: userId,
        approvedAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
  }

  return { userId, mobile: normalizedMobile, trustedEmailBadge };
}

/**
 * Server-CLI-only owner recovery: updates owner password and revokes all active sessions & PINs.
 */
export async function resetOwnerPassword(
  db: DbHandle,
  newPassword: string,
  hasher: PasswordHasher = scryptHasher,
): Promise<{ userId: string }> {
  await ensureSchema(db);
  const [owner] = await db.orm.select().from(users).where(eq(users.isOwner, true)).limit(1);
  if (!owner) {
    throw new Error('No owner account exists yet. Run create-owner first.');
  }

  const strength = evaluatePasswordStrength(newPassword, {
    mobile: owner.mobile,
    username: owner.username ?? undefined,
    email: owner.email ?? undefined,
  });
  if (!strength.valid) {
    throw new Error(`Weak password rejected: ${strength.reasons.join(', ')}`);
  }

  const now = new Date();
  const passwordHash = await hasher.hash(newPassword);

  await db.orm
    .update(users)
    .set({
      passwordHash,
      status: 'active',
      failedLoginAttempts: 0,
      lockedUntil: null,
      deactivatedAt: null,
      updatedAt: now,
    })
    .where(eq(users.id, owner.id));

  await db.orm
    .update(sessions)
    .set({ revokedAt: now, revokedReason: 'owner_cli_reset' })
    .where(eq(sessions.userId, owner.id));

  await db.orm
    .update(devices)
    .set({ pinHash: null, pinExpiresAt: null, revokedAt: now })
    .where(eq(devices.userId, owner.id));

  return { userId: owner.id };
}

function parseCliFlags(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token?.startsWith('--')) {
      const key = token.slice(2);
      const val = argv[i + 1];
      if (val && !val.startsWith('--')) {
        out[key] = val;
        i += 1;
      }
    }
  }
  return out;
}

const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  try {
    process.loadEnvFile('.env');
  } catch {
    // .env optional
  }

  const subcommand = process.argv[2];
  const flags = parseCliFlags(process.argv.slice(3));
  const config = loadConfig(process.env);
  const db = await createDb({
    driver: config.dbDriver,
    pgliteDataDir: config.pgliteDataDir,
    databaseUrl: config.databaseUrl,
  });

  try {
    if (subcommand === 'create') {
      const fullNameFa = flags.name || process.env.SAMAAN_OWNER_NAME || 'آرش ذوقی';
      const mobile = flags.mobile || process.env.SAMAAN_OWNER_MOBILE;
      const password = flags.password || process.env.SAMAAN_OWNER_PASSWORD;
      const email = flags.email || process.env.SAMAAN_OWNER_EMAIL;
      const username = flags.username || process.env.SAMAAN_OWNER_USERNAME;

      if (!mobile || !password) {
        console.error(
          'Usage: pnpm samaan:create-owner -- --name "..." --mobile 09... --email ... --password ...',
        );
        process.exitCode = 1;
      } else {
        const result = await createOwnerAccount(db, {
          fullNameFa,
          mobile,
          email,
          username,
          password,
        });
        console.log('[samaan-cli] Owner created:', result);
      }
    } else if (subcommand === 'reset') {
      const password = flags.password || process.env.SAMAAN_OWNER_PASSWORD;
      if (!password) {
        console.error('Usage: pnpm samaan:reset-owner -- --password ...');
        process.exitCode = 1;
      } else {
        const result = await resetOwnerPassword(db, password);
        console.log('[samaan-cli] Owner password reset & all sessions revoked:', result);
      }
    } else {
      console.error('Unknown subcommand. Expected "create" or "reset".');
      process.exitCode = 1;
    }
  } finally {
    await db.close();
  }
}
