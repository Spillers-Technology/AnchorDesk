import { z } from 'zod';
import type { RollupFilter } from '../repositories/projectRollup';

export const rollupFilter = z.enum(['all', 'waiting', 'overdue', 'unplanned', 'done', 'open'] as const satisfies readonly RollupFilter[]);
export const rollupId = z.number().int().positive().max(2_147_483_647);
export const rollupParam = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(rollupId);
export const rollupQuery = z.object({
  page: rollupParam.optional(),
  filter: rollupFilter.optional(),
}).strict();
