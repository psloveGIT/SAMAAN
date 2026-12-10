import { z } from 'zod';
import { DecimalStringSchema, isZero, QTY_SCALE, WEIGHT_SCALE } from '../decimal.js';
import { UuidSchema } from '../ids.js';
import { IsoDateSchema, IsoDateTimeSchema, ProjectScopedFieldsSchema } from './tenancy.js';

export const DocLifecycleSchema = z.enum(['draft', 'submitted', 'posted']);
export type DocLifecycle = z.infer<typeof DocLifecycleSchema>;

export const DocumentTypeSchema = z.enum([
  'guard_pre_entry',
  'temporary_entry',
  'arrival',
  'opi_invitation',
  'opi_minutes',
  'mer',
  'transport_damage',
  'daor',
  'discrepancy_after_opi',
  'unidentified_material',
  'mnf',
  'replacement',
  'gcv',
  'miv_request',
  'miv_issue',
  'mr',
  'smr',
  'nsgcv',
  'purchase_request',
  'location_move',
  'stock_count',
  'liquidity',
  'inspection',
  'storage_label',
  'reversal',
]);
export type DocumentType = z.infer<typeof DocumentTypeSchema>;

export const GuardPreEntryStatusSchema = z.enum(['draft', 'verified', 'converted_to_arrival']);
export type GuardPreEntryStatus = z.infer<typeof GuardPreEntryStatusSchema>;

export const GuardPreEntrySchema = ProjectScopedFieldsSchema.extend({
  permit_no: z.string().min(1).max(64),
  permit_no_norm: z.string().min(1).max(64),
  permit_date: IsoDateSchema,
  shipment_id: UuidSchema.nullable().optional(),
  vehicle_plate: z.string().max(40).nullable().optional(),
  driver_name: z.string().max(120).nullable().optional(),
  bill_of_lading_no: z.string().max(80).nullable().optional(),
  carrier_name: z.string().max(150).nullable().optional(),
  package_count_declared: z.number().int().nonnegative().nullable().optional(),
  gross_weight_declared_kg: DecimalStringSchema(WEIGHT_SCALE).nullable().optional(),
  security_officer_name: z.string().max(120).nullable().optional(),
  attachment_ids: z.array(UuidSchema).default([]),
  status: GuardPreEntryStatusSchema.default('draft'),
  linked_arrival_id: UuidSchema.nullable().optional(),
});
export type GuardPreEntry = z.infer<typeof GuardPreEntrySchema>;

export const TemporaryEntryStatusSchema = z.enum(['inside_site', 'exited']);
export type TemporaryEntryStatus = z.infer<typeof TemporaryEntryStatusSchema>;

export const TemporaryEntrySchema = ProjectScopedFieldsSchema.extend({
  entry_no: z.string().min(1).max(64),
  guard_permit_no: z.string().max(64).nullable().optional(),
  entry_date: IsoDateSchema,
  party_id: UuidSchema.nullable().optional(),
  description: z.string().min(1).max(500),
  serial_or_plate: z.string().max(100).nullable().optional(),
  qty_text: z.string().min(1).max(80),
  expected_return_date: IsoDateSchema.nullable().optional(),
  exited_at: IsoDateTimeSchema.nullable().optional(),
  status: TemporaryEntryStatusSchema.default('inside_site'),
  remarks: z.string().max(1000).nullable().optional(),
});
export type TemporaryEntry = z.infer<typeof TemporaryEntrySchema>;

export const MivIssuanceModeSchema = z.enum(['full', 'partial']);
export type MivIssuanceMode = z.infer<typeof MivIssuanceModeSchema>;

export const MivRequestStatusSchema = z.enum(['draft', 'approved', 'partially_issued', 'closed']);
export type MivRequestStatus = z.infer<typeof MivRequestStatusSchema>;

export const MivRequestLineSchema = z.object({
  id: UuidSchema,
  material_id: UuidSchema,
  requested_qty: DecimalStringSchema(QTY_SCALE),
  issued_qty_total: DecimalStringSchema(QTY_SCALE).default('0'),
  is_5yr_spare_confirmed: z.boolean().default(false),
  remarks: z.string().max(500).nullable().optional(),
});
export type MivRequestLine = z.infer<typeof MivRequestLineSchema>;

export const MivRequestSchema = ProjectScopedFieldsSchema.extend({
  miv_no: z.string().min(1).max(64),
  miv_no_norm: z.string().min(1).max(64),
  request_date: IsoDateSchema,
  contractor_id: UuidSchema,
  requester_name: z.string().min(1).max(120),
  unit_id: UuidSchema.nullable().optional(),
  system_id: UuidSchema.nullable().optional(),
  issuance_mode: MivIssuanceModeSchema.default('full'),
  status: MivRequestStatusSchema.default('draft'),
  lines: z.array(MivRequestLineSchema).min(1),
});
export type MivRequest = z.infer<typeof MivRequestSchema>;

export const MivSourceCustodySchema = z.enum(['contractor', 'org']);
export type MivSourceCustody = z.infer<typeof MivSourceCustodySchema>;

export const MivIssueLineSchema = z.object({
  id: UuidSchema,
  miv_request_line_id: UuidSchema,
  material_id: UuidSchema,
  package_id: UuidSchema.nullable().optional(),
  lot_id: UuidSchema.nullable().optional(),
  location_id: UuidSchema,
  issued_qty: DecimalStringSchema(QTY_SCALE),
  source_custody: MivSourceCustodySchema,
});
export type MivIssueLine = z.infer<typeof MivIssueLineSchema>;

export const MivIssueSchema = ProjectScopedFieldsSchema.extend({
  miv_request_id: UuidSchema,
  issue_seq: z.number().int().min(1),
  issue_date: IsoDateSchema,
  receiver_name: z.string().min(1).max(120),
  lifecycle: DocLifecycleSchema.default('draft'),
  lines: z.array(MivIssueLineSchema).min(1),
});
export type MivIssue = z.infer<typeof MivIssueSchema>;

const UUID_PATTERN = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
export const CustodySchema = z
  .string()
  .regex(new RegExp(`^(org|contractor:${UUID_PATTERN}|site_installed:${UUID_PATTERN})$`), {
    message: 'Custody must be org, contractor:<uuid>, or site_installed:<uuid>',
  });
export type Custody = z.infer<typeof CustodySchema>;

export const BucketSchema = z.enum(['unopened', 'good', 'quarantine']);
export type Bucket = z.infer<typeof BucketSchema>;

export const StockMoveSchema = z.object({
  id: UuidSchema,
  project_id: UuidSchema,
  document_type: DocumentTypeSchema,
  document_id: UuidSchema,
  line_id: UuidSchema,
  material_id: UuidSchema,
  package_id: UuidSchema.nullable().optional(),
  lot_id: UuidSchema.nullable().optional(),
  location_id: UuidSchema,
  custody: CustodySchema,
  bucket: BucketSchema,
  qty: DecimalStringSchema(QTY_SCALE).refine((v) => !isZero(v), {
    message: 'Stock move quantity must be non-zero',
  }),
  posted_at: IsoDateTimeSchema,
  posted_by: UuidSchema,
  reversal_of: UuidSchema.nullable().optional(),
});
export type StockMove = z.infer<typeof StockMoveSchema>;
