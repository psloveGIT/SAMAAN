import type { ImportCommitResult, ImportStageSummary, PartyRole } from '@samaan/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').primaryKey(),
    code: text('code').notNull(),
    codeNorm: text('code_norm').notNull(),
    nameFa: text('name_fa').notNull(),
    nameEn: text('name_en').notNull(),
    logoFileId: uuid('logo_file_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    createdBy: uuid('created_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    version: integer('version').default(1).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [uniqueIndex('organizations_code_norm_uidx').on(table.codeNorm)],
);

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    codeNorm: text('code_norm').notNull(),
    nameFa: text('name_fa').notNull(),
    nameEn: text('name_en').notNull(),
    status: text('status').default('active').notNull(),
    registrationMode: text('registration_mode').default('open_with_approval').notNull(),
    trustedEmailDomains: jsonb('trusted_email_domains')
      .$type<string[]>()
      .default(['mapnagroup.com'])
      .notNull(),
    settings: jsonb('settings').$type<Record<string, unknown>>().default({}).notNull(),
    featureFlags: jsonb('feature_flags').$type<Record<string, boolean>>().default({}).notNull(),
    procurementLimits: jsonb('procurement_limits')
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),
    geoLat: doublePrecision('geo_lat'),
    geoLon: doublePrecision('geo_lon'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    createdBy: uuid('created_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    version: integer('version').default(1).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    changeSeq: bigint('change_seq', { mode: 'number' }).default(0).notNull(),
  },
  (table) => [uniqueIndex('projects_org_code_norm_uidx').on(table.organizationId, table.codeNorm)],
);

export const units = pgTable(
  'units',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    codeNorm: text('code_norm').notNull(),
    nameFa: text('name_fa').notNull(),
    nameEn: text('name_en').notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    createdBy: uuid('created_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    version: integer('version').default(1).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    changeSeq: bigint('change_seq', { mode: 'number' }).default(0).notNull(),
  },
  (table) => [uniqueIndex('units_project_code_norm_uidx').on(table.projectId, table.codeNorm)],
);

export const parties = pgTable(
  'parties',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    nameFa: text('name_fa').notNull(),
    nameEn: text('name_en').notNull(),
    shortCode: text('short_code').notNull(),
    shortCodeNorm: text('short_code_norm').notNull(),
    roles: jsonb('roles').$type<PartyRole[]>().default([]).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    createdBy: uuid('created_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    version: integer('version').default(1).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    changeSeq: bigint('change_seq', { mode: 'number' }).default(0).notNull(),
  },
  (table) => [
    uniqueIndex('parties_project_short_code_norm_uidx').on(table.projectId, table.shortCodeNorm),
  ],
);

export const warehouses = pgTable(
  'warehouses',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    codeNorm: text('code_norm').notNull(),
    nameFa: text('name_fa').notNull(),
    nameEn: text('name_en').notNull(),
    type: text('type').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    createdBy: uuid('created_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    version: integer('version').default(1).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    changeSeq: bigint('change_seq', { mode: 'number' }).default(0).notNull(),
  },
  (table) => [uniqueIndex('warehouses_project_code_norm_uidx').on(table.projectId, table.codeNorm)],
);

export const locations = pgTable(
  'locations',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id, { onDelete: 'restrict' }),
    parentId: uuid('parent_id'),
    code: text('code').notNull(),
    codeNorm: text('code_norm').notNull(),
    levelLabel: text('level_label'),
    storageClassMapna: text('storage_class_mapna').notNull(),
    capacityNotes: text('capacity_notes'),
    active: boolean('active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    createdBy: uuid('created_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    version: integer('version').default(1).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    changeSeq: bigint('change_seq', { mode: 'number' }).default(0).notNull(),
  },
  (table) => [uniqueIndex('locations_project_code_norm_uidx').on(table.projectId, table.codeNorm)],
);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    fullNameFa: text('full_name_fa').notNull(),
    fullNameEn: text('full_name_en'),
    mobile: text('mobile').notNull(),
    email: text('email'),
    emailNorm: text('email_norm'),
    username: text('username'),
    usernameNorm: text('username_norm'),
    passwordHash: text('password_hash').notNull(),
    jobTitle: text('job_title'),
    organizationText: text('organization_text'),
    status: text('status').default('pending_approval').notNull(),
    isOwner: boolean('is_owner').default(false).notNull(),
    allowMultiSession: boolean('allow_multi_session').default(false).notNull(),
    maxActiveSessions: integer('max_active_sessions').default(1).notNull(),
    trustedEmailBadge: boolean('trusted_email_badge').default(false).notNull(),
    mustChangePassword: boolean('must_change_password').default(false).notNull(),
    failedLoginAttempts: integer('failed_login_attempts').default(0).notNull(),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    totpSecretEnc: text('totp_secret_enc'),
    totpEnabled: boolean('totp_enabled').default(false).notNull(),
    preferences: jsonb('preferences').$type<Record<string, unknown>>().default({}).notNull(),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').default(1).notNull(),
  },
  (table) => [
    uniqueIndex('users_mobile_uidx').on(table.mobile),
    uniqueIndex('users_email_norm_uidx').on(table.emailNorm),
    uniqueIndex('users_username_norm_uidx').on(table.usernameNorm),
    index('users_status_idx').on(table.status),
  ],
);

export const projectMemberships = pgTable(
  'project_memberships',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    role: text('role').notNull(),
    status: text('status').default('pending').notNull(),
    requestedRole: text('requested_role'),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    rejectedReason: text('rejected_reason'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').default(1).notNull(),
  },
  (table) => [
    uniqueIndex('project_memberships_user_project_uidx').on(table.userId, table.projectId),
    index('project_memberships_project_status_idx').on(table.projectId, table.status),
  ],
);

export const invites = pgTable(
  'invites',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    codeHash: text('code_hash').notNull(),
    codePrefix: text('code_prefix').notNull(),
    role: text('role').notNull(),
    maxUses: integer('max_uses').default(1).notNull(),
    uses: integer('uses').default(0).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    autoApprove: boolean('auto_approve').default(false).notNull(),
    note: text('note'),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('invites_code_hash_uidx').on(table.codeHash),
    index('invites_project_idx').on(table.projectId),
  ],
);

export const registrationRequests = pgTable(
  'registration_requests',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    inviteId: uuid('invite_id').references(() => invites.id, { onDelete: 'set null' }),
    requestedRole: text('requested_role').notNull(),
    jobTitle: text('job_title'),
    organizationText: text('organization_text'),
    status: text('status').default('pending').notNull(),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: text('review_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('registration_requests_status_idx').on(table.status),
    index('registration_requests_user_idx').on(table.userId),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    activeProjectId: uuid('active_project_id').references(() => projects.id, {
      onDelete: 'set null',
    }),
    tokenHash: text('token_hash').notNull(),
    csrfTokenHash: text('csrf_token_hash').notNull(),
    deviceId: text('device_id').notNull(),
    deviceLabel: text('device_label'),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    rememberMe: boolean('remember_me').default(false).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).defaultNow().notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedReason: text('revoked_reason'),
  },
  (table) => [
    uniqueIndex('sessions_token_hash_uidx').on(table.tokenHash),
    index('sessions_user_revoked_idx').on(table.userId, table.revokedAt),
  ],
);

export const devices = pgTable(
  'devices',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    deviceId: text('device_id').notNull(),
    deviceLabel: text('device_label'),
    pinHash: text('pin_hash'),
    pinSetAt: timestamp('pin_set_at', { withTimezone: true }),
    pinExpiresAt: timestamp('pin_expires_at', { withTimezone: true }),
    pinFailedAttempts: integer('pin_failed_attempts').default(0).notNull(),
    pinLockedUntil: timestamp('pin_locked_until', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('devices_user_device_uidx').on(table.userId, table.deviceId)],
);

export const webauthnCredentials = pgTable(
  'webauthn_credentials',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    deviceId: text('device_id').notNull(),
    credentialId: text('credential_id').notNull(),
    publicKey: text('public_key').notNull(),
    counter: integer('counter').default(0).notNull(),
    transports: jsonb('transports').$type<string[]>().default([]).notNull(),
    deviceLabel: text('device_label'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('webauthn_credentials_credential_id_uidx').on(table.credentialId),
    index('webauthn_credentials_user_idx').on(table.userId),
  ],
);

export const otpCodes = pgTable(
  'otp_codes',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    target: text('target').notNull(),
    channel: text('channel').notNull(),
    purpose: text('purpose').notNull(),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').default(0).notNull(),
    maxAttempts: integer('max_attempts').default(5).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('otp_codes_target_purpose_idx').on(table.target, table.purpose)],
);

export const passwordResetCodes = pgTable(
  'password_reset_codes',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    issuedBy: uuid('issued_by').references(() => users.id, { onDelete: 'set null' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('password_reset_codes_hash_uidx').on(table.codeHash),
    index('password_reset_codes_user_idx').on(table.userId),
  ],
);

export const captchaChallenges = pgTable('captcha_challenges', {
  id: uuid('id').primaryKey(),
  answerHash: text('answer_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  ipAddress: text('ip_address'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const authEvents = pgTable(
  'auth_events',
  {
    id: uuid('id').primaryKey(),
    eventType: text('event_type').notNull(),
    actorUserId: uuid('actor_user_id'),
    targetUserId: uuid('target_user_id'),
    projectId: uuid('project_id'),
    sessionId: uuid('session_id'),
    deviceId: text('device_id'),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    success: boolean('success').notNull(),
    reason: text('reason'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('auth_events_created_at_idx').on(table.createdAt),
    index('auth_events_actor_idx').on(table.actorUserId),
    index('auth_events_target_idx').on(table.targetUserId),
  ],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey(),
    actorId: uuid('actor_id'),
    deviceId: text('device_id'),
    commandId: uuid('command_id'),
    projectId: uuid('project_id'),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    action: text('action').notNull(),
    beforeJson: jsonb('before_json').$type<Record<string, unknown> | null>(),
    afterJson: jsonb('after_json').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('audit_log_created_at_idx').on(table.createdAt),
    index('audit_log_project_idx').on(table.projectId),
  ],
);

// ============================================================================
// Phase 2 — Legacy Excel Import Pipeline, Core Operational & Stock Ledger
// ============================================================================

export const importMappingProfiles = pgTable(
  'import_mapping_profiles',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    description: text('description'),
    sheetAliases: jsonb('sheet_aliases').$type<Record<string, string[]>>().default({}).notNull(),
    columnMappings: jsonb('column_mappings')
      .$type<Record<string, Record<string, string>>>()
      .default({})
      .notNull(),
    headerRowHints: jsonb('header_row_hints')
      .$type<Record<string, { header_rows?: number; start_row?: number }>>()
      .default({})
      .notNull(),
    options: jsonb('options')
      .$type<{ date_pivot?: number; max_rows_per_sheet?: number }>()
      .default({})
      .notNull(),
    isDefault: boolean('is_default').default(false).notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('import_mapping_profiles_project_name_uidx').on(table.projectId, table.name),
    index('import_mapping_profiles_project_idx').on(table.projectId),
  ],
);

export const entityAliases = pgTable(
  'entity_aliases',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    aliasType: text('alias_type').notNull(),
    sourceValue: text('source_value').notNull(),
    sourceValueNorm: text('source_value_norm').notNull(),
    canonicalValue: text('canonical_value').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('entity_aliases_project_type_source_uidx').on(
      table.projectId,
      table.aliasType,
      table.sourceValueNorm,
    ),
    index('entity_aliases_project_idx').on(table.projectId),
  ],
);

export const importBatches = pgTable(
  'import_batches',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    profileId: uuid('profile_id').references(() => importMappingProfiles.id, {
      onDelete: 'set null',
    }),
    filename: text('filename').notNull(),
    fileSha256: text('file_sha256').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull(),
    status: text('status').default('staged').notNull(),
    totalRows: integer('total_rows').default(0).notNull(),
    errorCount: integer('error_count').default(0).notNull(),
    warningCount: integer('warning_count').default(0).notNull(),
    infoCount: integer('info_count').default(0).notNull(),
    summaryJson: jsonb('summary_json').$type<ImportStageSummary>().notNull(),
    commitResultJson: jsonb('commit_result_json').$type<ImportCommitResult | null>(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    committedBy: uuid('committed_by').references(() => users.id, { onDelete: 'set null' }),
    committedAt: timestamp('committed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('import_batches_project_created_idx').on(table.projectId, table.createdAt),
    index('import_batches_project_status_idx').on(table.projectId, table.status),
  ],
);

export const importStagingRows = pgTable(
  'import_staging_rows',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => importBatches.id, { onDelete: 'cascade' }),
    sheetType: text('sheet_type').notNull(),
    sheetName: text('sheet_name').notNull(),
    sourceRowNo: integer('source_row_no').notNull(),
    rowHash: text('row_hash').notNull(),
    status: text('status').default('valid').notNull(),
    rawJson: jsonb('raw_json').$type<Record<string, unknown>>().default({}).notNull(),
    normalizedJson: jsonb('normalized_json').$type<Record<string, unknown>>().default({}).notNull(),
    customFields: jsonb('custom_fields').$type<Record<string, unknown>>().default({}).notNull(),
    errorCount: integer('error_count').default(0).notNull(),
    warningCount: integer('warning_count').default(0).notNull(),
    openErrorCount: integer('open_error_count').default(0).notNull(),
    openWarningCount: integer('open_warning_count').default(0).notNull(),
    infoCount: integer('info_count').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('import_staging_rows_batch_sheet_row_idx').on(
      table.batchId,
      table.sheetType,
      table.sourceRowNo,
    ),
    index('import_staging_rows_project_batch_idx').on(table.projectId, table.batchId),
    index('import_staging_rows_batch_id_idx').on(table.batchId, table.id),
    index('import_staging_rows_batch_sheet_id_idx').on(table.batchId, table.sheetType, table.id),
  ],
);

export const importIssues = pgTable(
  'import_issues',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => importBatches.id, { onDelete: 'cascade' }),
    stagingRowId: uuid('staging_row_id')
      .notNull()
      .references(() => importStagingRows.id, { onDelete: 'cascade' }),
    sheetType: text('sheet_type').notNull(),
    sourceRowNo: integer('source_row_no').notNull(),
    columnKey: text('column_key'),
    columnLetter: text('column_letter'),
    ruleCode: text('rule_code').notNull(),
    severity: text('severity').notNull(),
    messageFa: text('message_fa').notNull(),
    messageEn: text('message_en').notNull(),
    rawValue: text('raw_value'),
    suggestedValue: text('suggested_value'),
    resolution: text('resolution').default('open').notNull(),
    overrideField: text('override_field'),
    overrideValue: text('override_value'),
    resolutionNote: text('resolution_note'),
    resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'set null' }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('import_issues_batch_sev_res_idx').on(table.batchId, table.severity, table.resolution),
    index('import_issues_row_idx').on(table.stagingRowId),
    index('import_issues_project_batch_idx').on(table.projectId, table.batchId),
    index('import_issues_batch_res_sev_code_idx').on(
      table.batchId,
      table.resolution,
      table.severity,
      table.ruleCode,
    ),
    index('import_issues_row_code_idx').on(table.stagingRowId, table.ruleCode),
  ],
);

export const inTransitRecords = pgTable(
  'in_transit_records',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    sourceRowNo: integer('source_row_no'),
    releaseNo: text('release_no'),
    releaseNoNorm: text('release_no_norm'),
    releaseDate: date('release_date'),
    supplierName: text('supplier_name'),
    dispatchOrigin: text('dispatch_origin'),
    packingListNo: text('packing_list_no'),
    packingListNoNorm: text('packing_list_no_norm'),
    packageNo: text('package_no'),
    packageNoNorm: text('package_no_norm'),
    description: text('description'),
    systemName: text('system_name'),
    subsystemName: text('subsystem_name'),
    unitCode: text('unit_code'),
    carrierName: text('carrier_name'),
    waybillNo: text('waybill_no'),
    waybillNoNorm: text('waybill_no_norm'),
    vehiclePlate: text('vehicle_plate'),
    freightAmountIrr: numeric('freight_amount_irr', { precision: 18, scale: 0 }),
    status: text('status'),
    legacyRowHash: text('legacy_row_hash').notNull(),
    lastImportBatchId: uuid('last_import_batch_id').references(() => importBatches.id, {
      onDelete: 'set null',
    }),
    customFields: jsonb('custom_fields').$type<Record<string, unknown>>().default({}).notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('in_transit_records_project_hash_uidx').on(table.projectId, table.legacyRowHash),
    index('in_transit_records_project_idx').on(table.projectId),
    index('in_transit_records_release_idx').on(table.projectId, table.releaseNoNorm),
    index('in_transit_records_project_id_idx').on(table.projectId, table.id),
    index('in_transit_records_project_source_row_idx').on(
      table.projectId,
      table.sourceRowNo,
      table.id,
    ),
  ],
);

export const generalArrivals = pgTable(
  'general_arrivals',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    sourceRowNo: integer('source_row_no'),
    arrivalDate: date('arrival_date'),
    releaseNo: text('release_no'),
    releaseNoNorm: text('release_no_norm'),
    arrivalNoticeNo: text('arrival_notice_no'),
    arrivalNoticeNoNorm: text('arrival_notice_no_norm'),
    isHandCarry: boolean('is_hand_carry').default(false).notNull(),
    supplierName: text('supplier_name'),
    packingListNo: text('packing_list_no'),
    packingListNoNorm: text('packing_list_no_norm'),
    packageCount: integer('package_count'),
    packagingType: text('packaging_type'),
    shipmentGrossWeightKg: numeric('shipment_gross_weight_kg', { precision: 14, scale: 3 }),
    shipmentNetWeightKg: numeric('shipment_net_weight_kg', { precision: 14, scale: 3 }),
    scaleWeightKg: numeric('scale_weight_kg', { precision: 14, scale: 3 }),
    lengthMm: numeric('length_mm', { precision: 10, scale: 1 }),
    widthMm: numeric('width_mm', { precision: 10, scale: 1 }),
    heightMm: numeric('height_mm', { precision: 10, scale: 1 }),
    strategyDocNo: text('strategy_doc_no'),
    invoiceNo: text('invoice_no'),
    remarks: text('remarks'),
    legacyRowHash: text('legacy_row_hash').notNull(),
    lastImportBatchId: uuid('last_import_batch_id').references(() => importBatches.id, {
      onDelete: 'set null',
    }),
    customFields: jsonb('custom_fields').$type<Record<string, unknown>>().default({}).notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('general_arrivals_project_hash_uidx').on(table.projectId, table.legacyRowHash),
    index('general_arrivals_project_idx').on(table.projectId),
    index('general_arrivals_an_idx').on(table.projectId, table.arrivalNoticeNoNorm),
    index('general_arrivals_project_id_idx').on(table.projectId, table.id),
    index('general_arrivals_project_source_row_idx').on(
      table.projectId,
      table.sourceRowNo,
      table.id,
    ),
  ],
);

export const stockLots = pgTable(
  'stock_lots',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    sourceRowNo: integer('source_row_no'),
    unitCode: text('unit_code'),
    systemName: text('system_name'),
    subsystemName: text('subsystem_name'),
    locationCode: text('location_code'),
    storageClass: text('storage_class'),
    supplierName: text('supplier_name'),
    dispatchOrigin: text('dispatch_origin'),
    contractNo: text('contract_no'),
    releaseNo: text('release_no'),
    arrivalNoticeNo: text('arrival_notice_no'),
    arrivalDate: date('arrival_date'),
    packingListNo: text('packing_list_no'),
    packingListNoNorm: text('packing_list_no_norm'),
    packageNo: text('package_no'),
    packageNoNorm: text('package_no_norm'),
    itemNo: text('item_no'),
    itemNoNorm: text('item_no_norm'),
    tagKks: text('tag_kks'),
    tagKksNorm: text('tag_kks_norm'),
    materialCode: text('material_code'),
    drawingNo: text('drawing_no'),
    descriptionEn: text('description_en'),
    descriptionFa: text('description_fa'),
    technicalInfo: text('technical_info'),
    uom: text('uom'),
    qtyPackingList: numeric('qty_packing_list', { precision: 18, scale: 3 }),
    qtyReceived: numeric('qty_received', { precision: 18, scale: 3 }),
    qtyDamaged: numeric('qty_damaged', { precision: 18, scale: 3 }),
    qtyGcv: numeric('qty_gcv', { precision: 18, scale: 3 }),
    qtyMiv: numeric('qty_miv', { precision: 18, scale: 3 }),
    qtySmr: numeric('qty_smr', { precision: 18, scale: 3 }),
    qtyBalance: numeric('qty_balance', { precision: 18, scale: 3 }),
    netWeightKg: numeric('net_weight_kg', { precision: 14, scale: 3 }),
    grossWeightKg: numeric('gross_weight_kg', { precision: 14, scale: 3 }),
    heatBatchNo: text('heat_batch_no'),
    expiryDate: date('expiry_date'),
    drumNo: text('drum_no'),
    cableStartM: numeric('cable_start_m', { precision: 18, scale: 3 }),
    cableEndM: numeric('cable_end_m', { precision: 18, scale: 3 }),
    bareCopperWeightKg: numeric('bare_copper_weight_kg', { precision: 14, scale: 3 }),
    qcStatus: text('qc_status').default('ok').notNull(),
    hasDiscrepancy: boolean('has_discrepancy').default(false).notNull(),
    arrivalNoticeId: uuid('arrival_notice_id'),
    isSparePart: boolean('is_spare_part').default(false).notNull(),
    opiStatus: text('opi_status'),
    opiNo: text('opi_no'),
    opiDate: date('opi_date'),
    merStatus: text('mer_status'),
    merNo: text('mer_no'),
    contractorName: text('contractor_name'),
    gcvNo: text('gcv_no'),
    gcvDate: date('gcv_date'),
    mivNoRaw: text('miv_no_raw'),
    mivDateRaw: text('miv_date_raw'),
    smrNoRaw: text('smr_no_raw'),
    bmrNo: text('bmr_no'),
    balanceStatus: text('balance_status'),
    smrContractorStatus: text('smr_contractor_status'),
    smrOrgStatus: text('smr_org_status'),
    smrConditionGrade: text('smr_condition_grade'),
    remarks: text('remarks'),
    legacyRowHash: text('legacy_row_hash').notNull(),
    lastImportBatchId: uuid('last_import_batch_id').references(() => importBatches.id, {
      onDelete: 'set null',
    }),
    customFields: jsonb('custom_fields').$type<Record<string, unknown>>().default({}).notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('stock_lots_project_hash_uidx').on(table.projectId, table.legacyRowHash),
    index('stock_lots_project_idx').on(table.projectId),
    index('stock_lots_packing_idx').on(
      table.projectId,
      table.packingListNoNorm,
      table.packageNoNorm,
    ),
    index('stock_lots_tag_idx').on(table.projectId, table.tagKksNorm),
    index('stock_lots_project_id_idx').on(table.projectId, table.id),
    index('stock_lots_project_source_row_idx').on(table.projectId, table.sourceRowNo, table.id),
    index('stock_lots_project_packing_no_idx').on(table.projectId, table.packingListNo),
    check(
      'stock_lots_storage_class_md1_chk',
      sql`${table.storageClass} IS NULL OR ${table.storageClass} IN ('A', 'B', 'C', 'D')`,
    ),
  ],
);

export const stockLotLegacyMivs = pgTable(
  'stock_lot_legacy_mivs',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => stockLots.id, { onDelete: 'cascade' }),
    entryType: text('entry_type').default('issue').notNull(),
    seqNo: integer('seq_no').notNull(),
    docNo: text('doc_no').notNull(),
    docNoNorm: text('doc_no_norm').notNull(),
    docDate: date('doc_date'),
    docDateRaw: text('doc_date_raw'),
    qty: numeric('qty', { precision: 18, scale: 3 }),
    isLegacyAggregated: boolean('is_legacy_aggregated').default(false).notNull(),
    pairingWarning: boolean('pairing_warning').default(false).notNull(),
    importBatchId: uuid('import_batch_id').references(() => importBatches.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('stock_lot_legacy_mivs_lot_type_seq_uidx').on(
      table.projectId,
      table.lotId,
      table.entryType,
      table.seqNo,
    ),
    index('stock_lot_legacy_mivs_lot_idx').on(table.lotId),
    index('stock_lot_legacy_mivs_project_lot_idx').on(table.projectId, table.lotId),
  ],
);

export const stockMoves = pgTable(
  'stock_moves',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => stockLots.id, { onDelete: 'restrict' }),
    moveType: text('move_type').notNull(),
    ownerBucket: text('owner_bucket').notNull(),
    qualityBucket: text('quality_bucket').notNull(),
    qtyDelta: numeric('qty_delta', { precision: 18, scale: 3 }).notNull(),
    refDocType: text('ref_doc_type'),
    refDocNo: text('ref_doc_no'),
    refDocId: uuid('ref_doc_id'),
    refLineId: uuid('ref_line_id'),
    reversalOfMoveId: uuid('reversal_of_move_id'),
    partyName: text('party_name'),
    locationCode: text('location_code'),
    note: text('note'),
    isLegacyBaseline: boolean('is_legacy_baseline').default(false).notNull(),
    importBatchId: uuid('import_batch_id').references(() => importBatches.id, {
      onDelete: 'set null',
    }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('stock_moves_project_lot_idx').on(table.projectId, table.lotId),
    index('stock_moves_project_bucket_idx').on(
      table.projectId,
      table.ownerBucket,
      table.qualityBucket,
    ),
    index('stock_moves_batch_idx').on(table.importBatchId),
    index('stock_moves_project_ref_doc_idx').on(table.projectId, table.refDocType, table.refDocId),
    index('stock_moves_project_created_idx').on(table.projectId, table.createdAt),
    index('stock_moves_reversal_idx').on(table.reversalOfMoveId),
    check(
      'stock_moves_owner_bucket_chk',
      sql`${table.ownerBucket} IN ('org', 'contractor', 'site_installed')`,
    ),
    check(
      'stock_moves_quality_bucket_chk',
      sql`${table.qualityBucket} IN ('unopened', 'good', 'quarantine')`,
    ),
    check(
      'stock_moves_move_type_chk',
      sql`${table.moveType} IN ('legacy_baseline', 'legacy_adjustment', 'arrival_in', 'opi_pass', 'opi_quarantine', 'gcv_to_contractor', 'miv_issue', 'smr_return_good', 'smr_return_quarantine', 'temp_in', 'temp_exit', 'quarantine_release', 'quarantine_writeoff', 'daor_quarantine', 'rep_out', 'rep_in', 'resupply_in', 'location_move', 'stock_count_adjust', 'reversal')`,
    ),
    check('stock_moves_qty_delta_nonzero_chk', sql`${table.qtyDelta} <> 0`),
  ],
);

export const freightLiquidityRecords = pgTable(
  'freight_liquidity_records',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    sourceRowNo: integer('source_row_no'),
    requestNo: text('request_no'),
    requestNoNorm: text('request_no_norm'),
    requestDate: date('request_date'),
    shipmentNo: text('shipment_no'),
    shipmentNoNorm: text('shipment_no_norm'),
    payeeName: text('payee_name'),
    freightAmountIrr: numeric('freight_amount_irr', { precision: 18, scale: 0 }),
    unloadingAmountIrr: numeric('unloading_amount_irr', { precision: 18, scale: 0 }),
    totalAmountIrr: numeric('total_amount_irr', { precision: 18, scale: 0 }),
    settlementDate: date('settlement_date'),
    status: text('status').default('approved').notNull(),
    costType: text('cost_type').default('freight').notNull(),
    arrivalNoticeId: uuid('arrival_notice_id'),
    inTransitRecordId: uuid('in_transit_record_id'),
    remarks: text('remarks'),
    legacyRowHash: text('legacy_row_hash').notNull(),
    lastImportBatchId: uuid('last_import_batch_id').references(() => importBatches.id, {
      onDelete: 'set null',
    }),
    customFields: jsonb('custom_fields').$type<Record<string, unknown>>().default({}).notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('freight_liquidity_records_project_hash_uidx').on(
      table.projectId,
      table.legacyRowHash,
    ),
    index('freight_liquidity_records_project_idx').on(table.projectId),
    index('freight_liquidity_records_req_idx').on(table.projectId, table.requestNoNorm),
    index('freight_liquidity_records_project_id_idx').on(table.projectId, table.id),
    index('freight_liquidity_records_project_source_row_idx').on(
      table.projectId,
      table.sourceRowNo,
      table.id,
    ),
  ],
);

export const legacyPdfAttachments = pgTable(
  'legacy_pdf_attachments',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    filename: text('filename').notNull(),
    fileSizeBytes: integer('file_size_bytes').default(0).notNull(),
    matchedDocType: text('matched_doc_type').default('unknown').notNull(),
    matchedDocNo: text('matched_doc_no'),
    matchedRecordId: uuid('matched_record_id'),
    matchedSheetType: text('matched_sheet_type'),
    matchedLabel: text('matched_label'),
    confidence: integer('confidence').default(0).notNull(),
    status: text('status').default('linked').notNull(),
    matchSource: text('match_source').default('filename').notNull(),
    isImageScan: boolean('is_image_scan').default(false).notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('legacy_pdf_attachments_project_file_target_uidx').on(
      table.projectId,
      table.filename,
      table.matchedDocType,
      sql`COALESCE(${table.matchedDocNo}, '')`,
    ),
    index('legacy_pdf_attachments_project_idx').on(table.projectId),
    check(
      'legacy_pdf_attachments_doc_type_chk',
      sql`${table.matchedDocType} IN ('an', 'opi', 'opi_invite', 'mer', 'rep', 'gcv', 'miv', 'smr', 'bmr', 'daor', 'mnf', 'packing', 'unknown')`,
    ),
    check(
      'legacy_pdf_attachments_status_chk',
      sql`${table.status} IN ('matched', 'unmatched', 'linked')`,
    ),
    check(
      'legacy_pdf_attachments_confidence_chk',
      sql`${table.confidence} >= 0 AND ${table.confidence} <= 100`,
    ),
  ],
);

// ============================================================================
// Phase 3 — Live Warehouse Operations Core Tables
// ============================================================================

export const documentSequences = pgTable(
  'document_sequences',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    docType: text('doc_type').notNull(),
    prefix: text('prefix').notNull(),
    lastSeq: integer('last_seq').default(0).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('document_sequences_proj_type_prefix_uidx').on(
      table.projectId,
      table.docType,
      table.prefix,
    ),
  ],
);

export const guardPreEntries = pgTable(
  'guard_pre_entries',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    permitNo: text('permit_no').notNull(),
    permitNoNorm: text('permit_no_norm').notNull(),
    permitDate: date('permit_date').notNull(),
    inTransitRecordId: uuid('in_transit_record_id').references(() => inTransitRecords.id, {
      onDelete: 'set null',
    }),
    supplierName: text('supplier_name'),
    carrierName: text('carrier_name'),
    vehiclePlate: text('vehicle_plate'),
    driverName: text('driver_name'),
    billOfLadingNo: text('bill_of_lading_no'),
    packageCountDeclared: integer('package_count_declared'),
    grossWeightDeclaredKg: numeric('gross_weight_declared_kg', { precision: 14, scale: 3 }),
    securityOfficerName: text('security_officer_name'),
    remarks: text('remarks'),
    status: text('status').default('draft').notNull(),
    linkedArrivalId: uuid('linked_arrival_id'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('guard_pre_entries_project_permit_uidx').on(table.projectId, table.permitNoNorm),
    index('guard_pre_entries_project_status_idx').on(table.projectId, table.status),
    check(
      'guard_pre_entries_status_chk',
      sql`${table.status} IN ('draft', 'verified', 'converted_to_arrival', 'cancelled')`,
    ),
  ],
);

export const temporaryEntries = pgTable(
  'temporary_entries',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    entryNo: text('entry_no').notNull(),
    entryNoNorm: text('entry_no_norm').notNull(),
    guardPermitNo: text('guard_permit_no'),
    entryDate: date('entry_date').notNull(),
    partyId: uuid('party_id').references(() => parties.id, { onDelete: 'set null' }),
    partyName: text('party_name').notNull(),
    vehiclePlate: text('vehicle_plate'),
    driverName: text('driver_name'),
    returnDueDate: date('return_due_date'),
    status: text('status').default('open').notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('temporary_entries_project_no_uidx').on(table.projectId, table.entryNoNorm),
    index('temporary_entries_project_status_idx').on(table.projectId, table.status),
    check(
      'temporary_entries_status_chk',
      sql`${table.status} IN ('open', 'partially_returned', 'closed')`,
    ),
  ],
);

export const temporaryEntryLines = pgTable(
  'temporary_entry_lines',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    temporaryEntryId: uuid('temporary_entry_id')
      .notNull()
      .references(() => temporaryEntries.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    description: text('description').notNull(),
    serialOrPlate: text('serial_or_plate'),
    uom: text('uom').default('PCS').notNull(),
    qtyIn: numeric('qty_in', { precision: 18, scale: 3 }).notNull(),
    qtyReturned: numeric('qty_returned', { precision: 18, scale: 3 }).default('0.000').notNull(),
    remarks: text('remarks'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('temporary_entry_lines_entry_idx').on(table.temporaryEntryId)],
);

export const temporaryEntryExits = pgTable(
  'temporary_entry_exits',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    temporaryEntryId: uuid('temporary_entry_id')
      .notNull()
      .references(() => temporaryEntries.id, { onDelete: 'cascade' }),
    exitDate: date('exit_date').notNull(),
    exitPermitNo: text('exit_permit_no'),
    receiverName: text('receiver_name'),
    linesJson: jsonb('lines_json')
      .$type<Array<{ line_id: string; description: string; qty_exit: string }>>()
      .default([])
      .notNull(),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('temporary_entry_exits_entry_idx').on(table.temporaryEntryId)],
);

export const arrivalNotices = pgTable(
  'arrival_notices',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    anNo: text('an_no').notNull(),
    anNoNorm: text('an_no_norm').notNull(),
    arrivalDate: date('arrival_date').notNull(),
    sourceType: text('source_type').default('direct').notNull(),
    inTransitRecordId: uuid('in_transit_record_id').references(() => inTransitRecords.id, {
      onDelete: 'set null',
    }),
    guardPreEntryId: uuid('guard_pre_entry_id').references(() => guardPreEntries.id, {
      onDelete: 'set null',
    }),
    isHandCarry: boolean('is_hand_carry').default(false).notNull(),
    supplierName: text('supplier_name'),
    releaseNo: text('release_no'),
    packingListNo: text('packing_list_no'),
    waybillNo: text('waybill_no'),
    vehiclePlate: text('vehicle_plate'),
    driverName: text('driver_name'),
    carrierName: text('carrier_name'),
    unitCode: text('unit_code'),
    unloadingPlace: text('unloading_place'),
    packageCount: integer('package_count'),
    packagingType: text('packaging_type'),
    grossWeightKg: numeric('gross_weight_kg', { precision: 14, scale: 3 }),
    netWeightKg: numeric('net_weight_kg', { precision: 14, scale: 3 }),
    scaleWeightKg: numeric('scale_weight_kg', { precision: 14, scale: 3 }),
    lengthMm: numeric('length_mm', { precision: 10, scale: 1 }),
    widthMm: numeric('width_mm', { precision: 10, scale: 1 }),
    heightMm: numeric('height_mm', { precision: 10, scale: 1 }),
    status: text('status').default('draft').notNull(),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by').references(() => users.id, { onDelete: 'set null' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'set null' }),
    reversalReason: text('reversal_reason'),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('arrival_notices_project_no_uidx').on(table.projectId, table.anNoNorm),
    index('arrival_notices_project_status_idx').on(table.projectId, table.status),
    check('arrival_notices_status_chk', sql`${table.status} IN ('draft', 'posted', 'cancelled')`),
  ],
);

export const arrivalNoticeLines = pgTable(
  'arrival_notice_lines',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    arrivalNoticeId: uuid('arrival_notice_id')
      .notNull()
      .references(() => arrivalNotices.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    lotId: uuid('lot_id').references(() => stockLots.id, { onDelete: 'set null' }),
    packageNo: text('package_no'),
    itemNo: text('item_no'),
    tagKks: text('tag_kks'),
    materialCode: text('material_code'),
    descriptionEn: text('description_en').notNull(),
    descriptionFa: text('description_fa'),
    technicalInfo: text('technical_info'),
    uom: text('uom').default('PCS').notNull(),
    qtyPackingList: numeric('qty_packing_list', { precision: 18, scale: 3 }),
    qtyArrived: numeric('qty_arrived', { precision: 18, scale: 3 }).notNull(),
    grossWeightKg: numeric('gross_weight_kg', { precision: 14, scale: 3 }),
    netWeightKg: numeric('net_weight_kg', { precision: 14, scale: 3 }),
    unitCode: text('unit_code'),
    systemName: text('system_name'),
    subsystemName: text('subsystem_name'),
    locationCode: text('location_code'),
    storageClass: text('storage_class'),
    isSparePart: boolean('is_spare_part').default(false).notNull(),
    remarks: text('remarks'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('arrival_notice_lines_an_idx').on(table.arrivalNoticeId),
    check(
      'arrival_notice_lines_storage_class_chk',
      sql`${table.storageClass} IS NULL OR ${table.storageClass} IN ('A', 'B', 'C', 'D')`,
    ),
  ],
);

export const opiRecords = pgTable(
  'opi_records',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    opiNo: text('opi_no').notNull(),
    opiNoNorm: text('opi_no_norm').notNull(),
    opiDate: date('opi_date').notNull(),
    arrivalNoticeId: uuid('arrival_notice_id').references(() => arrivalNotices.id, {
      onDelete: 'set null',
    }),
    inspectorName: text('inspector_name'),
    hasDiscrepancy: boolean('has_discrepancy').default(false).notNull(),
    autoIssueGcv: boolean('auto_issue_gcv').default(false).notNull(),
    gcvNoRequested: text('gcv_no_requested'),
    gcvContractorName: text('gcv_contractor_name'),
    linkedGcvId: uuid('linked_gcv_id'),
    status: text('status').default('draft').notNull(),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by').references(() => users.id, { onDelete: 'set null' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'set null' }),
    reversalReason: text('reversal_reason'),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('opi_records_project_no_uidx').on(table.projectId, table.opiNoNorm),
    index('opi_records_project_status_idx').on(table.projectId, table.status),
    check('opi_records_status_chk', sql`${table.status} IN ('draft', 'posted', 'cancelled')`),
  ],
);

export const opiLines = pgTable(
  'opi_lines',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    opiRecordId: uuid('opi_record_id')
      .notNull()
      .references(() => opiRecords.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => stockLots.id, { onDelete: 'restrict' }),
    arrivalNoticeLineId: uuid('arrival_notice_line_id').references(() => arrivalNoticeLines.id, {
      onDelete: 'set null',
    }),
    sourceOwnerBucket: text('source_owner_bucket').default('org').notNull(),
    qtyGood: numeric('qty_good', { precision: 18, scale: 3 }).default('0.000').notNull(),
    qtyQuarantine: numeric('qty_quarantine', { precision: 18, scale: 3 })
      .default('0.000')
      .notNull(),
    gcvQty: numeric('gcv_qty', { precision: 18, scale: 3 }),
    heatBatchNo: text('heat_batch_no'),
    expiryDate: date('expiry_date'),
    drumNo: text('drum_no'),
    cableStartM: numeric('cable_start_m', { precision: 18, scale: 3 }),
    cableEndM: numeric('cable_end_m', { precision: 18, scale: 3 }),
    bareCopperWeightKg: numeric('bare_copper_weight_kg', { precision: 14, scale: 3 }),
    storageClass: text('storage_class'),
    locationCode: text('location_code'),
    isSparePart: boolean('is_spare_part'),
    hasDiscrepancy: boolean('has_discrepancy').default(false).notNull(),
    discrepancyNotes: text('discrepancy_notes'),
    remarks: text('remarks'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('opi_lines_opi_idx').on(table.opiRecordId),
    check(
      'opi_lines_storage_class_chk',
      sql`${table.storageClass} IS NULL OR ${table.storageClass} IN ('A', 'B', 'C', 'D')`,
    ),
    check('opi_lines_source_owner_chk', sql`${table.sourceOwnerBucket} IN ('org', 'contractor')`),
  ],
);

export const gcvVouchers = pgTable(
  'gcv_vouchers',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    gcvNo: text('gcv_no').notNull(),
    gcvNoNorm: text('gcv_no_norm').notNull(),
    gcvDate: date('gcv_date').notNull(),
    contractorId: uuid('contractor_id').references(() => parties.id, { onDelete: 'set null' }),
    contractorName: text('contractor_name').notNull(),
    opiRecordId: uuid('opi_record_id').references(() => opiRecords.id, { onDelete: 'set null' }),
    receiverName: text('receiver_name'),
    status: text('status').default('draft').notNull(),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by').references(() => users.id, { onDelete: 'set null' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'set null' }),
    reversalReason: text('reversal_reason'),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('gcv_vouchers_project_no_uidx').on(table.projectId, table.gcvNoNorm),
    index('gcv_vouchers_project_status_idx').on(table.projectId, table.status),
    check('gcv_vouchers_status_chk', sql`${table.status} IN ('draft', 'posted', 'cancelled')`),
  ],
);

export const gcvLines = pgTable(
  'gcv_lines',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    gcvVoucherId: uuid('gcv_voucher_id')
      .notNull()
      .references(() => gcvVouchers.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => stockLots.id, { onDelete: 'restrict' }),
    qty: numeric('qty', { precision: 18, scale: 3 }).notNull(),
    qualityBucket: text('quality_bucket').default('good').notNull(),
    remarks: text('remarks'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('gcv_lines_gcv_idx').on(table.gcvVoucherId),
    check('gcv_lines_quality_chk', sql`${table.qualityBucket} IN ('good', 'unopened')`),
  ],
);

export const mivRequests = pgTable(
  'miv_requests',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    mivNo: text('miv_no').notNull(),
    mivNoNorm: text('miv_no_norm').notNull(),
    requestDate: date('request_date').notNull(),
    contractorId: uuid('contractor_id').references(() => parties.id, { onDelete: 'set null' }),
    contractorName: text('contractor_name'),
    requesterName: text('requester_name').notNull(),
    unitCode: text('unit_code'),
    systemName: text('system_name'),
    issuanceMode: text('issuance_mode').default('full').notNull(),
    status: text('status').default('approved').notNull(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'set null' }),
    cancelReason: text('cancel_reason'),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('miv_requests_project_no_uidx').on(table.projectId, table.mivNoNorm),
    index('miv_requests_project_status_idx').on(table.projectId, table.status),
    check('miv_requests_mode_chk', sql`${table.issuanceMode} IN ('full', 'partial')`),
    check(
      'miv_requests_status_chk',
      sql`${table.status} IN ('draft', 'approved', 'partially_issued', 'fully_issued', 'cancelled')`,
    ),
  ],
);

export const mivRequestLines = pgTable(
  'miv_request_lines',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    mivRequestId: uuid('miv_request_id')
      .notNull()
      .references(() => mivRequests.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => stockLots.id, { onDelete: 'restrict' }),
    requestedQty: numeric('requested_qty', { precision: 18, scale: 3 }).notNull(),
    issuedQty: numeric('issued_qty', { precision: 18, scale: 3 }).default('0.000').notNull(),
    sourceOwnerBucket: text('source_owner_bucket').notNull(),
    sourceQualityBucket: text('source_quality_bucket').default('good').notNull(),
    remarks: text('remarks'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('miv_request_lines_req_idx').on(table.mivRequestId),
    check('miv_request_lines_owner_chk', sql`${table.sourceOwnerBucket} IN ('org', 'contractor')`),
    check(
      'miv_request_lines_quality_chk',
      sql`${table.sourceQualityBucket} IN ('good', 'quarantine')`,
    ),
  ],
);

export const mivIssues = pgTable(
  'miv_issues',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    mivRequestId: uuid('miv_request_id')
      .notNull()
      .references(() => mivRequests.id, { onDelete: 'cascade' }),
    issueSeq: integer('issue_seq').notNull(),
    issueNo: text('issue_no').notNull(),
    issueDate: date('issue_date').notNull(),
    receiverName: text('receiver_name').notNull(),
    status: text('status').default('posted').notNull(),
    spareOverrideReason: text('spare_override_reason'),
    spareOverrideBy: uuid('spare_override_by').references(() => users.id, { onDelete: 'set null' }),
    quarantineOverrideReason: text('quarantine_override_reason'),
    remarks: text('remarks'),
    postedAt: timestamp('posted_at', { withTimezone: true }).defaultNow().notNull(),
    postedBy: uuid('posted_by').references(() => users.id, { onDelete: 'set null' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('miv_issues_req_seq_uidx').on(table.mivRequestId, table.issueSeq),
    index('miv_issues_project_req_idx').on(table.projectId, table.mivRequestId),
    check('miv_issues_status_chk', sql`${table.status} IN ('posted', 'reversed')`),
  ],
);

export const mivIssueLines = pgTable(
  'miv_issue_lines',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    mivIssueId: uuid('miv_issue_id')
      .notNull()
      .references(() => mivIssues.id, { onDelete: 'cascade' }),
    mivRequestLineId: uuid('miv_request_line_id')
      .notNull()
      .references(() => mivRequestLines.id, { onDelete: 'restrict' }),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => stockLots.id, { onDelete: 'restrict' }),
    issuedQty: numeric('issued_qty', { precision: 18, scale: 3 }).notNull(),
    sourceOwnerBucket: text('source_owner_bucket').notNull(),
    sourceQualityBucket: text('source_quality_bucket').default('good').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('miv_issue_lines_issue_idx').on(table.mivIssueId),
    check('miv_issue_lines_owner_chk', sql`${table.sourceOwnerBucket} IN ('org', 'contractor')`),
    check(
      'miv_issue_lines_quality_chk',
      sql`${table.sourceQualityBucket} IN ('good', 'quarantine')`,
    ),
  ],
);

export const smrReturns = pgTable(
  'smr_returns',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    smrNo: text('smr_no').notNull(),
    smrNoNorm: text('smr_no_norm').notNull(),
    returnDate: date('return_date').notNull(),
    contractorId: uuid('contractor_id').references(() => parties.id, { onDelete: 'set null' }),
    contractorName: text('contractor_name'),
    targetOwnerBucket: text('target_owner_bucket').default('contractor').notNull(),
    releaseNoteNo: text('release_note_no'),
    status: text('status').default('draft').notNull(),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by').references(() => users.id, { onDelete: 'set null' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'set null' }),
    reversalReason: text('reversal_reason'),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('smr_returns_project_no_uidx').on(table.projectId, table.smrNoNorm),
    index('smr_returns_project_status_idx').on(table.projectId, table.status),
    check('smr_returns_owner_chk', sql`${table.targetOwnerBucket} IN ('contractor', 'org')`),
    check('smr_returns_status_chk', sql`${table.status} IN ('draft', 'posted', 'cancelled')`),
  ],
);

export const smrReturnLines = pgTable(
  'smr_return_lines',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    smrReturnId: uuid('smr_return_id')
      .notNull()
      .references(() => smrReturns.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => stockLots.id, { onDelete: 'restrict' }),
    qtyReturned: numeric('qty_returned', { precision: 18, scale: 3 }).notNull(),
    conditionGrade: text('condition_grade').default('good').notNull(),
    returnReason: text('return_reason'),
    remarks: text('remarks'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('smr_return_lines_smr_idx').on(table.smrReturnId),
    check(
      'smr_return_lines_condition_chk',
      sql`${table.conditionGrade} IN ('good', 'quarantine', 'scrap')`,
    ),
  ],
);

export const bmrReports = pgTable(
  'bmr_reports',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    bmrNo: text('bmr_no').notNull(),
    bmrNoNorm: text('bmr_no_norm').notNull(),
    reportDate: date('report_date').notNull(),
    title: text('title'),
    filterJson: jsonb('filter_json').$type<Record<string, unknown>>().default({}).notNull(),
    summaryJson: jsonb('summary_json').$type<Record<string, unknown>>().default({}).notNull(),
    linesJson: jsonb('lines_json').$type<Array<Record<string, unknown>>>().default([]).notNull(),
    status: text('status').default('draft').notNull(),
    finalizedAt: timestamp('finalized_at', { withTimezone: true }),
    finalizedBy: uuid('finalized_by').references(() => users.id, { onDelete: 'set null' }),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('bmr_reports_project_no_uidx').on(table.projectId, table.bmrNoNorm),
    index('bmr_reports_project_status_idx').on(table.projectId, table.status),
    check('bmr_reports_status_chk', sql`${table.status} IN ('draft', 'finalized')`),
  ],
);

// ============================================================================
// Phase 4 — Discrepancies, Inventory Control, Procurement, Liquidity & Sync
// ============================================================================

export const merReports = pgTable(
  'mer_reports',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    merNo: text('mer_no').notNull(),
    merNoNorm: text('mer_no_norm').notNull(),
    merDate: date('mer_date').notNull(),
    opiRecordId: uuid('opi_record_id').references(() => opiRecords.id, { onDelete: 'set null' }),
    supplierName: text('supplier_name'),
    contractorName: text('contractor_name'),
    status: text('status').default('open').notNull(),
    resolutionNotes: text('resolution_notes'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'set null' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'set null' }),
    reversalReason: text('reversal_reason'),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('mer_reports_project_no_uidx').on(table.projectId, table.merNoNorm),
    index('mer_reports_project_status_idx').on(table.projectId, table.status),
    check(
      'mer_reports_status_chk',
      sql`${table.status} IN ('draft', 'open', 'in_progress', 'closed', 'cancelled')`,
    ),
  ],
);

export const merLines = pgTable(
  'mer_lines',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    merReportId: uuid('mer_report_id')
      .notNull()
      .references(() => merReports.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => stockLots.id, { onDelete: 'restrict' }),
    opiLineId: uuid('opi_line_id').references(() => opiLines.id, { onDelete: 'set null' }),
    ownerBucket: text('owner_bucket').default('org').notNull(),
    discrepancyType: text('discrepancy_type').default('damage').notNull(),
    packingListQty: numeric('packing_list_qty', { precision: 18, scale: 3 })
      .default('0.000')
      .notNull(),
    receivedQty: numeric('received_qty', { precision: 18, scale: 3 }).default('0.000').notNull(),
    discrepantQty: numeric('discrepant_qty', { precision: 18, scale: 3 }).notNull(),
    resolvedQty: numeric('resolved_qty', { precision: 18, scale: 3 }).default('0.000').notNull(),
    disposition: text('disposition').default('pending').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('mer_lines_mer_idx').on(table.merReportId),
    check('mer_lines_owner_chk', sql`${table.ownerBucket} IN ('org', 'contractor')`),
    check(
      'mer_lines_type_chk',
      sql`${table.discrepancyType} IN ('shortage', 'damage', 'wrong_item', 'excess', 'missing_docs')`,
    ),
    check(
      'mer_lines_disposition_chk',
      sql`${table.disposition} IN ('pending', 'release_to_good', 'scrap', 'return_to_supplier', 'repaired')`,
    ),
  ],
);

export const daorReports = pgTable(
  'daor_reports',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    daorNo: text('daor_no').notNull(),
    daorNoNorm: text('daor_no_norm').notNull(),
    kind: text('kind').default('damage_after_opi').notNull(),
    discoveredOn: date('discovered_on').notNull(),
    unitCode: text('unit_code'),
    partyName: text('party_name'),
    damageCategory: text('damage_category'),
    remedialAction: text('remedial_action'),
    actionBy: text('action_by'),
    insuranceClaimed: boolean('insurance_claimed').default(false).notNull(),
    insuranceNotifiedAt: date('insurance_notified_at'),
    insuranceRefNo: text('insurance_ref_no'),
    status: text('status').default('open').notNull(),
    resolutionNotes: text('resolution_notes'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'set null' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'set null' }),
    reversalReason: text('reversal_reason'),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('daor_reports_project_no_uidx').on(table.projectId, table.daorNoNorm),
    index('daor_reports_project_status_idx').on(table.projectId, table.status),
    check(
      'daor_reports_kind_chk',
      sql`${table.kind} IN ('damage_after_opi', 'discrepancy_after_opi')`,
    ),
    check(
      'daor_reports_status_chk',
      sql`${table.status} IN ('draft', 'open', 'in_progress', 'closed', 'cancelled')`,
    ),
  ],
);

export const daorLines = pgTable(
  'daor_lines',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    daorReportId: uuid('daor_report_id')
      .notNull()
      .references(() => daorReports.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => stockLots.id, { onDelete: 'restrict' }),
    ownerBucket: text('owner_bucket').default('org').notNull(),
    affectedQty: numeric('affected_qty', { precision: 18, scale: 3 }).notNull(),
    quarantinedQty: numeric('quarantined_qty', { precision: 18, scale: 3 })
      .default('0.000')
      .notNull(),
    resolvedQty: numeric('resolved_qty', { precision: 18, scale: 3 }).default('0.000').notNull(),
    disposition: text('disposition').default('pending').notNull(),
    damageCategory: text('damage_category'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('daor_lines_daor_idx').on(table.daorReportId),
    check('daor_lines_owner_chk', sql`${table.ownerBucket} IN ('org', 'contractor')`),
    check(
      'daor_lines_disposition_chk',
      sql`${table.disposition} IN ('pending', 'release_to_good', 'scrap', 'return_to_supplier', 'repaired')`,
    ),
  ],
);

export const mnfReports = pgTable(
  'mnf_reports',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    mnfNo: text('mnf_no').notNull(),
    mnfNoNorm: text('mnf_no_norm').notNull(),
    reportDate: date('report_date').notNull(),
    ncrNo: text('ncr_no'),
    unitCode: text('unit_code'),
    reason: text('reason'),
    costBearer: text('cost_bearer').default('supplier').notNull(),
    status: text('status').default('open').notNull(),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('mnf_reports_project_no_uidx').on(table.projectId, table.mnfNoNorm),
    index('mnf_reports_project_status_idx').on(table.projectId, table.status),
    check(
      'mnf_reports_status_chk',
      sql`${table.status} IN ('draft', 'open', 'closed', 'cancelled')`,
    ),
    check(
      'mnf_reports_cost_bearer_chk',
      sql`${table.costBearer} IN ('md1', 'contractor', 'supplier', 'client')`,
    ),
  ],
);

export const mnfLines = pgTable(
  'mnf_lines',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    mnfReportId: uuid('mnf_report_id')
      .notNull()
      .references(() => mnfReports.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    lotId: uuid('lot_id').references(() => stockLots.id, { onDelete: 'set null' }),
    drawingNo: text('drawing_no'),
    tagKks: text('tag_kks'),
    description: text('description').notNull(),
    uom: text('uom').default('PCS').notNull(),
    drawingQty: numeric('drawing_qty', { precision: 18, scale: 3 }).notNull(),
    rasQty: numeric('ras_qty', { precision: 18, scale: 3 }).notNull(),
    diffQty: numeric('diff_qty', { precision: 18, scale: 3 }).notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('mnf_lines_mnf_idx').on(table.mnfReportId)],
);

export const unidentifiedMaterials = pgTable(
  'unidentified_materials',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    recordNo: text('record_no').notNull(),
    recordNoNorm: text('record_no_norm').notNull(),
    foundDate: date('found_date').notNull(),
    locationCode: text('location_code'),
    description: text('description').notNull(),
    suspectedParty: text('suspected_party'),
    qtyText: text('qty_text'),
    identifiedLotId: uuid('identified_lot_id').references(() => stockLots.id, {
      onDelete: 'set null',
    }),
    dispositionNotes: text('disposition_notes'),
    status: text('status').default('open').notNull(),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('unidentified_materials_project_no_uidx').on(table.projectId, table.recordNoNorm),
    index('unidentified_materials_project_status_idx').on(table.projectId, table.status),
    check(
      'unidentified_materials_status_chk',
      sql`${table.status} IN ('open', 'identified', 'disposed', 'closed')`,
    ),
  ],
);

export const repVouchers = pgTable(
  'rep_vouchers',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    repNo: text('rep_no').notNull(),
    repNoNorm: text('rep_no_norm').notNull(),
    repDate: date('rep_date').notNull(),
    urgency: text('urgency').default('normal').notNull(),
    reason: text('reason'),
    resupplyByParty: text('resupply_by_party'),
    resupplyDueDate: date('resupply_due_date'),
    costBearer: text('cost_bearer').default('supplier').notNull(),
    status: text('status').default('draft').notNull(),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by').references(() => users.id, { onDelete: 'set null' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'set null' }),
    reversalReason: text('reversal_reason'),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('rep_vouchers_project_no_uidx').on(table.projectId, table.repNoNorm),
    index('rep_vouchers_project_status_idx').on(table.projectId, table.status),
    check('rep_vouchers_urgency_chk', sql`${table.urgency} IN ('normal', 'urgent')`),
    check('rep_vouchers_status_chk', sql`${table.status} IN ('draft', 'posted', 'cancelled')`),
    check(
      'rep_vouchers_cost_bearer_chk',
      sql`${table.costBearer} IN ('md1', 'contractor', 'supplier', 'client')`,
    ),
  ],
);

export const repLines = pgTable(
  'rep_lines',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    repVoucherId: uuid('rep_voucher_id')
      .notNull()
      .references(() => repVouchers.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    direction: text('direction').notNull(),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => stockLots.id, { onDelete: 'restrict' }),
    qty: numeric('qty', { precision: 18, scale: 3 }).notNull(),
    ownerBucket: text('owner_bucket').default('org').notNull(),
    qualityBucket: text('quality_bucket').default('good').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('rep_lines_rep_idx').on(table.repVoucherId),
    check('rep_lines_direction_chk', sql`${table.direction} IN ('out', 'in')`),
    check('rep_lines_owner_chk', sql`${table.ownerBucket} IN ('org', 'contractor')`),
    check('rep_lines_quality_chk', sql`${table.qualityBucket} IN ('good', 'quarantine')`),
  ],
);

export const resupplyObligations = pgTable(
  'resupply_obligations',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    sourceType: text('source_type').default('manual').notNull(),
    sourceDocId: uuid('source_doc_id'),
    sourceDocNo: text('source_doc_no'),
    lotId: uuid('lot_id').references(() => stockLots.id, { onDelete: 'set null' }),
    description: text('description').notNull(),
    obligatedPartyName: text('obligated_party_name').notNull(),
    qtyOwed: numeric('qty_owed', { precision: 18, scale: 3 }).notNull(),
    qtyReceivedBack: numeric('qty_received_back', { precision: 18, scale: 3 })
      .default('0.000')
      .notNull(),
    uom: text('uom').default('PCS').notNull(),
    dueDate: date('due_date'),
    status: text('status').default('open').notNull(),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('resupply_obligations_project_status_idx').on(table.projectId, table.status),
    index('resupply_obligations_source_idx').on(
      table.projectId,
      table.sourceType,
      table.sourceDocId,
    ),
    check(
      'resupply_obligations_source_chk',
      sql`${table.sourceType} IN ('mer', 'daor', 'rep', 'mnf', 'manual')`,
    ),
    check(
      'resupply_obligations_status_chk',
      sql`${table.status} IN ('open', 'partial', 'settled', 'waived')`,
    ),
  ],
);

export const resupplyReceipts = pgTable(
  'resupply_receipts',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    obligationId: uuid('obligation_id')
      .notNull()
      .references(() => resupplyObligations.id, { onDelete: 'cascade' }),
    receiptDate: date('receipt_date').notNull(),
    qtyReceived: numeric('qty_received', { precision: 18, scale: 3 }).notNull(),
    refDocNo: text('ref_doc_no'),
    lotId: uuid('lot_id').references(() => stockLots.id, { onDelete: 'set null' }),
    ownerBucket: text('owner_bucket'),
    postedToLedger: boolean('posted_to_ledger').default(false).notNull(),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('resupply_receipts_obligation_idx').on(table.obligationId)],
);

export const locationMoves = pgTable(
  'location_moves',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    moveNo: text('move_no').notNull(),
    moveNoNorm: text('move_no_norm').notNull(),
    moveDate: date('move_date').notNull(),
    reason: text('reason'),
    classMismatchOverrideReason: text('class_mismatch_override_reason'),
    classMismatchOverrideBy: uuid('class_mismatch_override_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    status: text('status').default('draft').notNull(),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by').references(() => users.id, { onDelete: 'set null' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'set null' }),
    reversalReason: text('reversal_reason'),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('location_moves_project_no_uidx').on(table.projectId, table.moveNoNorm),
    index('location_moves_project_status_idx').on(table.projectId, table.status),
    check('location_moves_status_chk', sql`${table.status} IN ('draft', 'posted', 'cancelled')`),
  ],
);

export const locationMoveLines = pgTable(
  'location_move_lines',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    locationMoveId: uuid('location_move_id')
      .notNull()
      .references(() => locationMoves.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => stockLots.id, { onDelete: 'restrict' }),
    qty: numeric('qty', { precision: 18, scale: 3 }).notNull(),
    ownerBucket: text('owner_bucket').default('org').notNull(),
    qualityBucket: text('quality_bucket').default('good').notNull(),
    fromLocationCode: text('from_location_code'),
    toLocationCode: text('to_location_code').notNull(),
    fromStorageClass: text('from_storage_class'),
    toStorageClass: text('to_storage_class'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('location_move_lines_move_idx').on(table.locationMoveId),
    check('location_move_lines_owner_chk', sql`${table.ownerBucket} IN ('org', 'contractor')`),
    check(
      'location_move_lines_quality_chk',
      sql`${table.qualityBucket} IN ('unopened', 'good', 'quarantine')`,
    ),
    check(
      'location_move_lines_to_class_chk',
      sql`${table.toStorageClass} IS NULL OR ${table.toStorageClass} IN ('A', 'B', 'C', 'D')`,
    ),
  ],
);

export const stockCounts = pgTable(
  'stock_counts',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    countNo: text('count_no').notNull(),
    countNoNorm: text('count_no_norm').notNull(),
    countDate: date('count_date').notNull(),
    warehouseCode: text('warehouse_code'),
    title: text('title'),
    status: text('status').default('submitted').notNull(),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvalNotes: text('approval_notes'),
    rejectedReason: text('rejected_reason'),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'set null' }),
    reversalReason: text('reversal_reason'),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('stock_counts_project_no_uidx').on(table.projectId, table.countNoNorm),
    index('stock_counts_project_status_idx').on(table.projectId, table.status),
    check(
      'stock_counts_status_chk',
      sql`${table.status} IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled')`,
    ),
  ],
);

export const stockCountLines = pgTable(
  'stock_count_lines',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    stockCountId: uuid('stock_count_id')
      .notNull()
      .references(() => stockCounts.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => stockLots.id, { onDelete: 'restrict' }),
    ownerBucket: text('owner_bucket').default('org').notNull(),
    qualityBucket: text('quality_bucket').default('good').notNull(),
    bookQty: numeric('book_qty', { precision: 18, scale: 3 }).default('0.000').notNull(),
    countedQty: numeric('counted_qty', { precision: 18, scale: 3 }).notNull(),
    diffQty: numeric('diff_qty', { precision: 18, scale: 3 }).default('0.000').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('stock_count_lines_count_idx').on(table.stockCountId),
    check('stock_count_lines_owner_chk', sql`${table.ownerBucket} IN ('org', 'contractor')`),
    check(
      'stock_count_lines_quality_chk',
      sql`${table.qualityBucket} IN ('unopened', 'good', 'quarantine')`,
    ),
  ],
);

export const purchaseRequests = pgTable(
  'purchase_requests',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    requestNo: text('request_no').notNull(),
    requestNoNorm: text('request_no_norm').notNull(),
    requestDate: date('request_date').notNull(),
    strategyCode: text('strategy_code'),
    hasAttachment: boolean('has_attachment').default(false).notNull(),
    urgency: text('urgency').default('normal').notNull(),
    unitCode: text('unit_code'),
    island: text('island'),
    systemName: text('system_name'),
    basisOfSupply: text('basis_of_supply').default('a').notNull(),
    basisPartyName: text('basis_party_name'),
    basisArticleNo: text('basis_article_no'),
    basisContractSection: text('basis_contract_section'),
    basisContractNo: text('basis_contract_no'),
    basisResponsibility: text('basis_responsibility'),
    basisOtherText: text('basis_other_text'),
    totalEstimatedIrr: numeric('total_estimated_irr', { precision: 18, scale: 0 })
      .default('0')
      .notNull(),
    pmCeilingIrrSnapshot: numeric('pm_ceiling_irr_snapshot', { precision: 18, scale: 0 })
      .default('500000000')
      .notNull(),
    requiresDeputyPmApproval: boolean('requires_deputy_pm_approval').default(false).notNull(),
    costCenter: text('cost_center'),
    status: text('status').default('submitted').notNull(),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('purchase_requests_project_no_uidx').on(table.projectId, table.requestNoNorm),
    index('purchase_requests_project_status_idx').on(table.projectId, table.status),
    check('purchase_requests_urgency_chk', sql`${table.urgency} IN ('normal', 'urgent')`),
    check('purchase_requests_basis_chk', sql`${table.basisOfSupply} IN ('a', 'b', 'c')`),
    check(
      'purchase_requests_status_chk',
      sql`${table.status} IN ('draft', 'submitted', 'approved', 'not_approved', 'purchased', 'received', 'cancelled')`,
    ),
  ],
);

export const purchaseRequestLines = pgTable(
  'purchase_request_lines',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    purchaseRequestId: uuid('purchase_request_id')
      .notNull()
      .references(() => purchaseRequests.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    materialCode: text('material_code'),
    description: text('description').notNull(),
    technicalSpecs: text('technical_specs'),
    qty: numeric('qty', { precision: 18, scale: 3 }).notNull(),
    uom: text('uom').default('PCS').notNull(),
    estimatedBudgetIrr: numeric('estimated_budget_irr', { precision: 18, scale: 0 })
      .default('0')
      .notNull(),
    usage: text('usage'),
    deliveredQty: numeric('delivered_qty', { precision: 18, scale: 3 }).default('0.000').notNull(),
    qcHseConfirmed: boolean('qc_hse_confirmed').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('purchase_request_lines_pr_idx').on(table.purchaseRequestId)],
);

export const mrRequests = pgTable(
  'mr_requests',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    mrNo: text('mr_no').notNull(),
    mrNoNorm: text('mr_no_norm').notNull(),
    requestDate: date('request_date').notNull(),
    requesterName: text('requester_name').notNull(),
    unitCode: text('unit_code'),
    sourceWarehouseNote: text('source_warehouse_note'),
    description: text('description').notNull(),
    qty: numeric('qty', { precision: 18, scale: 3 }).notNull(),
    uom: text('uom').default('PCS').notNull(),
    linkedArrivalId: uuid('linked_arrival_id').references(() => arrivalNotices.id, {
      onDelete: 'set null',
    }),
    status: text('status').default('submitted').notNull(),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('mr_requests_project_no_uidx').on(table.projectId, table.mrNoNorm),
    index('mr_requests_project_status_idx').on(table.projectId, table.status),
    check(
      'mr_requests_status_chk',
      sql`${table.status} IN ('draft', 'submitted', 'approved', 'fulfilled', 'cancelled')`,
    ),
  ],
);

export const syncChangeLog = pgTable(
  'sync_change_log',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    changeSeq: bigint('change_seq', { mode: 'number' }).notNull(),
    entity: text('entity').notNull(),
    entityId: uuid('entity_id').notNull(),
    op: text('op').default('upsert').notNull(),
    dataJson: jsonb('data_json').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('sync_change_log_proj_seq_uidx').on(table.projectId, table.changeSeq),
    index('sync_change_log_proj_entity_idx').on(table.projectId, table.entity),
    check('sync_change_log_op_chk', sql`${table.op} IN ('upsert', 'delete')`),
  ],
);

export const syncCommandReceipts = pgTable(
  'sync_command_receipts',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    commandId: uuid('command_id').notNull(),
    deviceId: text('device_id').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    commandType: text('command_type').notNull(),
    status: text('status').notNull(),
    changeSeq: bigint('change_seq', { mode: 'number' }),
    resultJson: jsonb('result_json').$type<Record<string, unknown>>(),
    errorJson: jsonb('error_json').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('sync_command_receipts_proj_cmd_uidx').on(table.projectId, table.commandId),
    index('sync_command_receipts_proj_device_idx').on(table.projectId, table.deviceId),
  ],
);
