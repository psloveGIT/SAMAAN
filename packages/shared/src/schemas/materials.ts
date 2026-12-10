import { z } from 'zod';
import { DecimalStringSchema, DIM_MM_SCALE, QTY_SCALE, WEIGHT_SCALE } from '../decimal.js';
import { UuidSchema } from '../ids.js';
import { MapnaStorageClassSchema } from '../storageClass.js';
import { IsoDateSchema, ProjectScopedFieldsSchema } from './tenancy.js';

/**
 * Item Master (`materials`).
 * Lot/Batch/Expiry/Drum/Cable-length fields MUST live on `stock_lots`, never here.
 */
export const MaterialSchema = ProjectScopedFieldsSchema.extend({
  description_en: z.string().min(1).max(500),
  description_fa: z.string().max(500).nullable().optional(),
  technical_info_size: z.string().max(300).nullable().optional(),
  uom_id: UuidSchema,
  tag_no: z.string().max(120).nullable().optional(),
  tag_no_norm: z.string().max(120).nullable().optional(),
  code_no: z.string().max(120).nullable().optional(),
  code_no_norm: z.string().max(120).nullable().optional(),
  kks: z.string().max(120).nullable().optional(),
  kks_norm: z.string().max(120).nullable().optional(),
  drawing_no: z.string().max(120).nullable().optional(),
  type_no: z.string().max(120).nullable().optional(),
  position_no: z.string().max(120).nullable().optional(),
  material_grade: z.string().max(120).nullable().optional(),
  system_id: UuidSchema.nullable().optional(),
  subsystem_id: UuidSchema.nullable().optional(),
  unit_id: UuidSchema.nullable().optional(),
  island_id: UuidSchema.nullable().optional(),
  contract_id: UuidSchema.nullable().optional(),
  package_item_no: z.string().max(64).nullable().optional(),
  required_storage_class_mapna: MapnaStorageClassSchema.nullable().optional(),
  is_cable: z.boolean().default(false),
  is_bare_copper_earthing: z.boolean().default(false),
  is_5yr_spare: z.boolean().default(false),
  is_first_filling: z.boolean().default(false),
  hazardous: z.boolean().default(false),
  flammable: z.boolean().default(false),
  perishable: z.boolean().default(false),
  preservation_required: z.boolean().default(false),
  msds_file_id: UuidSchema.nullable().optional(),
});
export type Material = z.infer<typeof MaterialSchema>;

export const LotQcStatusSchema = z.enum(['ok', 'quarantine', 'recalled']);
export type LotQcStatus = z.infer<typeof LotQcStatusSchema>;

export const StockLotSchema = ProjectScopedFieldsSchema.extend({
  material_id: UuidSchema,
  batch_no: z.string().max(100).nullable().optional(),
  batch_no_norm: z.string().max(100).nullable().optional(),
  heat_no: z.string().max(100).nullable().optional(),
  heat_no_norm: z.string().max(100).nullable().optional(),
  manufacture_date: IsoDateSchema.nullable().optional(),
  expiry_date: IsoDateSchema.nullable().optional(),
  drum_no: z.string().max(80).nullable().optional(),
  drum_no_norm: z.string().max(80).nullable().optional(),
  cable_start_m: DecimalStringSchema(QTY_SCALE).nullable().optional(),
  cable_end_m: DecimalStringSchema(QTY_SCALE).nullable().optional(),
  bare_copper_weight_kg: DecimalStringSchema(WEIGHT_SCALE).nullable().optional(),
  msds_file_id: UuidSchema.nullable().optional(),
  qc_status: LotQcStatusSchema.default('ok'),
});
export type StockLot = z.infer<typeof StockLotSchema>;

export const PackageStatusSchema = z.enum(['unopened', 'opi_scheduled', 'opened', 'closed']);
export type PackageStatus = z.infer<typeof PackageStatusSchema>;

export const PackageSchema = ProjectScopedFieldsSchema.extend({
  arrival_id: UuidSchema,
  packing_list_no: z.string().max(100).nullable().optional(),
  package_no: z.string().min(1).max(100),
  package_no_norm: z.string().min(1).max(100),
  packaging_type: z.string().max(100).nullable().optional(),
  length_mm: DecimalStringSchema(DIM_MM_SCALE).nullable().optional(),
  width_mm: DecimalStringSchema(DIM_MM_SCALE).nullable().optional(),
  height_mm: DecimalStringSchema(DIM_MM_SCALE).nullable().optional(),
  net_kg: DecimalStringSchema(WEIGHT_SCALE).nullable().optional(),
  gross_kg: DecimalStringSchema(WEIGHT_SCALE).nullable().optional(),
  package_count: z.number().int().min(1).default(1),
  location_id: UuidSchema.nullable().optional(),
  status: PackageStatusSchema.default('unopened'),
});
export type PackageRecord = z.infer<typeof PackageSchema>;

export const PackageLineSchema = ProjectScopedFieldsSchema.extend({
  package_id: UuidSchema,
  material_id: UuidSchema,
  item_no: z.string().max(64).nullable().optional(),
  qty_on_packing_list: DecimalStringSchema(QTY_SCALE),
  lot_id: UuidSchema.nullable().optional(),
});
export type PackageLine = z.infer<typeof PackageLineSchema>;
