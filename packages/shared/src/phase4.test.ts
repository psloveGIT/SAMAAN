import { describe, expect, it } from 'vitest';
import {
  CreatePurchaseRequestInputSchema,
  computeInsuranceDeadlineIso,
  computeLiquidityTotalIrr,
  computeMnfDifference,
  computeResupplyStatus,
  computeStockCountDiff,
  evaluateDaorInsuranceAlert,
  evaluateProcurementCeiling,
  isStorageClassMismatch,
  OfflineCommandTypeSchema,
} from './index.js';

describe('Phase 4 shared domain helpers & schemas', () => {
  it('evaluates DAOR 15-day insurance alert window accurately', () => {
    expect(computeInsuranceDeadlineIso('2026-12-01')).toBe('2026-12-16');

    expect(evaluateDaorInsuranceAlert('2026-12-01', '2026-12-05', false, 'open')).toEqual({
      deadline_date: '2026-12-16',
      days_elapsed: 4,
      days_remaining: 11,
      severity: 'none',
    });

    expect(evaluateDaorInsuranceAlert('2026-12-01', '2026-12-12', false, 'open')).toEqual({
      deadline_date: '2026-12-16',
      days_elapsed: 11,
      days_remaining: 4,
      severity: 'warning',
    });

    expect(evaluateDaorInsuranceAlert('2026-12-01', '2026-12-20', false, 'open')).toEqual({
      deadline_date: '2026-12-16',
      days_elapsed: 19,
      days_remaining: -4,
      severity: 'overdue',
    });

    expect(evaluateDaorInsuranceAlert('2026-12-01', '2026-12-20', true, 'open').severity).toBe(
      'none',
    );
    expect(evaluateDaorInsuranceAlert('2026-12-01', '2026-12-20', false, 'closed').severity).toBe(
      'none',
    );
  });

  it('computes exact MNF difference, stock count diff, and re-supply obligation status', () => {
    expect(computeMnfDifference('12.500', '9.250')).toBe('3.250');
    expect(computeMnfDifference('5', '7.5')).toBe('-2.500');

    expect(computeStockCountDiff('10.000', '8.750')).toBe('-1.250');
    expect(computeStockCountDiff('10.000', '12.500')).toBe('2.500');

    expect(computeResupplyStatus('10.000', '0.000')).toBe('open');
    expect(computeResupplyStatus('10.000', '4.000')).toBe('partial');
    expect(computeResupplyStatus('10.000', '10.000')).toBe('settled');
    expect(computeResupplyStatus('10.000', '12.000')).toBe('settled');
    expect(computeResupplyStatus('10.000', '0.000', true)).toBe('waived');
  });

  it('evaluates MD1EX-FQW15/01-05 PM ceiling and liquidity totals with exact IRR math', () => {
    const within = evaluateProcurementCeiling(
      [{ estimated_budget_irr: '200000000' }, { estimated_budget_irr: '300000000' }],
      '500000000',
    );
    expect(within).toEqual({
      total_estimated_irr: '500000000',
      total_estimated_toman: '50000000',
      pm_ceiling_irr: '500000000',
      requires_deputy_pm_approval: false,
    });

    const over = evaluateProcurementCeiling(
      [{ estimated_budget_irr: '500000000' }, { estimated_budget_irr: '1' }],
      '500000000',
    );
    expect(over.requires_deputy_pm_approval).toBe(true);
    expect(over.total_estimated_irr).toBe('500000001');

    expect(computeLiquidityTotalIrr('125000000', '45000000')).toBe('170000000');

    const parsed = CreatePurchaseRequestInputSchema.parse({
      request_date: '2026-12-20',
      basis_of_supply: 'b',
      basis_contract_section: 'special_conditions',
      basis_article_no: '14',
      basis_contract_no: 'SYN-C-100',
      basis_responsibility: 'contractor',
      lines: [
        {
          description: 'Pressure Gauge 0-400 bar',
          qty: '۴',
          estimated_budget_irr: '۲۵٬۰۰۰٬۰۰۰',
        },
      ],
    });
    expect(parsed.lines[0]?.qty).toBe('4.000');
    expect(parsed.lines[0]?.estimated_budget_irr).toBe('25000000');
  });

  it('validates MD1 storage class mismatch and offline command types', () => {
    expect(isStorageClassMismatch('D', 'A')).toBe(true);
    expect(isStorageClassMismatch('C', 'B')).toBe(true);
    expect(isStorageClassMismatch('B', 'D')).toBe(false);
    expect(isStorageClassMismatch('C', 'C')).toBe(false);

    expect(OfflineCommandTypeSchema.safeParse('mer.create').success).toBe(true);
    expect(OfflineCommandTypeSchema.safeParse('stock_count.create').success).toBe(true);
    expect(OfflineCommandTypeSchema.safeParse('invalid.command').success).toBe(false);
  });
});
