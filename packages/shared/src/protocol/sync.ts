import { z } from 'zod';
import { UuidSchema } from '../ids.js';

export const SyncPullQuerySchema = z.object({
  project: UuidSchema,
  since: z.coerce.number().int().nonnegative().default(0),
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});
export type SyncPullQuery = z.infer<typeof SyncPullQuerySchema>;

export const SyncOpSchema = z.enum(['upsert', 'delete']);
export type SyncOp = z.infer<typeof SyncOpSchema>;

export const SyncChangeSchema = z.object({
  change_seq: z.number().int().nonnegative(),
  entity: z.string().min(1).max(80),
  id: UuidSchema,
  op: SyncOpSchema,
  data: z.unknown(),
});
export type SyncChange = z.infer<typeof SyncChangeSchema>;

export const SyncPullResponseSchema = z.object({
  changes: z.array(SyncChangeSchema),
  next_since: z.number().int().nonnegative(),
  has_more: z.boolean(),
});
export type SyncPullResponse = z.infer<typeof SyncPullResponseSchema>;

/**
 * Advances a client's per-project sync cursor monotonically (never moves backwards).
 */
export function advanceCursor(currentCursor: number, response: SyncPullResponse): number {
  let highest = Math.max(0, currentCursor, response.next_since);
  for (const change of response.changes) {
    if (change.change_seq > highest) {
      highest = change.change_seq;
    }
  }
  return highest;
}
