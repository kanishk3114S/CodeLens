import type { Request, Response } from 'express';
import { z } from 'zod';
import { authUserId } from '../middleware/auth.js';
import { consumeAiAllowance } from '../middleware/rateLimit.js';
import { LANGUAGE_IDS, LIMITS } from '../services/execution/index.js';
import { compareSavedVersions, createVersion, deleteVersion, getVersion, listVersions, updateVersion } from '../services/versions/versions.service.js';
import { validate } from '../utils/validate.js';

const bytes = (max: number, label: string) =>
  z.string().refine((s) => Buffer.byteLength(s, 'utf8') <= max, `${label} must be at most ${Math.round(max / 1024)} KB.`);
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'That identifier is not valid.');
const label = z.string().trim().min(1, 'Give the version a name.').max(80, 'Names are at most 80 characters.');
const note = z.string().trim().max(500, 'Notes are at most 500 characters.');

const createBody = z.object({
  label,
  note: note.default(''),
  language: z.enum(LANGUAGE_IDS),
  code: bytes(LIMITS.codeBytes, 'Code').refine((s) => s.trim().length > 0, 'There is no code to save.'),
  stdin: bytes(LIMITS.stdinBytes, 'Input').default(''),
  origin: z.enum(['editor', 'playground', 'history']).default('editor'),
  analysisId: objectId.optional(),
  analysisJobId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'That identifier is not valid.').optional(),
});

export async function create(req: Request, res: Response) {
  const input = validate(createBody, req.body);
  res.status(201).json({ version: await createVersion(authUserId(req), input) });
}

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().optional(),
  language: z.enum(LANGUAGE_IDS).optional(),
});

export async function list(req: Request, res: Response) {
  const q = validate(listQuery, req.query);
  res.json(await listVersions(authUserId(req), q));
}

export async function get(req: Request, res: Response) {
  res.json({ version: await getVersion(authUserId(req), String(req.params.id)) });
}

const patchBody = z
  .object({ label: label.optional(), note: note.optional() })
  .refine((p) => p.label !== undefined || p.note !== undefined, 'Change the name or the note.');

export async function update(req: Request, res: Response) {
  const patch = validate(patchBody, req.body);
  res.json({ version: await updateVersion(authUserId(req), String(req.params.id), patch) });
}

export async function remove(req: Request, res: Response) {
  await deleteVersion(authUserId(req), String(req.params.id));
  res.status(204).end();
}

const compareBody = z.object({ baseId: objectId, targetId: objectId, summarize: z.boolean().default(false) });

export async function compare(req: Request, res: Response) {
  const input = validate(compareBody, req.body);
  res.json(await compareSavedVersions(authUserId(req), input.baseId, input.targetId, input.summarize, () => consumeAiAllowance(req, res)));
}
