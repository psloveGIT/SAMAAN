import { z } from 'zod';
import {
  add,
  compareDec,
  DIM_MM_SCALE,
  dec,
  isNegative,
  parseDecimalInput,
  QTY_SCALE,
  roundTo,
  sub,
  WEIGHT_SCALE,
} from './decimal.js';
import { UuidSchema } from './ids.js';
import type { OwnerBucket, QualityBucket } from './importer.js';
import { IsoDateSchema } from './schemas/tenancy.js';
import { MapnaStorageClassSchema } from './storageClass.js';

export const OPS_DOC_TYPES = [
  'guard_pre_entry',
  'temporary_entry',
  'arrival',
  'opi',
  'gcv',
  'miv',
  'smr',
  'bmr',
] as const;

export const OpsDocTypeSchema = z.enum(OPS_DOC_TYPES);
export type OpsDocType = z.infer<typeof OpsDocTypeSchema>;

export const OPS_DOC_DEFAULT_PREFIXES: Readonly<Record<OpsDocType, string>> = {
  guard_pre_entry: 'GPE',
  temporary_entry: 'TMP',
  arrival: 'AN',
  opi: 'OPI',
  gcv: 'GCV',
  miv: 'MIV',
  smr: 'SMR',
  bmr: 'BMR',
};

export const STOCK_MOVE_TYPES = [
  'legacy_baseline',
  'legacy_adjustment',
  'arrival_in',
  'opi_pass',
  'opi_quarantine',
  'gcv_to_contractor',
  'miv_issue',
  'smr_return_good',
  'smr_return_quarantine',
  'temp_in',
  'temp_exit',
  'quarantine_release',
  'quarantine_writeoff',
  'daor_quarantine',
  'rep_out',
  'rep_in',
  'resupply_in',
  'location_move',
  'stock_count_adjust',
  'reversal',
] as const;

export const StockMoveTypeSchema = z.enum(STOCK_MOVE_TYPES);
export type StockMoveType = z.infer<typeof StockMoveTypeSchema>;

export const OpsDocStatusSchema = z.enum(['draft', 'posted', 'cancelled']);
export type OpsDocStatus = z.infer<typeof OpsDocStatusSchema>;

export const OpsGuardPreEntryStatusSchema = z.enum([
  'draft',
  'verified',
  'converted_to_arrival',
  'cancelled',
]);
export type OpsGuardPreEntryStatus = z.infer<typeof OpsGuardPreEntryStatusSchema>;

export const OpsTemporaryEntryStatusSchema = z.enum(['open', 'partially_returned', 'closed']);
export type OpsTemporaryEntryStatus = z.infer<typeof OpsTemporaryEntryStatusSchema>;

export const OpsMivStatusSchema = z.enum([
  'draft',
  'approved',
  'partially_issued',
  'fully_issued',
  'cancelled',
]);
export type OpsMivStatus = z.infer<typeof OpsMivStatusSchema>;

export const SmrConditionGradeSchema = z.enum(['good', 'quarantine', 'scrap']);
export type SmrConditionGrade = z.infer<typeof SmrConditionGradeSchema>;

export const ArrivalSourceTypeSchema = z.enum([
  'in_transit',
  'guard_pre_entry',
  'hand_carry',
  'local_mr',
  'direct',
]);
export type ArrivalSourceType = z.infer<typeof ArrivalSourceTypeSchema>;

function normalizeScaledDecimal(
  val: string | number,
  scale: number,
  opts: { allowZero: boolean },
): string | null {
  const raw = typeof val === 'number' ? String(val) : val;
  const parsed = parseDecimalInput(raw);
  if (parsed === null) return null;
  const d = dec(parsed);
  if (opts.allowZero ? d.isNegative() : d.lte(0)) return null;
  return roundTo(d, scale);
}

export function PositiveQtySchema(scale = QTY_SCALE) {
  return z.union([z.string(), z.number()]).transform((v, ctx) => {
    const normalized = normalizeScaledDecimal(v, scale, { allowZero: false });
    if (normalized === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Quantity must be a positive decimal number',
      });
      return z.NEVER;
    }
    return normalized;
  });
}

export function NonNegativeQtySchema(scale = QTY_SCALE) {
  return z.union([z.string(), z.number()]).transform((v, ctx) => {
    const normalized = normalizeScaledDecimal(v, scale, { allowZero: true });
    if (normalized === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Value must be a non-negative decimal number',
      });
      return z.NEVER;
    }
    return normalized;
  });
}

const OptionalNonNegativeWeightSchema = NonNegativeQtySchema(WEIGHT_SCALE).nullable().optional();
const OptionalNonNegativeDimSchema = NonNegativeQtySchema(DIM_MM_SCALE).nullable().optional();
const OptionalNonNegativeQtySchema = NonNegativeQtySchema(QTY_SCALE).nullable().optional();
const OptionalCodeSchema = z.string().trim().min(1).max(64).optional();
const OptionalTextSchema = (max: number) => z.string().trim().max(max).nullable().optional();

// ============================================================================
// 1. Guard Pre-Entry (optional project-flagged 2-page security form)
// ============================================================================

export const CreateGuardPreEntryInputSchema = z.object({
  permit_no: OptionalCodeSchema,
  permit_date: IsoDateSchema,
  in_transit_record_id: UuidSchema.nullable().optional(),
  supplier_name: OptionalTextSchema(200),
  carrier_name: OptionalTextSchema(200),
  vehicle_plate: OptionalTextSchema(64),
  driver_name: OptionalTextSchema(120),
  bill_of_lading_no: OptionalTextSchema(80),
  package_count_declared: z.number().int().nonnegative().nullable().optional(),
  gross_weight_declared_kg: OptionalNonNegativeWeightSchema,
  security_officer_name: OptionalTextSchema(120),
  remarks: OptionalTextSchema(1000),
  status: z.enum(['draft', 'verified']).default('draft'),
});
export type CreateGuardPreEntryInput = z.infer<typeof CreateGuardPreEntryInputSchema>;

export const UpdateGuardPreEntryInputSchema = z.object({
  permit_date: IsoDateSchema.optional(),
  in_transit_record_id: UuidSchema.nullable().optional(),
  supplier_name: OptionalTextSchema(200),
  carrier_name: OptionalTextSchema(200),
  vehicle_plate: OptionalTextSchema(64),
  driver_name: OptionalTextSchema(120),
  bill_of_lading_no: OptionalTextSchema(80),
  package_count_declared: z.number().int().nonnegative().nullable().optional(),
  gross_weight_declared_kg: OptionalNonNegativeWeightSchema,
  security_officer_name: OptionalTextSchema(120),
  remarks: OptionalTextSchema(1000),
  status: z.enum(['draft', 'verified', 'cancelled']).optional(),
});
export type UpdateGuardPreEntryInput = z.infer<typeof UpdateGuardPreEntryInputSchema>;

// ============================================================================
// 2. Temporary Entries & Re-Exit (standalone register with temp_exit tracking)
// ============================================================================

export const TemporaryEntryLineInputSchema = z.object({
  description: z.string().trim().min(1).max(500),
  serial_or_plate: OptionalTextSchema(120),
  uom: z.string().trim().min(1).max(32).default('PCS'),
  qty_in: PositiveQtySchema(QTY_SCALE),
  remarks: OptionalTextSchema(500),
});
export type TemporaryEntryLineInput = z.infer<typeof TemporaryEntryLineInputSchema>;

export const CreateTemporaryEntryInputSchema = z.object({
  entry_no: OptionalCodeSchema,
  entry_date: IsoDateSchema,
  party_id: UuidSchema.nullable().optional(),
  party_name: z.string().trim().min(1).max(200),
  guard_permit_no: OptionalTextSchema(64),
  vehicle_plate: OptionalTextSchema(64),
  driver_name: OptionalTextSchema(120),
  return_due_date: IsoDateSchema.nullable().optional(),
  remarks: OptionalTextSchema(1000),
  lines: z.array(TemporaryEntryLineInputSchema).min(1),
});
export type CreateTemporaryEntryInput = z.infer<typeof CreateTemporaryEntryInputSchema>;

export const RecordTempExitInputSchema = z.object({
  exit_date: IsoDateSchema,
  exit_permit_no: OptionalTextSchema(64),
  receiver_name: OptionalTextSchema(120),
  remarks: OptionalTextSchema(1000),
  lines: z
    .array(
      z.object({
        line_id: UuidSchema,
        qty_exit: PositiveQtySchema(QTY_SCALE),
      }),
    )
    .min(1),
});
export type RecordTempExitInput = z.infer<typeof RecordTempExitInputSchema>;

// ============================================================================
// 3. Arrival Notice (AN)
// ============================================================================

export const ArrivalLineInputSchema = z.object({
  lot_id: UuidSchema.nullable().optional(),
  package_no: OptionalTextSchema(100),
  item_no: OptionalTextSchema(64),
  tag_kks: OptionalTextSchema(120),
  material_code: OptionalTextSchema(120),
  description_en: z.string().trim().min(1).max(500),
  description_fa: OptionalTextSchema(500),
  technical_info: OptionalTextSchema(300),
  uom: z.string().trim().min(1).max(32).default('PCS'),
  qty_packing_list: OptionalNonNegativeQtySchema,
  qty_arrived: PositiveQtySchema(QTY_SCALE),
  gross_weight_kg: OptionalNonNegativeWeightSchema,
  net_weight_kg: OptionalNonNegativeWeightSchema,
  unit_code: OptionalTextSchema(32),
  system_name: OptionalTextSchema(120),
  subsystem_name: OptionalTextSchema(120),
  location_code: OptionalTextSchema(64),
  storage_class: MapnaStorageClassSchema.nullable().optional(),
  is_spare_part: z.boolean().default(false),
  remarks: OptionalTextSchema(500),
});
export type ArrivalLineInput = z.infer<typeof ArrivalLineInputSchema>;

export const CreateArrivalInputSchema = z.object({
  an_no: OptionalCodeSchema,
  source_type: ArrivalSourceTypeSchema.default('direct'),
  in_transit_record_id: UuidSchema.nullable().optional(),
  guard_pre_entry_id: UuidSchema.nullable().optional(),
  arrival_date: IsoDateSchema,
  is_hand_carry: z.boolean().default(false),
  supplier_name: OptionalTextSchema(200),
  release_no: OptionalTextSchema(100),
  packing_list_no: OptionalTextSchema(100),
  waybill_no: OptionalTextSchema(80),
  vehicle_plate: OptionalTextSchema(64),
  driver_name: OptionalTextSchema(120),
  carrier_name: OptionalTextSchema(200),
  unit_code: OptionalTextSchema(32),
  unloading_place: OptionalTextSchema(120),
  gross_weight_kg: OptionalNonNegativeWeightSchema,
  net_weight_kg: OptionalNonNegativeWeightSchema,
  scale_weight_kg: OptionalNonNegativeWeightSchema,
  length_mm: OptionalNonNegativeDimSchema,
  width_mm: OptionalNonNegativeDimSchema,
  height_mm: OptionalNonNegativeDimSchema,
  package_count: z.number().int().nonnegative().nullable().optional(),
  packaging_type: OptionalTextSchema(100),
  remarks: OptionalTextSchema(1000),
  lines: z.array(ArrivalLineInputSchema).min(1),
});
export type CreateArrivalInput = z.infer<typeof CreateArrivalInputSchema>;

export const ConvertGuardPreEntryToAnInputSchema = z.object({
  an_no: OptionalCodeSchema,
  arrival_date: IsoDateSchema.optional(),
  unit_code: OptionalTextSchema(32),
  unloading_place: OptionalTextSchema(120),
  packing_list_no: OptionalTextSchema(100),
  release_no: OptionalTextSchema(100),
  remarks: OptionalTextSchema(1000),
  lines: z.array(ArrivalLineInputSchema).optional().default([]),
});
export type ConvertGuardPreEntryToAnInput = z.infer<typeof ConvertGuardPreEntryToAnInputSchema>;

export const OpsReverseInputSchema = z.object({
  reason: z.string().trim().min(2).max(500).optional(),
});
export type OpsReverseInput = z.infer<typeof OpsReverseInputSchema>;

// ============================================================================
// 4. OPI Inspection
// ============================================================================

export const OpiLineInputSchema = z
  .object({
    lot_id: UuidSchema,
    arrival_notice_line_id: UuidSchema.nullable().optional(),
    source_owner_bucket: z.enum(['org', 'contractor']).default('org'),
    qty_good: NonNegativeQtySchema(QTY_SCALE).default('0.000'),
    qty_quarantine: NonNegativeQtySchema(QTY_SCALE).default('0.000'),
    gcv_qty: OptionalNonNegativeQtySchema,
    heat_batch_no: OptionalTextSchema(100),
    expiry_date: IsoDateSchema.nullable().optional(),
    drum_no: OptionalTextSchema(80),
    cable_start_m: OptionalNonNegativeQtySchema,
    cable_end_m: OptionalNonNegativeQtySchema,
    bare_copper_weight_kg: OptionalNonNegativeWeightSchema,
    storage_class: MapnaStorageClassSchema.nullable().optional(),
    location_code: OptionalTextSchema(64),
    is_spare_part: z.boolean().optional(),
    has_discrepancy: z.boolean().default(false),
    discrepancy_notes: OptionalTextSchema(1000),
    remarks: OptionalTextSchema(500),
  })
  .superRefine((line, ctx) => {
    const total = add(line.qty_good, line.qty_quarantine);
    if (compareDec(total, 0) <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['qty_good'],
        message: 'qty_good + qty_quarantine must be greater than zero',
      });
    }
    if (
      line.gcv_qty !== null &&
      line.gcv_qty !== undefined &&
      compareDec(line.gcv_qty, line.qty_good) > 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['gcv_qty'],
        message: 'gcv_qty cannot exceed qty_good',
      });
    }
  });
export type OpiLineInput = z.infer<typeof OpiLineInputSchema>;

export const CreateOpiInputSchema = z
  .object({
    opi_no: OptionalCodeSchema,
    opi_date: IsoDateSchema,
    arrival_notice_id: UuidSchema.nullable().optional(),
    inspector_name: OptionalTextSchema(120),
    remarks: OptionalTextSchema(1000),
    auto_issue_gcv: z.boolean().default(false),
    gcv_no: OptionalCodeSchema,
    gcv_contractor_name: OptionalTextSchema(200),
    lines: z.array(OpiLineInputSchema).min(1),
  })
  .superRefine((data, ctx) => {
    if (data.auto_issue_gcv && !data.gcv_contractor_name?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['gcv_contractor_name'],
        message: 'gcv_contractor_name is required when auto_issue_gcv is enabled',
      });
    }
  });
export type CreateOpiInput = z.infer<typeof CreateOpiInputSchema>;

// ============================================================================
// 5. Goods Custody Voucher (GCV)
// ============================================================================

export const GcvLineInputSchema = z.object({
  lot_id: UuidSchema,
  qty: PositiveQtySchema(QTY_SCALE),
  quality_bucket: z.enum(['good', 'unopened']).default('good'),
  remarks: OptionalTextSchema(500),
});
export type GcvLineInput = z.infer<typeof GcvLineInputSchema>;

export const CreateGcvInputSchema = z.object({
  gcv_no: OptionalCodeSchema,
  gcv_date: IsoDateSchema,
  contractor_id: UuidSchema.nullable().optional(),
  contractor_name: z.string().trim().min(1).max(200),
  opi_record_id: UuidSchema.nullable().optional(),
  receiver_name: OptionalTextSchema(120),
  remarks: OptionalTextSchema(1000),
  lines: z.array(GcvLineInputSchema).min(1),
});
export type CreateGcvInput = z.infer<typeof CreateGcvInputSchema>;

// ============================================================================
// 6. Material Issue Voucher (MIV — 1-shot & multi-stage partial issuance)
// ============================================================================

export const MivRequestLineInputSchema = z.object({
  lot_id: UuidSchema,
  requested_qty: PositiveQtySchema(QTY_SCALE),
  source_owner_bucket: z.enum(['org', 'contractor']),
  source_quality_bucket: z.enum(['good', 'quarantine']).default('good'),
  remarks: OptionalTextSchema(500),
});
export type MivRequestLineInput = z.infer<typeof MivRequestLineInputSchema>;

export const CreateMivRequestInputSchema = z
  .object({
    miv_no: OptionalCodeSchema,
    request_date: IsoDateSchema,
    contractor_id: UuidSchema.nullable().optional(),
    contractor_name: OptionalTextSchema(200),
    requester_name: z.string().trim().min(1).max(120),
    unit_code: OptionalTextSchema(32),
    system_name: OptionalTextSchema(120),
    issuance_mode: z.enum(['full', 'partial']).default('full'),
    status: z.enum(['draft', 'approved']).default('approved'),
    remarks: OptionalTextSchema(1000),
    issue_immediately: z.boolean().default(false),
    issue_date: IsoDateSchema.optional(),
    receiver_name: OptionalTextSchema(120),
    spare_override_reason: OptionalTextSchema(500),
    allow_quarantine_override: z.boolean().default(false),
    quarantine_override_reason: OptionalTextSchema(500),
    lines: z.array(MivRequestLineInputSchema).min(1),
  })
  .superRefine((data, ctx) => {
    if (data.issue_immediately && (!data.receiver_name || data.receiver_name.trim().length < 2)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['receiver_name'],
        message: 'receiver_name is required when issue_immediately is true',
      });
    }
  });
export type CreateMivRequestInput = z.infer<typeof CreateMivRequestInputSchema>;

export const CreateMivIssueInputSchema = z.object({
  issue_date: IsoDateSchema,
  receiver_name: z.string().trim().min(2).max(120),
  remarks: OptionalTextSchema(1000),
  spare_override_reason: OptionalTextSchema(500),
  allow_quarantine_override: z.boolean().default(false),
  quarantine_override_reason: OptionalTextSchema(500),
  over_request_override_reason: OptionalTextSchema(500),
  lines: z
    .array(
      z.object({
        miv_request_line_id: UuidSchema,
        issued_qty: PositiveQtySchema(QTY_SCALE),
        source_owner_bucket: z.enum(['org', 'contractor']).optional(),
        source_quality_bucket: z.enum(['good', 'quarantine']).optional(),
      }),
    )
    .min(1),
});
export type CreateMivIssueInput = z.infer<typeof CreateMivIssueInputSchema>;

export const CancelMivInputSchema = z.object({
  reason: OptionalTextSchema(500),
});
export type CancelMivInput = z.infer<typeof CancelMivInputSchema>;

// ============================================================================
// 7. Surplus Material Return (SMR)
// ============================================================================

export const SmrLineInputSchema = z.object({
  lot_id: UuidSchema,
  qty_returned: PositiveQtySchema(QTY_SCALE),
  condition_grade: SmrConditionGradeSchema.default('good'),
  return_reason: OptionalTextSchema(500),
  remarks: OptionalTextSchema(500),
});
export type SmrLineInput = z.infer<typeof SmrLineInputSchema>;

export const CreateSmrInputSchema = z.object({
  smr_no: OptionalCodeSchema,
  return_date: IsoDateSchema,
  contractor_id: UuidSchema.nullable().optional(),
  contractor_name: OptionalTextSchema(200),
  target_owner_bucket: z.enum(['contractor', 'org']).default('contractor'),
  release_note_no: OptionalTextSchema(100),
  remarks: OptionalTextSchema(1000),
  lines: z.array(SmrLineInputSchema).min(1),
});
export type CreateSmrInput = z.infer<typeof CreateSmrInputSchema>;

// ============================================================================
// 8. Balance Material Report (BMR)
// ============================================================================

export const BmrFilterQuerySchema = z.object({
  unit_code: OptionalTextSchema(32),
  contractor_name: OptionalTextSchema(200),
  supplier_name: OptionalTextSchema(200),
  lot_id: UuidSchema.optional(),
});
export type BmrFilterQuery = z.infer<typeof BmrFilterQuerySchema>;

export const CreateBmrReportInputSchema = BmrFilterQuerySchema.extend({
  bmr_no: OptionalCodeSchema,
  report_date: IsoDateSchema,
  title: OptionalTextSchema(200),
  remarks: OptionalTextSchema(1000),
  finalize: z.boolean().default(false),
});
export type CreateBmrReportInput = z.infer<typeof CreateBmrReportInputSchema>;

// ============================================================================
// Pure Deterministic Lot-Bucket Ledger Math (exact decimal.js)
// ============================================================================

export interface LotBucketBalances {
  unopened_org: string;
  good_org: string;
  quarantine_org: string;
  unopened_contractor: string;
  good_contractor: string;
  quarantine_contractor: string;
  site_installed: string;
  total_on_hand: string;
}

export const EMPTY_LOT_BUCKET_BALANCES: LotBucketBalances = {
  unopened_org: '0.000',
  good_org: '0.000',
  quarantine_org: '0.000',
  unopened_contractor: '0.000',
  good_contractor: '0.000',
  quarantine_contractor: '0.000',
  site_installed: '0.000',
  total_on_hand: '0.000',
};

export interface BucketMoveEntry {
  owner_bucket: OwnerBucket;
  quality_bucket: QualityBucket;
  qty_delta: string;
}

function finalizeLotBucketBalances(raw: {
  unopened_org: string;
  good_org: string;
  quarantine_org: string;
  unopened_contractor: string;
  good_contractor: string;
  quarantine_contractor: string;
  site_installed: string;
}): LotBucketBalances {
  const unopened_org = roundTo(raw.unopened_org, QTY_SCALE);
  const good_org = roundTo(raw.good_org, QTY_SCALE);
  const quarantine_org = roundTo(raw.quarantine_org, QTY_SCALE);
  const unopened_contractor = roundTo(raw.unopened_contractor, QTY_SCALE);
  const good_contractor = roundTo(raw.good_contractor, QTY_SCALE);
  const quarantine_contractor = roundTo(raw.quarantine_contractor, QTY_SCALE);
  const site_installed = roundTo(raw.site_installed, QTY_SCALE);

  const total_on_hand = roundTo(
    dec(unopened_org)
      .plus(good_org)
      .plus(quarantine_org)
      .plus(unopened_contractor)
      .plus(good_contractor)
      .plus(quarantine_contractor),
    QTY_SCALE,
  );

  return {
    unopened_org,
    good_org,
    quarantine_org,
    unopened_contractor,
    good_contractor,
    quarantine_contractor,
    site_installed,
    total_on_hand,
  };
}

function applyDeltaToRaw(
  raw: {
    unopened_org: string;
    good_org: string;
    quarantine_org: string;
    unopened_contractor: string;
    good_contractor: string;
    quarantine_contractor: string;
    site_installed: string;
  },
  move: BucketMoveEntry,
): void {
  if (move.owner_bucket === 'site_installed') {
    raw.site_installed = add(raw.site_installed, move.qty_delta);
    return;
  }
  const field = `${move.quality_bucket}_${move.owner_bucket}` as
    | 'unopened_org'
    | 'good_org'
    | 'quarantine_org'
    | 'unopened_contractor'
    | 'good_contractor'
    | 'quarantine_contractor';
  raw[field] = add(raw[field], move.qty_delta);
}

export function aggregateLotMovesToBuckets(moves: readonly BucketMoveEntry[]): LotBucketBalances {
  const raw = {
    unopened_org: '0',
    good_org: '0',
    quarantine_org: '0',
    unopened_contractor: '0',
    good_contractor: '0',
    quarantine_contractor: '0',
    site_installed: '0',
  };
  for (const m of moves) {
    applyDeltaToRaw(raw, m);
  }
  return finalizeLotBucketBalances(raw);
}

export function getAvailableBucketQty(
  balances: LotBucketBalances,
  owner: OwnerBucket,
  quality: QualityBucket,
): string {
  if (owner === 'site_installed') {
    return balances.site_installed;
  }
  const key = `${quality}_${owner}` as
    | 'unopened_org'
    | 'good_org'
    | 'quarantine_org'
    | 'unopened_contractor'
    | 'good_contractor'
    | 'quarantine_contractor';
  return balances[key];
}

export interface BucketStockViolation {
  owner_bucket: OwnerBucket;
  quality_bucket: QualityBucket;
  available: string;
  requested: string;
  resulting: string;
}

export type ValidateBucketMovesResult =
  | { ok: true; next: LotBucketBalances }
  | { ok: false; violation: BucketStockViolation };

/**
 * Validates that applying `proposed` moves to `current` balances never creates
 * a negative quantity in ANY `(owner_bucket, quality_bucket)` tuple.
 */
export function validateBucketMoves(
  current: LotBucketBalances,
  proposed: readonly BucketMoveEntry[],
): ValidateBucketMovesResult {
  const raw = {
    unopened_org: current.unopened_org,
    good_org: current.good_org,
    quarantine_org: current.quarantine_org,
    unopened_contractor: current.unopened_contractor,
    good_contractor: current.good_contractor,
    quarantine_contractor: current.quarantine_contractor,
    site_installed: current.site_installed,
  };

  const negativeRequests = new Map<string, string>();
  const touched = new Map<string, { owner: OwnerBucket; quality: QualityBucket }>();

  for (const move of proposed) {
    const key =
      move.owner_bucket === 'site_installed'
        ? 'site_installed|good'
        : `${move.owner_bucket}|${move.quality_bucket}`;
    const storedQuality: QualityBucket =
      move.owner_bucket === 'site_installed' ? 'good' : move.quality_bucket;
    touched.set(key, { owner: move.owner_bucket, quality: storedQuality });
    if (isNegative(move.qty_delta)) {
      const absDelta = dec(move.qty_delta).abs().toFixed();
      negativeRequests.set(key, add(negativeRequests.get(key) ?? '0', absDelta));
    }
    applyDeltaToRaw(raw, move);
  }

  const next = finalizeLotBucketBalances(raw);

  for (const [key, { owner, quality }] of touched.entries()) {
    const resulting = getAvailableBucketQty(next, owner, quality);
    if (isNegative(resulting)) {
      const available = getAvailableBucketQty(current, owner, quality);
      const requested = roundTo(negativeRequests.get(key) ?? sub(available, resulting), QTY_SCALE);
      return {
        ok: false,
        violation: {
          owner_bucket: owner,
          quality_bucket: quality,
          available,
          requested,
          resulting,
        },
      };
    }
  }

  return { ok: true, next };
}

export function computeTemporaryEntryStatus(
  lines: ReadonlyArray<{ qty_in: string; qty_returned: string }>,
): OpsTemporaryEntryStatus {
  if (lines.length === 0) return 'open';
  let anyReturned = false;
  let allReturned = true;
  for (const line of lines) {
    if (compareDec(line.qty_returned, 0) > 0) {
      anyReturned = true;
    }
    if (compareDec(line.qty_returned, line.qty_in) < 0) {
      allReturned = false;
    }
  }
  if (allReturned && anyReturned) return 'closed';
  if (anyReturned) return 'partially_returned';
  return 'open';
}

export function computeMivRequestStatus(
  lines: ReadonlyArray<{ requested_qty: string; issued_qty: string }>,
  currentStatus: OpsMivStatus,
): OpsMivStatus {
  if (currentStatus === 'cancelled') return 'cancelled';
  if (lines.length === 0) return currentStatus;
  let anyIssued = false;
  let allIssued = true;
  for (const line of lines) {
    if (compareDec(line.issued_qty, 0) > 0) {
      anyIssued = true;
    }
    if (compareDec(line.issued_qty, line.requested_qty) < 0) {
      allIssued = false;
    }
  }
  if (allIssued && anyIssued) return 'fully_issued';
  if (anyIssued) return 'partially_issued';
  return currentStatus === 'draft' ? 'draft' : 'approved';
}

export function smrConditionToQualityBucket(grade: SmrConditionGrade): {
  quality_bucket: QualityBucket;
  move_type: 'smr_return_good' | 'smr_return_quarantine';
} {
  if (grade === 'good') {
    return { quality_bucket: 'good', move_type: 'smr_return_good' };
  }
  return { quality_bucket: 'quarantine', move_type: 'smr_return_quarantine' };
}

export type SparePartRingFenceResult =
  | { allowed: true; overridden: boolean }
  | {
      allowed: false;
      code: 'SPARE_PART_RINGFENCED';
      reason: 'role_unauthorized' | 'reason_required';
    };

export function checkSparePartRingFence(params: {
  isSparePart: boolean;
  canOverride: boolean;
  reason?: string | null;
}): SparePartRingFenceResult {
  if (!params.isSparePart) {
    return { allowed: true, overridden: false };
  }
  if (!params.canOverride) {
    return { allowed: false, code: 'SPARE_PART_RINGFENCED', reason: 'role_unauthorized' };
  }
  if (!params.reason || params.reason.trim().length < 3) {
    return { allowed: false, code: 'SPARE_PART_RINGFENCED', reason: 'reason_required' };
  }
  return { allowed: true, overridden: true };
}

export interface BmrMoveInput {
  move_type: string;
  owner_bucket: OwnerBucket;
  quality_bucket: QualityBucket;
  qty_delta: string;
  reversal_of_move_type?: string | null;
}

export interface BmrMetrics {
  received: string;
  org_unopened: string;
  org_good: string;
  org_quarantine: string;
  org_balance: string;
  contractor_unopened: string;
  contractor_good: string;
  contractor_quarantine: string;
  contractor_balance: string;
  quarantine_balance: string;
  site_issued: string;
  smr_returned: string;
  net_consumed: string;
}

export function computeBmrMetricsFromMoves(moves: readonly BmrMoveInput[]): BmrMetrics {
  const balances = aggregateLotMovesToBuckets(moves);
  let received = dec(0);
  let siteIssued = dec(0);
  let smrReturned = dec(0);
  let hasLiveReceive = false;

  for (const m of moves) {
    const effectiveType =
      m.move_type === 'reversal' && m.reversal_of_move_type ? m.reversal_of_move_type : m.move_type;
    const d = dec(m.qty_delta);

    if (effectiveType === 'arrival_in') {
      hasLiveReceive = true;
      received = received.plus(d);
    } else if (effectiveType === 'miv_issue' && m.owner_bucket === 'site_installed') {
      siteIssued = siteIssued.plus(d);
    } else if (
      (effectiveType === 'smr_return_good' || effectiveType === 'smr_return_quarantine') &&
      m.owner_bucket === 'site_installed'
    ) {
      smrReturned = smrReturned.minus(d);
    }
  }

  // Fallback for legacy imported lots (which carry baseline balance moves instead of arrival_in)
  if (!hasLiveReceive && moves.length > 0) {
    const totalPhysical = dec(balances.total_on_hand).plus(balances.site_installed);
    received = totalPhysical;
    if (siteIssued.isZero() && smrReturned.isZero()) {
      siteIssued = dec(balances.site_installed);
    }
  }

  const orgBalance = dec(balances.unopened_org)
    .plus(balances.good_org)
    .plus(balances.quarantine_org);
  const contractorBalance = dec(balances.unopened_contractor)
    .plus(balances.good_contractor)
    .plus(balances.quarantine_contractor);
  const quarantineBalance = dec(balances.quarantine_org).plus(balances.quarantine_contractor);
  const netConsumed = siteIssued.minus(smrReturned);

  return {
    received: roundTo(received, QTY_SCALE),
    org_unopened: balances.unopened_org,
    org_good: balances.good_org,
    org_quarantine: balances.quarantine_org,
    org_balance: roundTo(orgBalance, QTY_SCALE),
    contractor_unopened: balances.unopened_contractor,
    contractor_good: balances.good_contractor,
    contractor_quarantine: balances.quarantine_contractor,
    contractor_balance: roundTo(contractorBalance, QTY_SCALE),
    quarantine_balance: roundTo(quarantineBalance, QTY_SCALE),
    site_issued: roundTo(siteIssued, QTY_SCALE),
    smr_returned: roundTo(smrReturned, QTY_SCALE),
    net_consumed: roundTo(netConsumed, QTY_SCALE),
  };
}
