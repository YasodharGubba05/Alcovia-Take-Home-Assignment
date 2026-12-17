import { z } from 'zod';

export const requestEnvelopeSchema = z
  .object({
    caller_id: z
      .string({ error: 'caller_id must be a non-empty string.' })
      .trim()
      .min(1, 'caller_id must be a non-empty string.'),
    role: z.enum(['teen', 'parent', 'coach'], {
      error: 'role must be one of "teen", "parent", or "coach".',
    }),
    args: z
      .record(z.string(), z.unknown(), {
        error: 'args must be a JSON object.',
      })
      .optional()
      .default({}),
  })
  .strict();
