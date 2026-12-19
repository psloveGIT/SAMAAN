import { z } from 'zod';
import { UuidSchema } from './ids.js';
import { IsoDateSchema, IsoDateTimeSchema } from './schemas/tenancy.js';
import { MapnaStorageClassSchema } from './storageClass.js';

export const IMPORT_SHEET_TYPES = ['in_transit', 'general', 'detail', 'freight_liquidity'] as const;

export const ImportSheetTypeSchema = z.enum(IMPORT_SHEET_TYPES);
export type ImportSheetType = z.infer<typeof ImportSheetTypeSchema>;

export const LEGACY_SHEET_NAMES: Readonly<Record<ImportSheetType, string>> = {
  in_transit: 'در راه',
  general: 'جنرال',
  detail: 'دیتیل',
  freight_liquidity: 'نقدینگی حمل',
};

export const IN_TRANSIT_FINANCIAL_FIELDS = ['freight_amount_irr'] as const;
export const FREIGHT_LIQUIDITY_FINANCIAL_FIELDS = [
  'freight_amount_irr',
  'unloading_amount_irr',
  'total_amount_irr',
] as const;

export const ImportBatchStatusSchema = z.enum([
  'staged',
  'reviewed',
  'committed',
  'failed',
  'cancelled',
]);
export type ImportBatchStatus = z.infer<typeof ImportBatchStatusSchema>;

export const ImportIssueSeveritySchema = z.enum(['error', 'warning', 'info_normalized']);
export type ImportIssueSeverity = z.infer<typeof ImportIssueSeveritySchema>;

export const ImportIssueResolutionSchema = z.enum(['open', 'accepted', 'overridden', 'skipped']);
export type ImportIssueResolution = z.infer<typeof ImportIssueResolutionSchema>;

export const ImportStagingRowStatusSchema = z.enum([
  'valid',
  'warning',
  'error',
  'skipped',
  'committed',
]);
export type ImportStagingRowStatus = z.infer<typeof ImportStagingRowStatusSchema>;

export const ImportEntityAliasTypeSchema = z.enum([
  'party',
  'unit',
  'uom',
  'system',
  'subsystem',
  'status',
  'location',
  'storage_class',
]);
export type ImportEntityAliasType = z.infer<typeof ImportEntityAliasTypeSchema>;

export const OwnerBucketSchema = z.enum(['org', 'contractor', 'site_installed']);
export type OwnerBucket = z.infer<typeof OwnerBucketSchema>;

export const QualityBucketSchema = z.enum(['unopened', 'good', 'quarantine']);
export type QualityBucket = z.infer<typeof QualityBucketSchema>;

export const LegacyMivEntryTypeSchema = z.enum(['issue', 'return']);
export type LegacyMivEntryType = z.infer<typeof LegacyMivEntryTypeSchema>;

export const ImportMappingProfileOptionsSchema = z.object({
  date_pivot: z.number().int().min(10).max(90).default(50),
  max_rows_per_sheet: z.number().int().min(1).max(200_000).default(100_000),
});
export type ImportMappingProfileOptions = z.infer<typeof ImportMappingProfileOptionsSchema>;

export const ImportMappingProfileSchema = z.object({
  id: UuidSchema,
  project_id: UuidSchema,
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  sheet_aliases: z
    .record(ImportSheetTypeSchema, z.array(z.string().trim().min(1).max(100)).max(20))
    .default({}),
  column_mappings: z
    .record(
      ImportSheetTypeSchema,
      z.record(z.string().trim().min(1).max(120), z.string().trim().min(1).max(80)),
    )
    .default({}),
  header_row_hints: z
    .record(
      ImportSheetTypeSchema,
      z.object({
        header_rows: z.number().int().min(1).max(3).optional(),
        start_row: z.number().int().min(1).max(10).optional(),
      }),
    )
    .default({}),
  options: ImportMappingProfileOptionsSchema.default({}),
  is_default: z.boolean().default(false),
  created_by: UuidSchema.nullable().optional(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
});
export type ImportMappingProfile = z.infer<typeof ImportMappingProfileSchema>;

export const EntityAliasInputSchema = z.object({
  alias_type: ImportEntityAliasTypeSchema,
  source_value: z.string().trim().min(1).max(200),
  canonical_value: z.string().trim().min(1).max(200),
});
export type EntityAliasInput = z.infer<typeof EntityAliasInputSchema>;

export const EntityAliasSchema = EntityAliasInputSchema.extend({
  id: UuidSchema,
  project_id: UuidSchema,
  source_value_norm: z.string(),
  created_by: UuidSchema.nullable().optional(),
  created_at: IsoDateTimeSchema,
});
export type EntityAlias = z.infer<typeof EntityAliasSchema>;

export const CreateImportMappingProfileInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  sheet_aliases: ImportMappingProfileSchema.shape.sheet_aliases.optional().default({}),
  column_mappings: ImportMappingProfileSchema.shape.column_mappings.optional().default({}),
  header_row_hints: ImportMappingProfileSchema.shape.header_row_hints.optional().default({}),
  options: ImportMappingProfileOptionsSchema.optional(),
  is_default: z.boolean().optional().default(false),
  aliases: z.array(EntityAliasInputSchema).max(500).optional().default([]),
});
export type CreateImportMappingProfileInput = z.infer<typeof CreateImportMappingProfileInputSchema>;

export const ImportSheetSummarySchema = z.object({
  sheet_type: ImportSheetTypeSchema,
  sheet_name: z.string(),
  header_rows: z.number().int().min(1).max(3),
  total_rows: z.number().int().nonnegative(),
  valid_rows: z.number().int().nonnegative(),
  warning_rows: z.number().int().nonnegative(),
  error_rows: z.number().int().nonnegative(),
  skipped_rows: z.number().int().nonnegative().default(0),
  error_count: z.number().int().nonnegative(),
  warning_count: z.number().int().nonnegative(),
  info_count: z.number().int().nonnegative(),
  unmapped_columns: z.array(z.string()).default([]),
  mapped_columns: z.record(z.string(), z.string()).default({}),
});
export type ImportSheetSummary = z.infer<typeof ImportSheetSummarySchema>;

export const ImportStageSummarySchema = z.object({
  total_rows: z.number().int().nonnegative(),
  error_count: z.number().int().nonnegative(),
  warning_count: z.number().int().nonnegative(),
  info_count: z.number().int().nonnegative(),
  sheets: z.array(ImportSheetSummarySchema),
  ignored_sheets: z.array(z.string()).default([]),
  missing_sheets: z.array(ImportSheetTypeSchema).default([]),
});
export type ImportStageSummary = z.infer<typeof ImportStageSummarySchema>;

export const ImportIssueSchema = z.object({
  id: UuidSchema,
  project_id: UuidSchema,
  batch_id: UuidSchema,
  staging_row_id: UuidSchema,
  sheet_type: ImportSheetTypeSchema,
  source_row_no: z.number().int().min(1),
  column_key: z.string().nullable().optional(),
  column_letter: z.string().nullable().optional(),
  rule_code: z.string().min(1).max(80),
  severity: ImportIssueSeveritySchema,
  message_fa: z.string(),
  message_en: z.string(),
  raw_value: z.string().nullable().optional(),
  suggested_value: z.string().nullable().optional(),
  resolution: ImportIssueResolutionSchema.default('open'),
  override_field: z.string().nullable().optional(),
  override_value: z.string().nullable().optional(),
  resolution_note: z.string().nullable().optional(),
  resolved_by: UuidSchema.nullable().optional(),
  resolved_at: IsoDateTimeSchema.nullable().optional(),
  created_at: IsoDateTimeSchema,
});
export type ImportIssue = z.infer<typeof ImportIssueSchema>;

export const ImportStagingRowSchema = z.object({
  id: UuidSchema,
  project_id: UuidSchema,
  batch_id: UuidSchema,
  sheet_type: ImportSheetTypeSchema,
  sheet_name: z.string(),
  source_row_no: z.number().int().min(1),
  row_hash: z.string().length(64),
  status: ImportStagingRowStatusSchema,
  raw_json: z.record(z.string(), z.unknown()),
  normalized_json: z.record(z.string(), z.unknown()),
  custom_fields: z.record(z.string(), z.unknown()).default({}),
  error_count: z.number().int().nonnegative(),
  warning_count: z.number().int().nonnegative(),
  info_count: z.number().int().nonnegative(),
  issues: z.array(ImportIssueSchema).optional(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
});
export type ImportStagingRow = z.infer<typeof ImportStagingRowSchema>;

export const ImportResolutionActionSchema = z.enum(['accept', 'override', 'skip', 'reopen']);
export type ImportResolutionAction = z.infer<typeof ImportResolutionActionSchema>;

export const ImportResolutionInputSchema = z
  .object({
    action: ImportResolutionActionSchema,
    override_field: z.string().trim().min(1).max(80).optional(),
    override_value: z.string().max(2000).nullable().optional(),
    note: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.action === 'override' && data.override_value === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['override_value'],
        message: 'override_value is required when action is override',
      });
    }
  });
export type ImportResolutionInput = z.infer<typeof ImportResolutionInputSchema>;

export const ImportBulkResolveActionSchema = z.enum(['accept', 'skip']);
export type ImportBulkResolveAction = z.infer<typeof ImportBulkResolveActionSchema>;

export const ImportBulkResolveInputSchema = z.object({
  action: ImportBulkResolveActionSchema,
  sheet: ImportSheetTypeSchema.optional(),
  severity: ImportIssueSeveritySchema.optional(),
  issueCode: z.string().trim().min(1).max(80).optional(),
  note: z.string().trim().max(500).optional(),
});
export type ImportBulkResolveInput = z.infer<typeof ImportBulkResolveInputSchema>;

export const ImportStageFileItemSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  content_base64: z.string().min(16),
});
export type ImportStageFileItem = z.infer<typeof ImportStageFileItemSchema>;

export const ImportStageJsonInputSchema = z.union([
  z.object({
    filename: z.string().trim().min(1).max(255),
    content_base64: z.string().min(16),
    profile_id: UuidSchema.optional(),
  }),
  z.object({
    files: z.array(ImportStageFileItemSchema).min(1).max(8),
    profile_id: UuidSchema.optional(),
  }),
]);
export type ImportStageJsonInput = z.infer<typeof ImportStageJsonInputSchema>;

export const ImportSheetCommitCountsSchema = z.object({
  inserted: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  unchanged: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
});
export type ImportSheetCommitCounts = z.infer<typeof ImportSheetCommitCountsSchema>;

export const ImportReconciliationWarningSchema = z.object({
  source_row_no: z.number().int().min(1),
  packing_list_no: z.string().nullable(),
  package_no: z.string().nullable(),
  expected_balance: z.string(),
  computed_balance: z.string(),
  difference: z.string(),
});
export type ImportReconciliationWarning = z.infer<typeof ImportReconciliationWarningSchema>;

export const ImportCommitResultSchema = z.object({
  batch_id: UuidSchema,
  status: z.literal('committed'),
  already_committed: z.boolean(),
  counts_by_sheet: z.record(ImportSheetTypeSchema, ImportSheetCommitCountsSchema),
  stock_moves_created: z.number().int().nonnegative(),
  legacy_mivs_created: z.number().int().nonnegative(),
  skipped_rows: z.number().int().nonnegative(),
  reconciliation_warnings: z.array(ImportReconciliationWarningSchema).default([]),
  committed_at: IsoDateTimeSchema,
});
export type ImportCommitResult = z.infer<typeof ImportCommitResultSchema>;

export const ImportBatchSchema = z.object({
  id: UuidSchema,
  project_id: UuidSchema,
  profile_id: UuidSchema.nullable().optional(),
  filename: z.string(),
  file_sha256: z.string().length(64),
  file_size_bytes: z.number().int().nonnegative(),
  status: ImportBatchStatusSchema,
  total_rows: z.number().int().nonnegative(),
  error_count: z.number().int().nonnegative(),
  warning_count: z.number().int().nonnegative(),
  info_count: z.number().int().nonnegative(),
  summary: ImportStageSummarySchema,
  commit_result: ImportCommitResultSchema.nullable().optional(),
  created_by: UuidSchema.nullable().optional(),
  committed_by: UuidSchema.nullable().optional(),
  committed_at: IsoDateTimeSchema.nullable().optional(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
});
export type ImportBatch = z.infer<typeof ImportBatchSchema>;

export const LegacyExportOptionsSchema = z.object({
  sheets: z.array(ImportSheetTypeSchema).min(1).max(4).optional(),
  include_financials: z.boolean().default(false),
  project_code: z.string().trim().min(1).max(32).optional(),
  filename: z.string().trim().min(1).max(160).optional(),
});
export type LegacyExportOptions = z.infer<typeof LegacyExportOptionsSchema>;

export const PreservedLegacyDateSchema = z.object({
  iso: IsoDateSchema,
  jalali: z.string().regex(/^\d{4}\/\d{2}\/\d{2}$/),
});
export type PreservedLegacyDate = z.infer<typeof PreservedLegacyDateSchema>;

export const ParsedLegacyMivEntrySchema = z.object({
  entry_type: LegacyMivEntryTypeSchema,
  seq_no: z.number().int().min(1),
  doc_no: z.string().min(1),
  doc_no_norm: z.string().min(1),
  doc_date: IsoDateSchema.nullable(),
  doc_date_raw: z.string().nullable(),
  doc_dates: z.array(PreservedLegacyDateSchema).optional(),
  qty: z.string().nullable(),
  is_legacy_aggregated: z.boolean(),
  pairing_warning: z.boolean(),
});
export type ParsedLegacyMivEntry = z.infer<typeof ParsedLegacyMivEntrySchema>;

export const LegacyDetailStorageClassSchema = MapnaStorageClassSchema.nullable();

export const LEGACY_PDF_DOC_TYPES = [
  'an',
  'opi',
  'opi_invite',
  'mer',
  'rep',
  'gcv',
  'miv',
  'smr',
  'bmr',
  'daor',
  'mnf',
  'packing',
  'unknown',
] as const;
export const LegacyPdfDocTypeSchema = z.enum(LEGACY_PDF_DOC_TYPES);
export type LegacyPdfDocType = z.infer<typeof LegacyPdfDocTypeSchema>;

export const LegacyPdfLinkStatusSchema = z.enum(['matched', 'unmatched', 'linked']);
export type LegacyPdfLinkStatus = z.infer<typeof LegacyPdfLinkStatusSchema>;

export const LegacyPdfMatchSourceSchema = z.enum([
  'filename',
  'pdf_text',
  'form_code',
  'manual',
  'none',
]);
export type LegacyPdfMatchSource = z.infer<typeof LegacyPdfMatchSourceSchema>;

export const LegacyPdfFileInputSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  file_size_bytes: z.number().int().nonnegative().default(0),
  extracted_text: z.string().max(40_000).optional(),
  has_text_layer: z.boolean().optional(),
  pages_scanned: z.number().int().min(0).max(10).optional(),
});
export type LegacyPdfFileInput = z.infer<typeof LegacyPdfFileInputSchema>;

export const LegacyPdfMatchInputSchema = z.object({
  files: z.array(LegacyPdfFileInputSchema).min(1).max(2000),
});
export type LegacyPdfMatchInput = z.infer<typeof LegacyPdfMatchInputSchema>;

export const LegacyPdfMatchCandidateSchema = z.object({
  filename: z.string(),
  file_size_bytes: z.number().int().nonnegative(),
  matched_doc_type: LegacyPdfDocTypeSchema,
  matched_doc_no: z.string().nullable(),
  matched_record_id: UuidSchema.nullable(),
  matched_sheet_type: ImportSheetTypeSchema.nullable(),
  matched_label: z.string().nullable(),
  confidence: z.number().int().min(0).max(100),
  status: LegacyPdfLinkStatusSchema,
  match_source: LegacyPdfMatchSourceSchema.optional(),
  is_image_scan: z.boolean().optional(),
  detected_form_codes: z.array(z.string().max(40)).max(16).optional(),
  packet_index: z.number().int().min(1).optional(),
  packet_total: z.number().int().min(1).optional(),
});
export type LegacyPdfMatchCandidate = z.infer<typeof LegacyPdfMatchCandidateSchema>;

export const CreateLegacyPdfLinksInputSchema = z.object({
  links: z.array(LegacyPdfMatchCandidateSchema).min(1).max(2000),
});
export type CreateLegacyPdfLinksInput = z.infer<typeof CreateLegacyPdfLinksInputSchema>;

export const LegacyPdfAttachmentSchema = LegacyPdfMatchCandidateSchema.extend({
  id: UuidSchema,
  project_id: UuidSchema,
  created_by: UuidSchema.nullable().optional(),
  created_at: IsoDateTimeSchema,
});
export type LegacyPdfAttachment = z.infer<typeof LegacyPdfAttachmentSchema>;
