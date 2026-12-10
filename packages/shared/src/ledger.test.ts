import { describe, expect, it } from 'vitest';
import { uuidv7 } from './ids.js';
import {
  applyMoves,
  balanceKey,
  computeBalances,
  DEFAULT_POSTING_RULES,
  isZeroSumPerMaterial,
  mivRemainingQty,
  reverseMoves,
  validateMivIssue,
} from './ledger.js';
import type { StockMove } from './schemas/documents.js';

const PROJECT_ID = uuidv7();
const MATERIAL_ID = uuidv7();
const LOCATION_ID = uuidv7();
const CONTRACTOR_ID = uuidv7();
const USER_ID = uuidv7();
const NOW = '2026-12-08T10:00:00Z';

function makeMove(overrides: Partial<StockMove>): StockMove {
  return {
    id: uuidv7(),
    project_id: PROJECT_ID,
    document_type: 'arrival',
    document_id: uuidv7(),
    line_id: uuidv7(),
    material_id: MATERIAL_ID,
    package_id: null,
    lot_id: null,
    location_id: LOCATION_ID,
    custody: 'org',
    bucket: 'good',
    qty: '10',
    posted_at: NOW,
    posted_by: USER_ID,
    reversal_of: null,
    ...overrides,
  };
}

describe('append-only stock ledger invariants', () => {
  it('applies arrival and GCV custody transfer while preserving zero-sum conservation', () => {
    const arrivalMove = makeMove({ document_type: 'arrival', bucket: 'good', qty: '25.5' });
    const afterArrival = applyMoves({}, [arrivalMove]);
    expect(afterArrival.ok).toBe(true);
    if (!afterArrival.ok) return;

    const gcvDocId = uuidv7();
    const gcvMoves: StockMove[] = [
      makeMove({
        document_type: 'gcv',
        document_id: gcvDocId,
        custody: 'org',
        bucket: 'good',
        qty: '-10.5',
      }),
      makeMove({
        document_type: 'gcv',
        document_id: gcvDocId,
        custody: `contractor:${CONTRACTOR_ID}`,
        bucket: 'good',
        qty: '10.5',
      }),
    ];

    expect(isZeroSumPerMaterial(gcvMoves)).toBe(true);
    const afterGcv = applyMoves(afterArrival.balances, gcvMoves);
    expect(afterGcv.ok).toBe(true);
    if (!afterGcv.ok) return;

    const orgKey = balanceKey(arrivalMove);
    const contractorKey = balanceKey(gcvMoves[1] as StockMove);
    expect(afterGcv.balances[orgKey]).toBe('15');
    expect(afterGcv.balances[contractorKey]).toBe('10.5');
  });

  it('rejects any posting that would produce negative balance', () => {
    const initial = computeBalances([makeMove({ qty: '5' })]);
    const overIssue = makeMove({ document_type: 'miv_issue', qty: '-5.001' });
    const result = applyMoves(initial, [overIssue]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.violations[0]?.resulting).toBe('-0.001');
    }
  });

  it('reverses posted documents to exact zero', () => {
    const arrival = [makeMove({ qty: '12.345' })];
    const reversal = reverseMoves(arrival, uuidv7(), USER_ID, NOW);
    const combined = computeBalances([...arrival, ...reversal]);
    expect(combined[balanceKey(arrival[0] as StockMove)]).toBe('0');
  });

  it('supports 1-shot and 3-stage partial MIV issuance and blocks over-issue without override', () => {
    // 1-shot full issue
    expect(validateMivIssue({ requested: '10', issuedSoFar: '0', newQty: '10' })).toEqual({
      ok: true,
      newTotalIssued: '10',
      remainingAfter: '0',
      overridden: false,
    });

    // 3-stage partial issue: 4 + 3.5 + 2.5 = 10
    const s1 = validateMivIssue({ requested: '10', issuedSoFar: '0', newQty: '4' });
    expect(s1.ok).toBe(true);
    const s2 = validateMivIssue({ requested: '10', issuedSoFar: '4', newQty: '3.5' });
    expect(s2.ok).toBe(true);
    expect(mivRemainingQty('10', '7.5')).toBe('2.5');
    const s3 = validateMivIssue({ requested: '10', issuedSoFar: '7.5', newQty: '2.5' });
    expect(s3.ok).toBe(true);

    // Over-issue rejected by default
    expect(validateMivIssue({ requested: '10', issuedSoFar: '8', newQty: '3' })).toEqual({
      ok: false,
      error: 'exceeds_requested',
    });

    // Over-issue allowed with supervisor override + reason
    const overridden = validateMivIssue({
      requested: '10',
      issuedSoFar: '8',
      newQty: '3',
      supervisorOverride: { approvedBy: USER_ID, reason: 'Additional gasket needed on flange' },
    });
    expect(overridden).toEqual({
      ok: true,
      newTotalIssued: '11',
      remainingAfter: '-1',
      overridden: true,
    });

    expect(DEFAULT_POSTING_RULES.guard_pre_entry.stockEffect).toBe(false);
    expect(DEFAULT_POSTING_RULES.temporary_entry.stockEffect).toBe(false);
    expect(DEFAULT_POSTING_RULES.miv_issue.stockEffect).toBe(true);
  });
});
