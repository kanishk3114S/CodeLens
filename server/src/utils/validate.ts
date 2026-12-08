import type { z } from 'zod';
import { badRequest } from './errors.js';

/** Parses input against a schema, or throws a 400 that names each invalid field. */
export function validate<S extends z.ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const details: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || 'body';
    if (!details[key]) details[key] = issue.message;
  }
  throw badRequest('Some fields are invalid.', details);
}
