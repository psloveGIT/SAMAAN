import { z } from 'zod';
import { UuidSchema } from '../ids.js';
import { normalizeCode } from '../normalize.js';
import { IsoDateTimeSchema } from '../schemas/tenancy.js';

export const CommandEnvelopeSchema = z.object({
  command_id: UuidSchema,
  device_id: z.string().min(4).max(128),
  user_id: UuidSchema,
  project_id: UuidSchema,
  type: z.string().min(2).max(100),
  payload: z.unknown(),
  created_at: IsoDateTimeSchema,
  base_version: z.number().int().min(1).optional(),
});
export type CommandEnvelope = z.infer<typeof CommandEnvelopeSchema>;

export const CommandBatchSchema = z.object({
  commands: z.array(CommandEnvelopeSchema).min(1).max(100),
});
export type CommandBatch = z.infer<typeof CommandBatchSchema>;

export const CommandResultStatusSchema = z.enum(['applied', 'duplicate', 'rejected']);
export type CommandResultStatus = z.infer<typeof CommandResultStatusSchema>;

export const CommandErrorSchema = z.object({
  code: z.string().min(1).max(80),
  message: z.string().min(1).max(500),
});
export type CommandError = z.infer<typeof CommandErrorSchema>;

export const CommandResultSchema = z.object({
  command_id: UuidSchema,
  status: CommandResultStatusSchema,
  error: CommandErrorSchema.optional(),
  change_seq: z.number().int().nonnegative().optional(),
  result: z.unknown().optional(),
});
export type CommandResult = z.infer<typeof CommandResultSchema>;

export const OutboxStatusSchema = z.enum(['pending', 'sending', 'failed', 'conflict']);
export type OutboxStatus = z.infer<typeof OutboxStatusSchema>;

export const OutboxEntrySchema = z.object({
  envelope: CommandEnvelopeSchema,
  status: OutboxStatusSchema.default('pending'),
  attempts: z.number().int().nonnegative().default(0),
  last_error: z.string().max(500).nullable().optional(),
  temp_number: z.string().max(64).nullable().optional(),
});
export type OutboxEntry = z.infer<typeof OutboxEntrySchema>;

/**
 * Generates an offline temporary badge number (`TMP-<DEV>-0001`) that is atomically
 * replaced by the server sequence number upon sync posting.
 */
export function makeTempNumber(deviceShort: string, seq: number): string {
  const cleanDev = normalizeCode(deviceShort)
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  const devTag = cleanDev.length > 0 ? cleanDev : 'DEV';
  const safeSeq = Math.max(1, Math.floor(seq));
  return `TMP-${devTag}-${String(safeSeq).padStart(4, '0')}`;
}
