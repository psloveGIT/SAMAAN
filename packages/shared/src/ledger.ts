import { add, compareDec, type DecimalInput, dec, isNegative, sub } from './decimal.js';
import { uuidv7 } from './ids.js';
import type { DocumentType, StockMove } from './schemas/documents.js';

export type StockBalanceKey = string;
export type StockBalanceMap = Readonly<Record<StockBalanceKey, string>>;

export interface BalanceKeyOptions {
  byLot?: boolean;
}

export function balanceKey(
  move: Pick<
    StockMove,
    'project_id' | 'material_id' | 'location_id' | 'custody' | 'bucket' | 'lot_id'
  >,
  options: BalanceKeyOptions = {},
): StockBalanceKey {
  const base = `${move.project_id}|${move.material_id}|${move.location_id}|${move.custody}|${move.bucket}`;
  if (options.byLot) {
    return `${base}|${move.lot_id ?? 'NO_LOT'}`;
  }
  return base;
}

export function computeBalances(
  moves: readonly StockMove[],
  options: BalanceKeyOptions = {},
): StockBalanceMap {
  const map: Record<StockBalanceKey, string> = {};
  for (const move of moves) {
    const key = balanceKey(move, options);
    const current = map[key] ?? '0';
    map[key] = add(current, move.qty);
  }
  return map;
}

export interface NegativeBalanceViolation {
  key: StockBalanceKey;
  resulting: string;
}

export type ApplyMovesResult =
  | { ok: true; balances: StockBalanceMap }
  | { ok: false; violations: NegativeBalanceViolation[] };

/**
 * Applies a batch of new stock moves immutably and rejects the entire batch
 * if ANY `(project, material, location, custody, bucket)` tuple would become negative.
 */
export function applyMoves(
  currentBalances: StockBalanceMap,
  newMoves: readonly StockMove[],
  options: BalanceKeyOptions = {},
): ApplyMovesResult {
  const next: Record<StockBalanceKey, string> = { ...currentBalances };
  const touchedKeys = new Set<StockBalanceKey>();

  for (const move of newMoves) {
    const key = balanceKey(move, options);
    const prev = next[key] ?? '0';
    next[key] = add(prev, move.qty);
    touchedKeys.add(key);
  }

  const violations: NegativeBalanceViolation[] = [];
  for (const key of touchedKeys) {
    const resulting = next[key] ?? '0';
    if (isNegative(resulting)) {
      violations.push({ key, resulting });
    }
  }

  if (violations.length > 0) {
    return { ok: false, violations };
  }

  return { ok: true, balances: next };
}

/**
 * Produces append-only compensating reversal moves for an immutable posted document.
 */
export function reverseMoves(
  originalMoves: readonly StockMove[],
  reversalDocumentId: string,
  postedBy: string,
  postedAt: string = new Date().toISOString(),
): StockMove[] {
  return originalMoves.map((move) => ({
    ...move,
    id: uuidv7(),
    document_type: 'reversal',
    document_id: reversalDocumentId,
    qty: dec(move.qty).negated().toFixed(),
    posted_at: postedAt,
    posted_by: postedBy,
    reversal_of: move.id,
  }));
}

/**
 * Verifies that transfer documents (OPI clean, GCV, MIV issue, SMR, Location Move)
 * conserve total quantity per material across all moves (net sum === 0).
 */
export function isZeroSumPerMaterial(moves: readonly StockMove[]): boolean {
  const byMaterial: Record<string, string> = {};
  for (const move of moves) {
    const prev = byMaterial[move.material_id] ?? '0';
    byMaterial[move.material_id] = add(prev, move.qty);
  }
  for (const total of Object.values(byMaterial)) {
    if (compareDec(total, 0) !== 0) {
      return false;
    }
  }
  return true;
}

export interface PostingRuleSpec {
  stockEffect: boolean;
}

export const DEFAULT_POSTING_RULES: Readonly<Record<DocumentType, PostingRuleSpec>> = {
  guard_pre_entry: { stockEffect: false },
  temporary_entry: { stockEffect: false },
  arrival: { stockEffect: true },
  opi_invitation: { stockEffect: false },
  opi_minutes: { stockEffect: true },
  mer: { stockEffect: false },
  transport_damage: { stockEffect: false },
  daor: { stockEffect: false },
  discrepancy_after_opi: { stockEffect: false },
  unidentified_material: { stockEffect: false },
  mnf: { stockEffect: false },
  replacement: { stockEffect: true },
  gcv: { stockEffect: true },
  miv_request: { stockEffect: false },
  miv_issue: { stockEffect: true },
  mr: { stockEffect: false },
  smr: { stockEffect: true },
  nsgcv: { stockEffect: false },
  purchase_request: { stockEffect: false },
  location_move: { stockEffect: true },
  stock_count: { stockEffect: true },
  liquidity: { stockEffect: false },
  inspection: { stockEffect: false },
  storage_label: { stockEffect: false },
  reversal: { stockEffect: true },
};

export function mivRemainingQty(requested: DecimalInput, issuedTotal: DecimalInput): string {
  return sub(requested, issuedTotal);
}

export interface ValidateMivIssueInput {
  requested: DecimalInput;
  issuedSoFar: DecimalInput;
  newQty: DecimalInput;
  supervisorOverride?: {
    approvedBy: string;
    reason: string;
  };
}

export type ValidateMivIssueResult =
  | { ok: true; newTotalIssued: string; remainingAfter: string; overridden: boolean }
  | { ok: false; error: 'non_positive_qty' | 'exceeds_requested' | 'override_reason_required' };

export function validateMivIssue(input: ValidateMivIssueInput): ValidateMivIssueResult {
  if (compareDec(input.newQty, 0) <= 0) {
    return { ok: false, error: 'non_positive_qty' };
  }

  const newTotalIssued = add(input.issuedSoFar, input.newQty);
  const remainingAfter = sub(input.requested, newTotalIssued);

  if (isNegative(remainingAfter)) {
    if (!input.supervisorOverride) {
      return { ok: false, error: 'exceeds_requested' };
    }
    if (input.supervisorOverride.reason.trim().length < 3) {
      return { ok: false, error: 'override_reason_required' };
    }
    return { ok: true, newTotalIssued, remainingAfter, overridden: true };
  }

  return { ok: true, newTotalIssued, remainingAfter, overridden: false };
}
