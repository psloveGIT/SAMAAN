import { describe, expect, it } from 'vitest';
import { uuidv7 } from '../ids.js';
import {
  CommandBatchSchema,
  CommandEnvelopeSchema,
  makeTempNumber,
  OutboxEntrySchema,
} from './commands.js';

describe('commands and outbox protocol', () => {
  it('validates command envelopes, batches, and outbox entries', () => {
    const envelope = {
      command_id: uuidv7(),
      device_id: 'tablet-nk-01',
      user_id: uuidv7(),
      project_id: uuidv7(),
      type: 'miv.issue.post',
      payload: { qty: '5' },
      created_at: '2026-12-08T10:30:00Z',
      base_version: 2,
    };

    expect(CommandEnvelopeSchema.safeParse(envelope).success).toBe(true);
    expect(CommandBatchSchema.safeParse({ commands: [envelope] }).success).toBe(true);
    expect(CommandBatchSchema.safeParse({ commands: [] }).success).toBe(false);

    const outbox = OutboxEntrySchema.parse({
      envelope,
      temp_number: makeTempNumber('tab-01', 7),
    });
    expect(outbox.status).toBe('pending');
    expect(outbox.temp_number).toBe('TMP-TAB01-0007');
  });
});
