import { z } from 'zod';
import { UuidSchema } from '../ids.js';
import { MapnaStorageClassSchema, mapnaToTuga, TugaStorageLevelSchema } from '../storageClass.js';
import { DEFAULT_TRUSTED_EMAIL_DOMAINS } from '../validators.js';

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
  trusted_email_domains: z
    .array(z.string().trim().toLowerCase().min(3))
    .default([...DEFAULT_TRUSTED_EMAIL_DOMAINS]),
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

/**
 * Optional power-plant unit preset templates (strictly data presets — any custom unit code is valid).
 */
export const STANDARD_PLANT_UNITS = [
  { code: 'GAS1', name_fa: 'واحد گاز ۱', name_en: 'Gas Unit 1', sort_order: 10 },
  { code: 'GAS2', name_fa: 'واحد گاز ۲', name_en: 'Gas Unit 2', sort_order: 20 },
  { code: 'STEAM1', name_fa: 'واحد بخار ۱', name_en: 'Steam Unit 1', sort_order: 30 },
  { code: 'STEAM2', name_fa: 'واحد بخار ۲', name_en: 'Steam Unit 2', sort_order: 40 },
  {
    code: 'STG',
    name_fa: 'توربین و ژنراتور بخار (STG)',
    name_en: 'Steam Turbine Generator',
    sort_order: 50,
  },
  {
    code: 'HRSG',
    name_fa: 'بویلر بازیاب (HRSG)',
    name_en: 'Heat Recovery Steam Generator',
    sort_order: 60,
  },
  {
    code: 'COMMON',
    name_fa: 'تأسیسات مشترک (BOP / Common)',
    name_en: 'Common / BOP Facilities',
    sort_order: 70,
  },
  { code: 'SUBSTATION', name_fa: 'پست برق (Substation)', name_en: 'Substation', sort_order: 80 },
] as const;

/**
 * Optional warehouse / storage zone presets (strictly data presets — any custom code is valid).
 */
export const STANDARD_WAREHOUSE_ZONES = [
  {
    code: 'W1',
    name_fa: 'انبار بسته اصلی (W1)',
    name_en: 'Main Closed Warehouse (W1)',
    type: 'closed_store' as const,
  },
  {
    code: 'S/SS',
    name_fa: 'سوله سرپوشیده و شیمیایی (S/SS)',
    name_en: 'Covered Shed & Chemical Room (S/SS)',
    type: 'covered_shed' as const,
  },
  {
    code: 'CR',
    name_fa: 'اتاق اقلیم کنترل‌شده (CR)',
    name_en: 'Climate-Controlled Room (CR)',
    type: 'climate_room' as const,
  },
  {
    code: 'YD1',
    name_fa: 'محوطه باز تجهیزات (YD1)',
    name_en: 'Open Laydown Yard (YD1)',
    type: 'open_yard' as const,
  },
] as const;

export const CreateOrganizationInputSchema = z.object({
  code: z.string().trim().min(1).max(32),
  name_fa: z.string().trim().min(1).max(200),
  name_en: z.string().trim().min(1).max(200),
  logo_file_id: UuidSchema.nullable().optional(),
});
export type CreateOrganizationInput = z.infer<typeof CreateOrganizationInputSchema>;

export const UpdateOrganizationInputSchema = CreateOrganizationInputSchema.partial();
export type UpdateOrganizationInput = z.infer<typeof UpdateOrganizationInputSchema>;

export const CreateProjectInputSchema = z.object({
  organization_id: UuidSchema,
  code: z.string().trim().min(1).max(32),
  name_fa: z.string().trim().min(1).max(200),
  name_en: z.string().trim().min(1).max(200),
  status: ProjectStatusSchema.default('active'),
  registration_mode: RegistrationModeSchema.default('open_with_approval'),
  trusted_email_domains: z
    .array(z.string().trim().toLowerCase().min(3))
    .default([...DEFAULT_TRUSTED_EMAIL_DOMAINS]),
  settings: z.record(z.string(), z.unknown()).default({}),
  feature_flags: z.record(z.string(), z.boolean()).default({}),
  procurement_limits: z.record(z.string(), z.unknown()).default({}),
  geo_lat: z.number().min(-90).max(90).nullable().optional(),
  geo_lon: z.number().min(-180).max(180).nullable().optional(),
  seed_standard_units: z.boolean().default(false),
});
export type CreateProjectInput = z.infer<typeof CreateProjectInputSchema>;

export const UpdateProjectInputSchema = CreateProjectInputSchema.omit({
  organization_id: true,
  seed_standard_units: true,
}).partial();
export type UpdateProjectInput = z.infer<typeof UpdateProjectInputSchema>;

export const CreateUnitInputSchema = z.object({
  code: z.string().trim().min(1).max(32),
  name_fa: z.string().trim().min(1).max(150),
  name_en: z.string().trim().min(1).max(150),
  sort_order: z.number().int().default(0),
});
export type CreateUnitInput = z.infer<typeof CreateUnitInputSchema>;

export const UpdateUnitInputSchema = CreateUnitInputSchema.partial();
export type UpdateUnitInput = z.infer<typeof UpdateUnitInputSchema>;

export const CreatePartyInputSchema = z.object({
  name_fa: z.string().trim().min(1).max(200),
  name_en: z.string().trim().min(1).max(200),
  short_code: z.string().trim().min(1).max(32),
  roles: z.array(PartyRoleSchema).min(1),
});
export type CreatePartyInput = z.infer<typeof CreatePartyInputSchema>;

export const UpdatePartyInputSchema = CreatePartyInputSchema.partial();
export type UpdatePartyInput = z.infer<typeof UpdatePartyInputSchema>;

export const CreateWarehouseInputSchema = z.object({
  code: z.string().trim().min(1).max(32),
  name_fa: z.string().trim().min(1).max(150),
  name_en: z.string().trim().min(1).max(150),
  type: WarehouseTypeSchema,
});
export type CreateWarehouseInput = z.infer<typeof CreateWarehouseInputSchema>;

export const UpdateWarehouseInputSchema = CreateWarehouseInputSchema.partial();
export type UpdateWarehouseInput = z.infer<typeof UpdateWarehouseInputSchema>;

export const CreateLocationInputSchema = z
  .object({
    warehouse_id: UuidSchema,
    parent_id: UuidSchema.nullable().optional(),
    code: z.string().trim().min(1).max(64),
    level_label: z.string().trim().max(64).nullable().optional(),
    storage_class_mapna: MapnaStorageClassSchema,
    storage_class_tuga: TugaStorageLevelSchema.optional(),
    capacity_notes: z.string().trim().max(500).nullable().optional(),
    active: z.boolean().default(true),
  })
  .transform((data) => ({
    ...data,
    storage_class_tuga: data.storage_class_tuga ?? mapnaToTuga(data.storage_class_mapna),
  }));
export type CreateLocationInput = z.infer<typeof CreateLocationInputSchema>;

export const UpdateLocationInputSchema = z.object({
  warehouse_id: UuidSchema.optional(),
  parent_id: UuidSchema.nullable().optional(),
  code: z.string().trim().min(1).max(64).optional(),
  level_label: z.string().trim().max(64).nullable().optional(),
  storage_class_mapna: MapnaStorageClassSchema.optional(),
  storage_class_tuga: TugaStorageLevelSchema.optional(),
  capacity_notes: z.string().trim().max(500).nullable().optional(),
  active: z.boolean().optional(),
});
export type UpdateLocationInput = z.infer<typeof UpdateLocationInputSchema>;

export const SwitchProjectInputSchema = z.object({
  project_id: UuidSchema,
});
export type SwitchProjectInput = z.infer<typeof SwitchProjectInputSchema>;
