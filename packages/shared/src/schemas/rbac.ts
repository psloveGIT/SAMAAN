import { z } from 'zod';
import { ROLE_RANK, type Role, RoleSchema } from './auth.js';

/**
 * Complete RBAC permission keys aligned 1-to-1 with `docs/07-roles-permissions.md`.
 */
export const PERMISSIONS = [
  'operational.view',
  'field_draft.create',
  'document.draft',
  'document.post',
  'stock_count.approve',
  'document.reverse',
  'master_data.manage',
  'liquidity.view',
  'liquidity.edit',
  'purchase_request.create',
  'legacy_import.stage',
  'legacy_import.commit',
  'forms.manage',
  'export.excel_and_forms',
  'export.labels_only',
  'membership.approve',
  'invite.create',
  'user.issue_reset_code',
  'membership.manage',
  'session_policy.manage',
  'project.admin',
] as const;

export const PermissionSchema = z.enum(PERMISSIONS);
export type Permission = z.infer<typeof PermissionSchema>;

export const ProjectPermissionOverridesSchema = z.record(
  RoleSchema,
  z.record(PermissionSchema, z.boolean()).optional(),
);
export type ProjectPermissionOverrides = Partial<
  Record<Role, Partial<Record<Permission, boolean>>>
>;

/**
 * Canonical default permission matrix per `docs/07-roles-permissions.md`.
 */
export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  owner: [...PERMISSIONS],
  supply_manager: [
    'operational.view',
    'field_draft.create',
    'document.draft',
    'document.post',
    'stock_count.approve',
    'document.reverse',
    'master_data.manage',
    'liquidity.view',
    'liquidity.edit',
    'purchase_request.create',
    'legacy_import.stage',
    'legacy_import.commit',
    'forms.manage',
    'export.excel_and_forms',
    'export.labels_only',
    'membership.approve',
    'invite.create',
    'user.issue_reset_code',
    'membership.manage',
  ],
  supervisor: [
    'operational.view',
    'field_draft.create',
    'document.draft',
    'document.post',
    'stock_count.approve',
    'document.reverse',
    'master_data.manage',
    'liquidity.view',
    'liquidity.edit',
    'purchase_request.create',
    'legacy_import.stage',
    'forms.manage',
    'export.excel_and_forms',
    'export.labels_only',
    'membership.approve',
    'invite.create',
    'user.issue_reset_code',
  ],
  specialist: [
    'operational.view',
    'field_draft.create',
    'document.draft',
    'document.post',
    'master_data.manage',
    'liquidity.view',
    'liquidity.edit',
    'purchase_request.create',
    'export.excel_and_forms',
    'export.labels_only',
  ],
  storekeeper: [
    'operational.view',
    'field_draft.create',
    'document.draft',
    'document.post',
    'purchase_request.create',
    'export.excel_and_forms',
    'export.labels_only',
  ],
  worker: ['operational.view', 'field_draft.create', 'export.labels_only'],
  viewer: ['operational.view'],
} as const;

const OWNER_ONLY_PERMISSIONS: ReadonlySet<Permission> = new Set([
  'session_policy.manage',
  'project.admin',
]);

/**
 * Evaluates whether `role` has `permission`, respecting optional per-project overrides.
 * Owner-only permissions (`session_policy.manage`, `project.admin`) can never be escalated
 * onto non-owner roles via project overrides.
 */
export function hasPermission(
  role: Role,
  permission: Permission,
  overrides?: ProjectPermissionOverrides,
): boolean {
  if (role === 'owner') {
    return true;
  }
  if (OWNER_ONLY_PERMISSIONS.has(permission)) {
    return false;
  }
  const overrideValue = overrides?.[role]?.[permission];
  if (typeof overrideValue === 'boolean') {
    return overrideValue;
  }
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function getEffectivePermissions(
  role: Role,
  overrides?: ProjectPermissionOverrides,
): Permission[] {
  return PERMISSIONS.filter((perm) => hasPermission(role, perm, overrides));
}

/**
 * Financial visibility guards (`liquidity.view` / `liquidity.edit`).
 * `storekeeper`, `worker`, and `viewer` cannot see financial/liquidity IRR figures by default
 * (per-project grant/revoke remains available via `permission_overrides`).
 */
export function canViewFinancials(role: Role, overrides?: ProjectPermissionOverrides): boolean {
  return hasPermission(role, 'liquidity.view', overrides);
}

export function canEditFinancials(role: Role, overrides?: ProjectPermissionOverrides): boolean {
  return hasPermission(role, 'liquidity.edit', overrides);
}

export function maskFinancialValue<T>(
  value: T,
  role: Role,
  overrides?: ProjectPermissionOverrides,
): T | null {
  return canViewFinancials(role, overrides) ? value : null;
}

export function redactFinancialFields<T extends Record<string, unknown>>(
  record: T,
  fields: readonly (keyof T)[],
  role: Role,
  overrides?: ProjectPermissionOverrides,
): T {
  if (canViewFinancials(role, overrides)) {
    return record;
  }
  const clone = { ...record };
  for (const field of fields) {
    if (field in clone) {
      clone[field] = null as T[keyof T];
    }
  }
  return clone;
}

/**
 * Role-scoped approval rule per `docs/07-roles-permissions.md`:
 * - owner: all non-owner roles
 * - supply_manager: strictly below own (supervisor, specialist, storekeeper, worker, viewer)
 * - supervisor: worker & viewer only
 * - others: none
 */
export function canApproveRole(actor: Role, target: Role): boolean {
  if (target === 'owner') return false;
  if (actor === 'owner') return true;
  if (actor === 'supply_manager') return ROLE_RANK[actor] > ROLE_RANK[target];
  if (actor === 'supervisor') return target === 'worker' || target === 'viewer';
  return false;
}

export function canCreateInviteForRole(actor: Role, target: Role): boolean {
  return canApproveRole(actor, target);
}

export function canIssueResetCodeForRole(actor: Role, target: Role): boolean {
  return canApproveRole(actor, target);
}

/**
 * Suspend members / change roles per `docs/07-roles-permissions.md`:
 * - owner: all non-owner roles
 * - supply_manager: strictly below own
 * - others: none
 */
export function canSuspendOrChangeRole(actor: Role, target: Role): boolean {
  if (target === 'owner') return false;
  if (actor === 'owner') return true;
  if (actor === 'supply_manager') return ROLE_RANK[actor] > ROLE_RANK[target];
  return false;
}

export function canManageSessionPolicy(actor: Role): boolean {
  return actor === 'owner';
}

export function canAdminProject(actor: Role): boolean {
  return actor === 'owner';
}

/**
 * Elevated operational override guard (`stock_count.approve` per `docs/07-roles-permissions.md`):
 * owner, supply_manager, and supervisor by default (customizable via project overrides).
 */
export function canApproveSpareOverride(
  role: Role,
  overrides?: ProjectPermissionOverrides,
): boolean {
  return hasPermission(role, 'stock_count.approve', overrides);
}

/**
 * Document reversal guard (`document.reverse` per `docs/07-roles-permissions.md`):
 * owner, supply_manager, and supervisor by default (customizable via project overrides).
 */
export function canReverseDocument(role: Role, overrides?: ProjectPermissionOverrides): boolean {
  return hasPermission(role, 'document.reverse', overrides);
}
