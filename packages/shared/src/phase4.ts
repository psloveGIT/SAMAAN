import { z } from 'zod';
import {
  add,
  compareDec,
  dec,
  IRR_SCALE,
  irrToToman,
  parseDecimalInput,
  QTY_SCALE,
  roundTo,
  sub,
} from './decimal.js';
import { UuidSchema } from './ids.js';
import {
  NonNegativeQtySchema,
  OPS_DOC_DEFAULT_PREFIXES,
  type OpsDocType,
  PositiveQtySchema,
} from './operations.js';
import { IsoDateSchema } from './schemas/tenancy.js';
import { MapnaStorageClassSchema } from './storageClass.js';

// ============================================================================
// Document Types & Auto-Numbering Prefixes (Phase 4 Control & Governance)
// ============================================================================

export const CONTROL_DOC_TYPES = [
  'mer',
  'daor',
  'mnf',
  'unidentified',
  'rep',
  'location_move',
  'stock_count',
  'purchase_request',
  'mr',
] as const;

export const ControlDocTypeSchema = z.enum(CONTROL_DOC_TYPES);
export type ControlDocType = z.infer<typeof ControlDocTypeSchema>;

export type AllDocType = OpsDocType | ControlDocType;

export const CONTROL_DOC_DEFAULT_PREFIXES: Readonly<Record<ControlDocType, string>> = {
  mer: 'MER',
  daor: 'DAOR',
  mnf: 'MNF',
  unidentified: 'UNID',
  rep: 'REP',
  location_move: 'LMV',
  stock_count: 'SC',
  purchase_request: 'PR',
  mr: 'MR',
};

export const ALL_DOC_DEFAULT_PREFIXES: Readonly<Record<AllDocType, string>> = {
  ...OPS_DOC_DEFAULT_PREFIXES,
  ...CONTROL_DOC_DEFAULT_PREFIXES,
};

export const DEFAULT_PM_CEILING_IRR = '500000000';

// ============================================================================
// Shared Decimal & Optional Text Helpers
// ============================================================================

function OptionalTextSchema(max = 500) {
  return z.string().trim().max(max).nullable().optional();
}

const OptionalCodeSchema = z.string().trim().min(1).max(80).optional();

function normalizeIrrString(val: string | number, allowZero = true): string | null {
  const raw = typeof val === 'number' ? String(val) : val;
  const parsed = parseDecimalInput(raw);
  if (parsed === null) return null;
  const d = dec(parsed);
  if (allowZero ? d.isNegative() : d.lte(0)) return null;
  return roundTo(d, IRR_SCALE);
}

export const NonNegativeIrrSchema = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const normalized = normalizeIrrString(v, true);
  if (normalized === null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'IRR amount must be a non-negative integer',
    });
    return z.NEVER;
  }
  return normalized;
});

export const OptionalNonNegativeIrrSchema = z
  .union([z.string(), z.number(), z.null(), z.undefined()])
  .transform((v, ctx) => {
    if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) {
      return null;
    }
    const normalized = normalizeIrrString(v, true);
    if (normalized === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'IRR amount must be a non-negative integer',
      });
      return z.NEVER;
    }
    return normalized;
  });

export const CostBearerSchema = z.enum(['md1', 'contractor', 'supplier', 'client']);
export type CostBearer = z.infer<typeof CostBearerSchema>;

export const ControlReverseInputSchema = z.object({
  reason: z.string().trim().min(2).max(500).optional(),
});
export type ControlReverseInput = z.infer<typeof ControlReverseInputSchema>;

// ============================================================================
// 1. MER — Material Exception Report (Discrepancy during OPI)
// ============================================================================

export const MerStatusSchema = z.enum(['draft', 'open', 'in_progress', 'closed', 'cancelled']);
export type MerStatus = z.infer<typeof MerStatusSchema>;

export const MerDiscrepancyTypeSchema = z.enum([
  'shortage',
  'damage',
  'wrong_item',
  'excess',
  'missing_docs',
]);
export type MerDiscrepancyType = z.infer<typeof MerDiscrepancyTypeSchema>;

export const MerDispositionSchema = z.enum([
  'pending',
  'release_to_good',
  'scrap',
  'return_to_supplier',
  'repaired',
]);
export type MerDisposition = z.infer<typeof MerDispositionSchema>;

export const MerLineInputSchema = z.object({
  lot_id: UuidSchema,
  opi_line_id: UuidSchema.nullable().optional(),
  owner_bucket: z.enum(['org', 'contractor']).default('org'),
  discrepancy_type: MerDiscrepancyTypeSchema.default('damage'),
  packing_list_qty: NonNegativeQtySchema(QTY_SCALE).default('0.000'),
  received_qty: NonNegativeQtySchema(QTY_SCALE).default('0.000'),
  discrepant_qty: PositiveQtySchema(QTY_SCALE),
  notes: OptionalTextSchema(500),
});
export type MerLineInput = z.infer<typeof MerLineInputSchema>;

export const CreateMerInputSchema = z.object({
  mer_no: OptionalCodeSchema,
  mer_date: IsoDateSchema,
  opi_record_id: UuidSchema.nullable().optional(),
  supplier_name: OptionalTextSchema(200),
  contractor_name: OptionalTextSchema(200),
  remarks: OptionalTextSchema(1000),
  status: z.enum(['draft', 'open']).default('open'),
  lines: z.array(MerLineInputSchema).min(1),
});
export type CreateMerInput = z.infer<typeof CreateMerInputSchema>;

export const ResolveMerLineInputSchema = z.object({
  line_id: UuidSchema,
  disposition: z.enum(['release_to_good', 'scrap', 'return_to_supplier', 'repaired']),
  resolved_qty: PositiveQtySchema(QTY_SCALE).optional(),
  create_resupply_obligation: z.boolean().default(false),
  obligated_party_name: OptionalTextSchema(200),
  resupply_due_date: IsoDateSchema.nullable().optional(),
  notes: OptionalTextSchema(500),
});
export type ResolveMerLineInput = z.infer<typeof ResolveMerLineInputSchema>;

export const ResolveMerInputSchema = z.object({
  resolution_notes: OptionalTextSchema(1000),
  lines: z.array(ResolveMerLineInputSchema).min(1),
});
export type ResolveMerInput = z.infer<typeof ResolveMerInputSchema>;

// ============================================================================
// 2. DAOR — Damage / Discrepancy After OPI (15-day Insurance Notification Window)
// ============================================================================

export const DaorKindSchema = z.enum(['damage_after_opi', 'discrepancy_after_opi']);
export type DaorKind = z.infer<typeof DaorKindSchema>;

export const DaorStatusSchema = z.enum(['draft', 'open', 'in_progress', 'closed', 'cancelled']);
export type DaorStatus = z.infer<typeof DaorStatusSchema>;

export const DaorLineInputSchema = z.object({
  lot_id: UuidSchema,
  owner_bucket: z.enum(['org', 'contractor']).default('org'),
  affected_qty: PositiveQtySchema(QTY_SCALE),
  quarantine_immediately: z.boolean().default(false),
  damage_category: OptionalTextSchema(120),
  notes: OptionalTextSchema(500),
});
export type DaorLineInput = z.infer<typeof DaorLineInputSchema>;

export const CreateDaorInputSchema = z.object({
  daor_no: OptionalCodeSchema,
  kind: DaorKindSchema.default('damage_after_opi'),
  discovered_on: IsoDateSchema,
  unit_code: OptionalTextSchema(32),
  party_name: OptionalTextSchema(200),
  damage_category: OptionalTextSchema(120),
  remedial_action: OptionalTextSchema(500),
  action_by: OptionalTextSchema(200),
  insurance_claimed: z.boolean().default(false),
  insurance_notified_at: IsoDateSchema.nullable().optional(),
  insurance_ref_no: OptionalTextSchema(120),
  remarks: OptionalTextSchema(1000),
  lines: z.array(DaorLineInputSchema).min(1),
});
export type CreateDaorInput = z.infer<typeof CreateDaorInputSchema>;

export const UpdateDaorInsuranceInputSchema = z.object({
  insurance_claimed: z.boolean(),
  insurance_notified_at: IsoDateSchema.nullable().optional(),
  insurance_ref_no: OptionalTextSchema(120),
  notes: OptionalTextSchema(500),
});
export type UpdateDaorInsuranceInput = z.infer<typeof UpdateDaorInsuranceInputSchema>;

export const ResolveDaorLineInputSchema = z.object({
  line_id: UuidSchema,
  disposition: z.enum(['release_to_good', 'scrap', 'return_to_supplier', 'repaired']),
  resolved_qty: PositiveQtySchema(QTY_SCALE).optional(),
  create_resupply_obligation: z.boolean().default(false),
  obligated_party_name: OptionalTextSchema(200),
  resupply_due_date: IsoDateSchema.nullable().optional(),
  notes: OptionalTextSchema(500),
});
export type ResolveDaorLineInput = z.infer<typeof ResolveDaorLineInputSchema>;

export const ResolveDaorInputSchema = z.object({
  resolution_notes: OptionalTextSchema(1000),
  lines: z.array(ResolveDaorLineInputSchema).min(1),
});
export type ResolveDaorInput = z.infer<typeof ResolveDaorInputSchema>;

export interface DaorInsuranceAlert {
  deadline_date: string;
  days_elapsed: number;
  days_remaining: number;
  severity: 'none' | 'warning' | 'overdue';
}

export function computeInsuranceDeadlineIso(discoveredOnIso: string, windowDays = 15): string {
  const baseMs = Date.parse(`${discoveredOnIso}T00:00:00Z`);
  if (!Number.isFinite(baseMs)) return discoveredOnIso;
  const deadline = new Date(baseMs + windowDays * 86_400_000);
  return deadline.toISOString().slice(0, 10);
}

export function evaluateDaorInsuranceAlert(
  discoveredOnIso: string,
  todayIso: string,
  insuranceClaimed: boolean,
  status: string,
  windowDays = 15,
): DaorInsuranceAlert {
  const deadlineDate = computeInsuranceDeadlineIso(discoveredOnIso, windowDays);
  const startMs = Date.parse(`${discoveredOnIso}T00:00:00Z`);
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  const elapsed =
    Number.isFinite(startMs) && Number.isFinite(todayMs)
      ? Math.max(0, Math.floor((todayMs - startMs) / 86_400_000))
      : 0;
  const remaining = windowDays - elapsed;

  if (insuranceClaimed || status === 'closed' || status === 'cancelled') {
    return {
      deadline_date: deadlineDate,
      days_elapsed: elapsed,
      days_remaining: Math.max(0, remaining),
      severity: 'none',
    };
  }

  const severity: DaorInsuranceAlert['severity'] =
    remaining < 0 ? 'overdue' : remaining <= 5 ? 'warning' : 'none';

  return {
    deadline_date: deadlineDate,
    days_elapsed: elapsed,
    days_remaining: remaining,
    severity,
  };
}

// ============================================================================
// 3. MNF — Material Not Found (FQP02/04-03)
// ============================================================================

export const MnfStatusSchema = z.enum(['draft', 'open', 'closed', 'cancelled']);
export type MnfStatus = z.infer<typeof MnfStatusSchema>;

export const MnfLineInputSchema = z.object({
  lot_id: UuidSchema.nullable().optional(),
  drawing_no: OptionalTextSchema(120),
  tag_kks: OptionalTextSchema(120),
  description: z.string().trim().min(1).max(500),
  uom: z.string().trim().min(1).max(32).default('PCS'),
  drawing_qty: NonNegativeQtySchema(QTY_SCALE),
  ras_qty: NonNegativeQtySchema(QTY_SCALE),
  notes: OptionalTextSchema(500),
});
export type MnfLineInput = z.infer<typeof MnfLineInputSchema>;

export const CreateMnfInputSchema = z.object({
  mnf_no: OptionalCodeSchema,
  report_date: IsoDateSchema,
  ncr_no: OptionalTextSchema(120),
  unit_code: OptionalTextSchema(32),
  reason: OptionalTextSchema(500),
  cost_bearer: CostBearerSchema.default('supplier'),
  status: z.enum(['draft', 'open']).default('open'),
  remarks: OptionalTextSchema(1000),
  lines: z.array(MnfLineInputSchema).min(1),
});
export type CreateMnfInput = z.infer<typeof CreateMnfInputSchema>;

export const UpdateMnfStatusInputSchema = z.object({
  status: MnfStatusSchema,
  remarks: OptionalTextSchema(1000),
});
export type UpdateMnfStatusInput = z.infer<typeof UpdateMnfStatusInputSchema>;

export function computeMnfDifference(drawingQty: string | number, rasQty: string | number): string {
  return roundTo(sub(drawingQty, rasQty), QTY_SCALE);
}

// ============================================================================
// 4. Unidentified Materials (FQP02/03-03 — مواد و تجهیزات ناشناخته)
// ============================================================================

export const UnidentifiedStatusSchema = z.enum(['open', 'identified', 'disposed', 'closed']);
export type UnidentifiedStatus = z.infer<typeof UnidentifiedStatusSchema>;

export const CreateUnidentifiedInputSchema = z.object({
  record_no: OptionalCodeSchema,
  found_date: IsoDateSchema,
  location_code: OptionalTextSchema(64),
  description: z.string().trim().min(1).max(500),
  suspected_party: OptionalTextSchema(200),
  qty_text: OptionalTextSchema(100),
  disposition_notes: OptionalTextSchema(1000),
  remarks: OptionalTextSchema(1000),
});
export type CreateUnidentifiedInput = z.infer<typeof CreateUnidentifiedInputSchema>;

export const UpdateUnidentifiedInputSchema = z.object({
  status: UnidentifiedStatusSchema.optional(),
  suspected_party: OptionalTextSchema(200),
  identified_lot_id: UuidSchema.nullable().optional(),
  disposition_notes: OptionalTextSchema(1000),
  remarks: OptionalTextSchema(1000),
});
export type UpdateUnidentifiedInput = z.infer<typeof UpdateUnidentifiedInputSchema>;

// ============================================================================
// 5. REP — Replacement Voucher (FQP02/10-03 / Attach-18 20-17-F)
// ============================================================================

export const RepUrgencySchema = z.enum(['normal', 'urgent']);
export type RepUrgency = z.infer<typeof RepUrgencySchema>;

export const RepLineDirectionSchema = z.enum(['out', 'in']);
export type RepLineDirection = z.infer<typeof RepLineDirectionSchema>;

export const RepLineInputSchema = z.object({
  direction: RepLineDirectionSchema,
  lot_id: UuidSchema,
  qty: PositiveQtySchema(QTY_SCALE),
  owner_bucket: z.enum(['org', 'contractor']).default('org'),
  quality_bucket: z.enum(['good', 'quarantine']).default('good'),
  notes: OptionalTextSchema(500),
});
export type RepLineInput = z.infer<typeof RepLineInputSchema>;

export const CreateRepInputSchema = z.object({
  rep_no: OptionalCodeSchema,
  rep_date: IsoDateSchema,
  urgency: RepUrgencySchema.default('normal'),
  reason: OptionalTextSchema(500),
  resupply_by_party: OptionalTextSchema(200),
  resupply_due_date: IsoDateSchema.nullable().optional(),
  cost_bearer: CostBearerSchema.default('supplier'),
  remarks: OptionalTextSchema(1000),
  lines: z.array(RepLineInputSchema).min(1),
});
export type CreateRepInput = z.infer<typeof CreateRepInputSchema>;

// ============================================================================
// 6. Re-Supply Obligations (دفتر پیگیری بدهی تأمین مجدد)
// ============================================================================

export const ResupplySourceTypeSchema = z.enum(['mer', 'daor', 'rep', 'mnf', 'manual']);
export type ResupplySourceType = z.infer<typeof ResupplySourceTypeSchema>;

export const ResupplyStatusSchema = z.enum(['open', 'partial', 'settled', 'waived']);
export type ResupplyStatus = z.infer<typeof ResupplyStatusSchema>;

export const CreateResupplyObligationInputSchema = z.object({
  source_type: ResupplySourceTypeSchema.default('manual'),
  source_doc_id: UuidSchema.nullable().optional(),
  source_doc_no: OptionalTextSchema(80),
  lot_id: UuidSchema.nullable().optional(),
  description: z.string().trim().min(1).max(500),
  obligated_party_name: z.string().trim().min(1).max(200),
  qty_owed: PositiveQtySchema(QTY_SCALE),
  uom: z.string().trim().min(1).max(32).default('PCS'),
  due_date: IsoDateSchema.nullable().optional(),
  remarks: OptionalTextSchema(1000),
});
export type CreateResupplyObligationInput = z.infer<typeof CreateResupplyObligationInputSchema>;

export const RecordResupplyReceiptInputSchema = z.object({
  receipt_date: IsoDateSchema,
  qty_received: PositiveQtySchema(QTY_SCALE),
  ref_doc_no: OptionalTextSchema(80),
  post_to_lot: z.boolean().default(false),
  lot_id: UuidSchema.nullable().optional(),
  owner_bucket: z.enum(['org', 'contractor']).default('org'),
  notes: OptionalTextSchema(500),
});
export type RecordResupplyReceiptInput = z.infer<typeof RecordResupplyReceiptInputSchema>;

export function computeResupplyStatus(
  qtyOwed: string | number,
  qtyReceivedBack: string | number,
  waived = false,
): ResupplyStatus {
  if (waived) return 'waived';
  if (compareDec(qtyReceivedBack, qtyOwed) >= 0 && compareDec(qtyOwed, 0) > 0) {
    return 'settled';
  }
  if (compareDec(qtyReceivedBack, 0) > 0) {
    return 'partial';
  }
  return 'open';
}

// ============================================================================
// 7. Location Move (with MD1 A–D Storage Class Mismatch Guard)
// ============================================================================

export const LocationMoveLineInputSchema = z.object({
  lot_id: UuidSchema,
  qty: PositiveQtySchema(QTY_SCALE),
  owner_bucket: z.enum(['org', 'contractor']).default('org'),
  quality_bucket: z.enum(['unopened', 'good', 'quarantine']).default('good'),
  from_location_code: OptionalTextSchema(64),
  to_location_code: z.string().trim().min(1).max(64),
  to_storage_class: MapnaStorageClassSchema.nullable().optional(),
  notes: OptionalTextSchema(500),
});
export type LocationMoveLineInput = z.infer<typeof LocationMoveLineInputSchema>;

export const CreateLocationMoveInputSchema = z.object({
  move_no: OptionalCodeSchema,
  move_date: IsoDateSchema,
  reason: OptionalTextSchema(500),
  class_mismatch_override_reason: OptionalTextSchema(500),
  remarks: OptionalTextSchema(1000),
  lines: z.array(LocationMoveLineInputSchema).min(1),
});
export type CreateLocationMoveInput = z.infer<typeof CreateLocationMoveInputSchema>;

// ============================================================================
// 8. Stock Count (انبارگردانی — Supervisor+ Approval Required to Post)
// ============================================================================

export const StockCountStatusSchema = z.enum([
  'draft',
  'submitted',
  'approved',
  'rejected',
  'cancelled',
]);
export type StockCountStatus = z.infer<typeof StockCountStatusSchema>;

export const StockCountLineInputSchema = z.object({
  lot_id: UuidSchema,
  owner_bucket: z.enum(['org', 'contractor']).default('org'),
  quality_bucket: z.enum(['unopened', 'good', 'quarantine']).default('good'),
  counted_qty: NonNegativeQtySchema(QTY_SCALE),
  notes: OptionalTextSchema(500),
});
export type StockCountLineInput = z.infer<typeof StockCountLineInputSchema>;

export const CreateStockCountInputSchema = z.object({
  count_no: OptionalCodeSchema,
  count_date: IsoDateSchema,
  warehouse_code: OptionalTextSchema(64),
  title: OptionalTextSchema(200),
  status: z.enum(['draft', 'submitted']).default('submitted'),
  remarks: OptionalTextSchema(1000),
  lines: z.array(StockCountLineInputSchema).min(1),
});
export type CreateStockCountInput = z.infer<typeof CreateStockCountInputSchema>;

export const ApproveStockCountInputSchema = z.object({
  approval_notes: OptionalTextSchema(500),
});
export type ApproveStockCountInput = z.infer<typeof ApproveStockCountInputSchema>;

export const RejectStockCountInputSchema = z.object({
  reason: z.string().trim().min(2).max(500),
});
export type RejectStockCountInput = z.infer<typeof RejectStockCountInputSchema>;

export function computeStockCountDiff(
  bookQty: string | number,
  countedQty: string | number,
): string {
  return roundTo(sub(countedQty, bookQty), QTY_SCALE);
}

// ============================================================================
// 9. Purchase Request (MD1EX-FQW15/01-05 — docs/11-form-purchase-request.md)
// ============================================================================

export const PrBasisOfSupplySchema = z.enum(['a', 'b', 'c']);
export type PrBasisOfSupply = z.infer<typeof PrBasisOfSupplySchema>;

export const PrContractSectionSchema = z.enum([
  'agreement',
  'special_conditions',
  'general_conditions',
]);
export type PrContractSection = z.infer<typeof PrContractSectionSchema>;

export const PrUrgencySchema = z.enum(['normal', 'urgent']);
export type PrUrgency = z.infer<typeof PrUrgencySchema>;

export const PrStatusSchema = z.enum([
  'draft',
  'submitted',
  'approved',
  'not_approved',
  'purchased',
  'received',
  'cancelled',
]);
export type PrStatus = z.infer<typeof PrStatusSchema>;

export const PurchaseRequestLineInputSchema = z.object({
  material_code: OptionalTextSchema(120),
  description: z.string().trim().min(1).max(500),
  technical_specs: OptionalTextSchema(500),
  qty: PositiveQtySchema(QTY_SCALE),
  uom: z.string().trim().min(1).max(32).default('PCS'),
  estimated_budget_irr: NonNegativeIrrSchema.default('0'),
  usage: OptionalTextSchema(300),
  delivered_qty: NonNegativeQtySchema(QTY_SCALE).default('0.000'),
  qc_hse_confirmed: z.boolean().default(false),
});
export type PurchaseRequestLineInput = z.infer<typeof PurchaseRequestLineInputSchema>;

export const CreatePurchaseRequestInputSchema = z.object({
  request_no: OptionalCodeSchema,
  request_date: IsoDateSchema,
  strategy_code: OptionalTextSchema(120),
  has_attachment: z.boolean().default(false),
  urgency: PrUrgencySchema.default('normal'),
  unit_code: OptionalTextSchema(32),
  island: OptionalTextSchema(64),
  system_name: OptionalTextSchema(120),
  basis_of_supply: PrBasisOfSupplySchema.default('a'),
  basis_party_name: OptionalTextSchema(200),
  basis_article_no: OptionalTextSchema(64),
  basis_contract_section: PrContractSectionSchema.nullable().optional(),
  basis_contract_no: OptionalTextSchema(120),
  basis_responsibility: z.enum(['md1', 'contractor']).nullable().optional(),
  basis_other_text: OptionalTextSchema(500),
  cost_center: OptionalTextSchema(120),
  status: z.enum(['draft', 'submitted']).default('submitted'),
  remarks: OptionalTextSchema(1000),
  lines: z.array(PurchaseRequestLineInputSchema).min(1),
});
export type CreatePurchaseRequestInput = z.infer<typeof CreatePurchaseRequestInputSchema>;

export const UpdatePurchaseRequestStatusInputSchema = z.object({
  status: PrStatusSchema,
  cost_center: OptionalTextSchema(120),
  remarks: OptionalTextSchema(1000),
});
export type UpdatePurchaseRequestStatusInput = z.infer<
  typeof UpdatePurchaseRequestStatusInputSchema
>;

export interface ProcurementCeilingEvaluation {
  total_estimated_irr: string;
  total_estimated_toman: string;
  pm_ceiling_irr: string;
  requires_deputy_pm_approval: boolean;
}

export function evaluateProcurementCeiling(
  lines: ReadonlyArray<{ estimated_budget_irr: string | number }>,
  pmCeilingIrr: string | number = DEFAULT_PM_CEILING_IRR,
): ProcurementCeilingEvaluation {
  let total = dec(0);
  for (const line of lines) {
    total = total.plus(dec(line.estimated_budget_irr || 0));
  }
  const totalIrr = roundTo(total, IRR_SCALE);
  const ceilingIrr = roundTo(dec(pmCeilingIrr || DEFAULT_PM_CEILING_IRR), IRR_SCALE);
  return {
    total_estimated_irr: totalIrr,
    total_estimated_toman: roundTo(irrToToman(totalIrr), 0),
    pm_ceiling_irr: ceilingIrr,
    requires_deputy_pm_approval: compareDec(totalIrr, ceilingIrr) > 0,
  };
}

// ============================================================================
// 10. MR — Local Site Material Requisition
// ============================================================================

export const MrStatusSchema = z.enum(['draft', 'submitted', 'approved', 'fulfilled', 'cancelled']);
export type MrStatus = z.infer<typeof MrStatusSchema>;

export const CreateMrInputSchema = z.object({
  mr_no: OptionalCodeSchema,
  request_date: IsoDateSchema,
  requester_name: z.string().trim().min(1).max(200),
  unit_code: OptionalTextSchema(32),
  source_warehouse_note: OptionalTextSchema(200),
  description: z.string().trim().min(1).max(1000),
  qty: PositiveQtySchema(QTY_SCALE),
  uom: z.string().trim().min(1).max(32).default('PCS'),
  status: z.enum(['draft', 'submitted']).default('submitted'),
  remarks: OptionalTextSchema(1000),
});
export type CreateMrInput = z.infer<typeof CreateMrInputSchema>;

export const UpdateMrStatusInputSchema = z.object({
  status: MrStatusSchema,
  linked_arrival_id: UuidSchema.nullable().optional(),
  remarks: OptionalTextSchema(1000),
});
export type UpdateMrStatusInput = z.infer<typeof UpdateMrStatusInputSchema>;

// ============================================================================
// 11. Freight & Unloading Liquidity CRUD (Option 2 RBAC: liquidity.view/edit)
// ============================================================================

export const LiquidityStatusSchema = z.enum(['draft', 'approved', 'settled', 'cancelled']);
export type LiquidityStatus = z.infer<typeof LiquidityStatusSchema>;

export const LiquidityCostTypeSchema = z.enum([
  'freight',
  'unloading',
  'crane',
  'escort',
  'storage',
  'other',
]);
export type LiquidityCostType = z.infer<typeof LiquidityCostTypeSchema>;

export const CreateLiquidityInputSchema = z.object({
  request_no: OptionalCodeSchema,
  request_date: IsoDateSchema,
  shipment_no: OptionalTextSchema(120),
  payee_name: z.string().trim().min(1).max(200),
  cost_type: LiquidityCostTypeSchema.default('freight'),
  freight_amount_irr: NonNegativeIrrSchema.default('0'),
  unloading_amount_irr: NonNegativeIrrSchema.default('0'),
  settlement_date: IsoDateSchema.nullable().optional(),
  status: LiquidityStatusSchema.default('draft'),
  arrival_notice_id: UuidSchema.nullable().optional(),
  in_transit_record_id: UuidSchema.nullable().optional(),
  remarks: OptionalTextSchema(1000),
});
export type CreateLiquidityInput = z.infer<typeof CreateLiquidityInputSchema>;

export const UpdateLiquidityInputSchema = z.object({
  payee_name: z.string().trim().min(1).max(200).optional(),
  cost_type: LiquidityCostTypeSchema.optional(),
  freight_amount_irr: NonNegativeIrrSchema.optional(),
  unloading_amount_irr: NonNegativeIrrSchema.optional(),
  settlement_date: IsoDateSchema.nullable().optional(),
  status: LiquidityStatusSchema.optional(),
  remarks: OptionalTextSchema(1000),
});
export type UpdateLiquidityInput = z.infer<typeof UpdateLiquidityInputSchema>;

export function computeLiquidityTotalIrr(
  freightIrr: string | number,
  unloadingIrr: string | number,
): string {
  return roundTo(add(freightIrr || 0, unloadingIrr || 0), IRR_SCALE);
}

// ============================================================================
// 12. Offline Sync Command Types (POST /api/v1/commands)
// ============================================================================

export const OFFLINE_COMMAND_TYPES = [
  'guard_pre_entry.create',
  'temporary_entry.create',
  'temporary_entry.exit',
  'arrival.create',
  'mer.create',
  'daor.create',
  'unidentified.create',
  'location_move.create',
  'stock_count.create',
  'purchase_request.create',
  'mr.create',
] as const;

export const OfflineCommandTypeSchema = z.enum(OFFLINE_COMMAND_TYPES);
export type OfflineCommandType = z.infer<typeof OfflineCommandTypeSchema>;
