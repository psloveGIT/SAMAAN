import { describe, expect, it } from 'vitest';
import { uuidv7 } from '../ids.js';
import { advanceCursor, SyncPullQuerySchema, SyncPullResponseSchema } from './sync.js';

describe('sync cursor protocol', () => {
  it('parses sync pull queries and advances cursor monotonically', () => {
    const query = SyncPullQuerySchema.parse({
      project: uuidv7(),
      since: '42',
      limit: '250',
    });
    expect(query.since).toBe(42);
    expect(query.limit).toBe(250);

    const response = SyncPullResponseSchema.parse({
      changes: [
        {
          change_seq: 45,
          entity: 'miv_issues',
          id: uuidv7(),
          op: 'upsert',
          data: { issue_seq: 1 },
        },
      ],
      next_since: 45,
      has_more: false,
    });

    expect(advanceCursor(42, response)).toBe(45);
    expect(advanceCursor(60, response)).toBe(60);
  });
});
