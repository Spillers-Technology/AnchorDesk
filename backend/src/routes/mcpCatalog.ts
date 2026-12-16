import { z } from 'zod';
import type { Method } from '../services/auth/mcpRequest';

export const id = z.number().int().positive().max(2147483647);
export const name = z.string().trim().min(1).max(120);
export const text = z.string().optional();
export const nullable = z.string().nullable().optional();
export const flag = z.boolean().optional();
export const record = z.record(z.string(), z.unknown());
export const instant = z.string().datetime({ offset: true });
export const limit = id.max(1000).optional();

export type Operation = {
  name: string;
  method: Method;
  path: string;
  description: string;
  shape: z.ZodRawShape;
  admin: boolean;
  format?: 'part' | 'avatar' | 'download' | 'query' | 'export';
};

// Templates are constants. The caller can only supply validated path values,
// query parameters and body fields from this particular operation's schema.
function define(admin: boolean) {
  return (name: string, method: Method, path: string, description: string,
    shape: z.ZodRawShape = {}, format?: Operation['format']): Operation =>
    ({ name, method, path, description, shape, admin, format });
}
export const staff = define(false);
export const admin = define(true);
