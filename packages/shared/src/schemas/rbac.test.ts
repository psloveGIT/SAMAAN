import { describe, expect, it } from 'vitest';
import {
  devicePinSchema,
  evaluatePasswordStrength,
  normalizeDevicePin,
  normalizeOtpCode,
  otpCodeSchema,
} from '../validators.js';
import {
  canAdminProject,
  canApproveRole,
  canCreateInviteForRole,
  canEditFinancials,
  canIssueResetCodeForRole,
  canManageSessionPolicy,
  canSuspendOrChangeRole,
  canViewFinancials,
  hasPermission,
  maskFinancialValue,
  redactFinancialFields,
} from './rbac.js';

describe('RBAC permission matrix (docs/07-roles-permissions.md)', () => {
  it('enforces financial visibility and masking for storekeeper, worker, and viewer roles', () => {
    expect(canViewFinancials('owner')).toBe(true);
    expect(canViewFinancials('supply_manager')).toBe(true);
    expect(canViewFinancials('supervisor')).toBe(true);
    expect(canViewFinancials('specialist')).toBe(true);
    expect(canViewFinancials('storekeeper')).toBe(false);
    expect(canViewFinancials('worker')).toBe(false);
    expect(canViewFinancials('viewer')).toBe(false);

    // Per-project override can grant/revoke liquidity.view on non-owner roles
    expect(canViewFinancials('storekeeper', { storekeeper: { 'liquidity.view': true } })).toBe(
      true,
    );
    expect(canViewFinancials('specialist', { specialist: { 'liquidity.view': false } })).toBe(
      false,
    );

    expect(canEditFinancials('specialist')).toBe(true);
    expect(canEditFinancials('storekeeper')).toBe(false);
    expect(canEditFinancials('worker')).toBe(false);

    expect(maskFinancialValue('15000000', 'supervisor')).toBe('15000000');
    expect(maskFinancialValue('15000000', 'storekeeper')).toBeNull();
    expect(maskFinancialValue('15000000', 'worker')).toBeNull();
    expect(maskFinancialValue('15000000', 'viewer')).toBeNull();

    const doc = { id: 'liq-1', payee: 'Carrier A', amount_irr: '25000000', unit_price_irr: '5000' };
    expect(redactFinancialFields(doc, ['amount_irr', 'unit_price_irr'], 'viewer')).toEqual({
      id: 'liq-1',
      payee: 'Carrier A',
      amount_irr: null,
      unit_price_irr: null,
    });
    expect(redactFinancialFields(doc, ['amount_irr', 'unit_price_irr'], 'storekeeper')).toEqual({
      id: 'liq-1',
      payee: 'Carrier A',
      amount_irr: null,
      unit_price_irr: null,
    });
    expect(redactFinancialFields(doc, ['amount_irr', 'unit_price_irr'], 'specialist')).toEqual(doc);

    // Legacy import stage/commit and export permissions
    expect(hasPermission('owner', 'legacy_import.stage')).toBe(true);
    expect(hasPermission('supply_manager', 'legacy_import.commit')).toBe(true);
    expect(hasPermission('supervisor', 'legacy_import.stage')).toBe(true);
    expect(hasPermission('supervisor', 'legacy_import.commit')).toBe(false);
    expect(hasPermission('storekeeper', 'legacy_import.stage')).toBe(false);
    expect(hasPermission('storekeeper', 'export.excel_and_forms')).toBe(true);
    expect(hasPermission('viewer', 'export.excel_and_forms')).toBe(false);
  });

  it('enforces scoped role approval, invites, reset codes, and zero escalation', () => {
    // Owner manages every non-owner role
    expect(canApproveRole('owner', 'supply_manager')).toBe(true);
    expect(canApproveRole('owner', 'owner')).toBe(false);
    expect(canManageSessionPolicy('owner')).toBe(true);
    expect(canAdminProject('owner')).toBe(true);

    // Supply manager manages strictly below own
    expect(canApproveRole('supply_manager', 'supervisor')).toBe(true);
    expect(canApproveRole('supply_manager', 'supply_manager')).toBe(false);
    expect(canApproveRole('supply_manager', 'owner')).toBe(false);
    expect(canSuspendOrChangeRole('supply_manager', 'specialist')).toBe(true);
    expect(canManageSessionPolicy('supply_manager')).toBe(false);
    expect(canAdminProject('supply_manager')).toBe(false);

    // Supervisor can approve/invite/reset worker & viewer only; cannot suspend
    expect(canApproveRole('supervisor', 'worker')).toBe(true);
    expect(canApproveRole('supervisor', 'viewer')).toBe(true);
    expect(canApproveRole('supervisor', 'storekeeper')).toBe(false);
    expect(canCreateInviteForRole('supervisor', 'worker')).toBe(true);
    expect(canIssueResetCodeForRole('supervisor', 'viewer')).toBe(true);
    expect(canSuspendOrChangeRole('supervisor', 'worker')).toBe(false);

    // Specialist & lower cannot approve or manage memberships
    expect(canApproveRole('specialist', 'viewer')).toBe(false);
    expect(canSuspendOrChangeRole('storekeeper', 'worker')).toBe(false);
  });

  it('supports per-project overrides while blocking escalation of owner-only permissions', () => {
    expect(hasPermission('worker', 'liquidity.view')).toBe(false);
    expect(hasPermission('worker', 'liquidity.view', { worker: { 'liquidity.view': true } })).toBe(
      true,
    );
    expect(
      hasPermission('supply_manager', 'session_policy.manage', {
        supply_manager: { 'session_policy.manage': true },
      }),
    ).toBe(false);
    expect(
      hasPermission('supply_manager', 'project.admin', {
        supply_manager: { 'project.admin': true },
      }),
    ).toBe(false);
  });

  it('validates password strength, device PIN, and 6-digit OTP normalization', () => {
    expect(evaluatePasswordStrength('password123').valid).toBe(false);
    expect(
      evaluatePasswordStrength('My09123456789Pass!', { mobile: '۰۹۱۲۳۴۵۶۷۸۹' }).reasons,
    ).toContain('contains_mobile');
    expect(evaluatePasswordStrength('NekaPower#1405!').valid).toBe(true);
    expect(evaluatePasswordStrength('NekaPower#1405!').score).toBeGreaterThanOrEqual(3);

    expect(normalizeDevicePin('۱۲۳۴')).toBe('1234');
    expect(devicePinSchema.parse('۴۵۶۷۸۹')).toBe('456789');
    expect(normalizeDevicePin('123')).toBeNull();
    expect(normalizeDevicePin('1234567')).toBeNull();

    expect(normalizeOtpCode('۱۲۳-۴۵۶')).toBe('123456');
    expect(otpCodeSchema.parse('۹۸۷۶۵۴')).toBe('987654');
    expect(normalizeOtpCode('12345')).toBeNull();
  });
});
