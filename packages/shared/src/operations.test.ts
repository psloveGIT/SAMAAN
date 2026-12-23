import { describe, expect, it } from 'vitest';
import {
  aggregateLotMovesToBuckets,
  type BmrMoveInput,
  checkSparePartRingFence,
  computeBmrMetricsFromMoves,
  computeMivRequestStatus,
  computeTemporaryEntryStatus,
  EMPTY_LOT_BUCKET_BALANCES,
  smrConditionToQualityBucket,
  validateBucketMoves,
} from './operations.js';
import { canApproveSpareOverride, canReverseDocument, canViewFinancials } from './schemas/rbac.js';

describe('Phase 3 operational ledger & domain helpers', () => {
  it('tracks full site lifecycle accurately (AN -> OPI -> GCV -> partial MIV -> SMR -> re-issue -> BMR)', () => {
    const ledger: BmrMoveInput[] = [];
    let bal = EMPTY_LOT_BUCKET_BALANCES;

    const apply = (moves: BmrMoveInput[]) => {
      const check = validateBucketMoves(bal, moves);
      expect(check.ok).toBe(true);
      if (!check.ok) throw new Error('Unexpected violation');
      bal = check.next;
      ledger.push(...moves);
    };

    // 1. AN +10 org/unopened
    apply([
      {
        move_type: 'arrival_in',
        owner_bucket: 'org',
        quality_bucket: 'unopened',
        qty_delta: '10',
      },
    ]);
    // 2. OPI 8 good / 2 quarantine
    apply([
      {
        move_type: 'opi_pass',
        owner_bucket: 'org',
        quality_bucket: 'unopened',
        qty_delta: '-8',
      },
      { move_type: 'opi_pass', owner_bucket: 'org', quality_bucket: 'good', qty_delta: '8' },
      {
        move_type: 'opi_quarantine',
        owner_bucket: 'org',
        quality_bucket: 'unopened',
        qty_delta: '-2',
      },
      {
        move_type: 'opi_quarantine',
        owner_bucket: 'org',
        quality_bucket: 'quarantine',
        qty_delta: '2',
      },
    ]);
    // 3. GCV 6 org/good -> contractor/good
    apply([
      {
        move_type: 'gcv_to_contractor',
        owner_bucket: 'org',
        quality_bucket: 'good',
        qty_delta: '-6',
      },
      {
        move_type: 'gcv_to_contractor',
        owner_bucket: 'contractor',
        quality_bucket: 'good',
        qty_delta: '6',
      },
    ]);
    // 4. Partial MIV #1 (3) and #2 (3)
    apply([
      {
        move_type: 'miv_issue',
        owner_bucket: 'contractor',
        quality_bucket: 'good',
        qty_delta: '-3',
      },
      {
        move_type: 'miv_issue',
        owner_bucket: 'site_installed',
        quality_bucket: 'good',
        qty_delta: '3',
      },
    ]);
    apply([
      {
        move_type: 'miv_issue',
        owner_bucket: 'contractor',
        quality_bucket: 'good',
        qty_delta: '-3',
      },
      {
        move_type: 'miv_issue',
        owner_bucket: 'site_installed',
        quality_bucket: 'good',
        qty_delta: '3',
      },
    ]);

    // 5. Over-issue rejected cleanly
    const overCheck = validateBucketMoves(bal, [
      { owner_bucket: 'contractor', quality_bucket: 'good', qty_delta: '-1' },
      { owner_bucket: 'site_installed', quality_bucket: 'good', qty_delta: '1' },
    ]);
    expect(overCheck.ok).toBe(false);
    if (!overCheck.ok) {
      expect(overCheck.violation).toEqual({
        owner_bucket: 'contractor',
        quality_bucket: 'good',
        available: '0.000',
        requested: '1.000',
        resulting: '-1.000',
      });
    }

    // 6. SMR Return 2 good -> contractor/good
    apply([
      {
        move_type: 'smr_return_good',
        owner_bucket: 'site_installed',
        quality_bucket: 'good',
        qty_delta: '-2',
      },
      {
        move_type: 'smr_return_good',
        owner_bucket: 'contractor',
        quality_bucket: 'good',
        qty_delta: '2',
      },
    ]);

    // 7. Re-issue 1 from returned contractor/good
    apply([
      {
        move_type: 'miv_issue',
        owner_bucket: 'contractor',
        quality_bucket: 'good',
        qty_delta: '-1',
      },
      {
        move_type: 'miv_issue',
        owner_bucket: 'site_installed',
        quality_bucket: 'good',
        qty_delta: '1',
      },
    ]);

    expect(bal).toEqual({
      unopened_org: '0.000',
      good_org: '2.000',
      quarantine_org: '2.000',
      unopened_contractor: '0.000',
      good_contractor: '1.000',
      quarantine_contractor: '0.000',
      site_installed: '5.000',
      total_on_hand: '5.000',
    });

    const bmr = computeBmrMetricsFromMoves(ledger);
    expect(bmr).toEqual({
      received: '10.000',
      org_unopened: '0.000',
      org_good: '2.000',
      org_quarantine: '2.000',
      org_balance: '4.000',
      contractor_unopened: '0.000',
      contractor_good: '1.000',
      contractor_quarantine: '0.000',
      contractor_balance: '1.000',
      quarantine_balance: '2.000',
      site_issued: '7.000',
      smr_returned: '2.000',
      net_consumed: '5.000',
    });
  });

  it('maintains exact decimal arithmetic without floating-point drift (0.1 + 0.2 = 0.300)', () => {
    const res = aggregateLotMovesToBuckets([
      { owner_bucket: 'org', quality_bucket: 'good', qty_delta: '0.1' },
      { owner_bucket: 'org', quality_bucket: 'good', qty_delta: '0.2' },
    ]);
    expect(res.good_org).toBe('0.300');
    expect(res.total_on_hand).toBe('0.300');
  });

  it('handles reversal move types accurately inside BMR calculation', () => {
    const bmr = computeBmrMetricsFromMoves([
      {
        move_type: 'arrival_in',
        owner_bucket: 'org',
        quality_bucket: 'unopened',
        qty_delta: '10',
      },
      {
        move_type: 'miv_issue',
        owner_bucket: 'org',
        quality_bucket: 'unopened',
        qty_delta: '-4',
      },
      {
        move_type: 'miv_issue',
        owner_bucket: 'site_installed',
        quality_bucket: 'good',
        qty_delta: '4',
      },
      {
        move_type: 'reversal',
        reversal_of_move_type: 'miv_issue',
        owner_bucket: 'org',
        quality_bucket: 'unopened',
        qty_delta: '4',
      },
      {
        move_type: 'reversal',
        reversal_of_move_type: 'miv_issue',
        owner_bucket: 'site_installed',
        quality_bucket: 'good',
        qty_delta: '-4',
      },
    ]);
    expect(bmr.received).toBe('10.000');
    expect(bmr.site_issued).toBe('0.000');
    expect(bmr.net_consumed).toBe('0.000');
    expect(bmr.org_unopened).toBe('10.000');
  });

  it('enforces spare-part ring-fence, SMR condition mapping, status state machines, and RBAC helpers', () => {
    expect(checkSparePartRingFence({ isSparePart: false, canOverride: false })).toEqual({
      allowed: true,
      overridden: false,
    });
    expect(
      checkSparePartRingFence({ isSparePart: true, canOverride: false, reason: 'Emergency' }),
    ).toEqual({
      allowed: false,
      code: 'SPARE_PART_RINGFENCED',
      reason: 'role_unauthorized',
    });
    expect(checkSparePartRingFence({ isSparePart: true, canOverride: true, reason: '' })).toEqual({
      allowed: false,
      code: 'SPARE_PART_RINGFENCED',
      reason: 'reason_required',
    });
    expect(
      checkSparePartRingFence({
        isSparePart: true,
        canOverride: true,
        reason: 'Critical unit shutdown replacement',
      }),
    ).toEqual({ allowed: true, overridden: true });

    expect(smrConditionToQualityBucket('good')).toEqual({
      quality_bucket: 'good',
      move_type: 'smr_return_good',
    });
    expect(smrConditionToQualityBucket('quarantine')).toEqual({
      quality_bucket: 'quarantine',
      move_type: 'smr_return_quarantine',
    });
    expect(smrConditionToQualityBucket('scrap')).toEqual({
      quality_bucket: 'quarantine',
      move_type: 'smr_return_quarantine',
    });

    expect(
      computeTemporaryEntryStatus([
        { qty_in: '5', qty_returned: '0' },
        { qty_in: '2', qty_returned: '0' },
      ]),
    ).toBe('open');
    expect(
      computeTemporaryEntryStatus([
        { qty_in: '5', qty_returned: '5' },
        { qty_in: '2', qty_returned: '1' },
      ]),
    ).toBe('partially_returned');
    expect(
      computeTemporaryEntryStatus([
        { qty_in: '5', qty_returned: '5' },
        { qty_in: '2', qty_returned: '2' },
      ]),
    ).toBe('closed');

    expect(computeMivRequestStatus([{ requested_qty: '5', issued_qty: '0' }], 'approved')).toBe(
      'approved',
    );
    expect(computeMivRequestStatus([{ requested_qty: '5', issued_qty: '2' }], 'approved')).toBe(
      'partially_issued',
    );
    expect(computeMivRequestStatus([{ requested_qty: '5', issued_qty: '5' }], 'approved')).toBe(
      'fully_issued',
    );
    expect(computeMivRequestStatus([{ requested_qty: '5', issued_qty: '0' }], 'cancelled')).toBe(
      'cancelled',
    );

    expect(canApproveSpareOverride('owner')).toBe(true);
    expect(canApproveSpareOverride('supply_manager')).toBe(true);
    expect(canApproveSpareOverride('supervisor')).toBe(true);
    expect(canApproveSpareOverride('storekeeper')).toBe(false);
    expect(canReverseDocument('supervisor')).toBe(true);
    expect(canReverseDocument('storekeeper')).toBe(false);
    expect(canViewFinancials('storekeeper')).toBe(false);
  });
});
