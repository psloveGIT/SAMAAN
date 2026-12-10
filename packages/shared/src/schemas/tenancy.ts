import { z } from 'zod';
import { UuidSchema } from '../ids.js';
import { MapnaStorageClassSchema, TugaStorageLevelSchema } from '../storageClass.js';

export const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
export const IsoDateTimeSchema = z.string().datetime({ offset: true });

export const BaseAuditFieldsSchema = z.object({
  id: UuidSchema,
  created_at: IsoDateTimeSchema,
  created_by: UuidSchema.nullable().optional(),
  updated_at: IsoDateTimeSchema,
  updated_by: UuidSchema.nullable().optional(),
  version: z.number().int().min(1).default(1),
  deleted_at: IsoDateTimeSchema.nullable().optional(),
  change_seq: z.number().int().nonnegative().default(0),
});

export const ProjectScopedFieldsSchema = BaseAuditFieldsSchema.extend({
  project_id: UuidSchema,
});

export const PartyRoleSchema = z.enum([
  'client',
  'consultant',
  'supplier',
  'manufacturer',
  'erection_contractor',
  'transporter',
  'operator',
  'other',
]);
export type PartyRole = z.infer<typeof PartyRoleSchema>;

export const ProjectStatusSchema = z.enum(['active', 'archived_readonly']);
export type ProjectStatus = z.infer<typeof ProjectStatusSchema>;

export const RegistrationModeSchema = z.enum(['open_with_approval', 'invite_only', 'closed']);
export type RegistrationMode = z.infer<typeof RegistrationModeSchema>;

export const OrganizationSchema = BaseAuditFieldsSchema.extend({
  code: z.string().min(1).max(32),
  name_fa: z.string().min(1).max(200),
  name_en: z.string().min(1).max(200),
  logo_file_id: UuidSchema.nullable().optional(),
});
export type Organization = z.infer<typeof OrganizationSchema>;

export const ProjectSchema = BaseAuditFieldsSchema.extend({
  organization_id: UuidSchema,
  code: z.string().min(1).max(32),
  code_norm: z.string().min(1).max(32),
  name_fa: z.string().min(1).max(200),
  name_en: z.string().min(1).max(200),
  status: ProjectStatusSchema.default('active'),
  registration_mode: RegistrationModeSchema.default('open_with_approval'),
  settings: z.record(z.string(), z.unknown()).default({}),
  feature_flags: z.record(z.string(), z.boolean()).default({}),
  procurement_limits: z.record(z.string(), z.unknown()).default({}),
  geo_lat: z.number().min(-90).max(90).nullable().optional(),
  geo_lon: z.number().min(-180).max(180).nullable().optional(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const UnitSchema = ProjectScopedFieldsSchema.extend({
  code: z.string().min(1).max(32),
  code_norm: z.string().min(1).max(32),
  name_fa: z.string().min(1).max(150),
  name_en: z.string().min(1).max(150),
  sort_order: z.number().int().default(0),
});
export type Unit = z.infer<typeof UnitSchema>;

export const PartySchema = ProjectScopedFieldsSchema.extend({
  name_fa: z.string().min(1).max(200),
  name_en: z.string().min(1).max(200),
  short_code: z.string().min(1).max(32),
  short_code_norm: z.string().min(1).max(32),
  roles: z.array(PartyRoleSchema).min(1),
});
export type Party = z.infer<typeof PartySchema>;

export const WarehouseTypeSchema = z.enum([
  'open_yard',
  'covered_shed',
  'closed_store',
  'climate_room',
  'paint_chemical_room',
  'container',
]);
export type WarehouseType = z.infer<typeof WarehouseTypeSchema>;

export const WarehouseSchema = ProjectScopedFieldsSchema.extend({
  code: z.string().min(1).max(32),
  code_norm: z.string().min(1).max(32),
  name_fa: z.string().min(1).max(150),
  name_en: z.string().min(1).max(150),
  type: WarehouseTypeSchema,
});
export type Warehouse = z.infer<typeof WarehouseSchema>;

export const LocationSchema = ProjectScopedFieldsSchema.extend({
  warehouse_id: UuidSchema,
  parent_id: UuidSchema.nullable().optional(),
  code: z.string().min(1).max(64),
  code_norm: z.string().min(1).max(64),
  level_label: z.string().max(64).nullable().optional(),
  storage_class_mapna: MapnaStorageClassSchema,
  storage_class_tuga: TugaStorageLevelSchema,
  capacity_notes: z.string().max(500).nullable().optional(),
  active: z.boolean().default(true),
});
export type Location = z.infer<typeof LocationSchema>;
