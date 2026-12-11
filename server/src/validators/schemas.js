import { z } from 'zod';
import { SYMBOLS } from '../../../shared/protocol.js';

const boolString = z.enum(['true', 'false']).transform((v) => v === 'true');

export const packetQuery = z.object({
  session: z.coerce.number().int().positive().optional(),
  symbol: z.enum(SYMBOLS).optional(),
  type: z.enum(['quote', 'trade']).optional(),
  recovered: boolString.optional(),
  sampled: boolString.optional(),
  seqFrom: z.coerce.number().int().min(0).optional(),
  seqTo: z.coerce.number().int().min(0).optional(),
  minLatencyUs: z.coerce.number().min(0).optional(),
  minutes: z.coerce.number().int().min(1).max(24 * 60).optional(),
  sort: z.enum(['recent', 'slowest']).default('recent'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).refine((q) => q.seqFrom === undefined || q.seqTo === undefined || q.seqFrom <= q.seqTo, {
  message: 'seqFrom must be <= seqTo',
  path: ['seqFrom'],
});

export const packetParams = z.object({
  session: z.coerce.number().int().positive(),
  seq: z.coerce.number().int().positive(),
});

export const minutesQuery = (max, dflt) =>
  z.object({ minutes: z.coerce.number().int().min(1).max(max).default(dflt) });

export const gapQuery = z.object({
  status: z.enum(['recovered', 'reordered', 'lost', 'partial']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const exchangePatch = z
  .object({
    rate: z.number().int().min(1).max(5000),
    lossPct: z.number().min(0).max(50),
    latencyMs: z.number().min(0).max(500),
    jitterMs: z.number().min(0).max(500),
    paused: z.boolean(),
  })
  .partial()
  .strict()
  .refine((o) => Object.keys(o).length > 0, { message: 'Nothing to update' });
