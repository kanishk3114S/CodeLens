/* Helpers shared by the lab panels (no components here; see common.tsx). */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api';
import type { Slot, SlotError } from '../report/model';
import { currentTheme, type Theme } from '../../theme/theme';
import type { LanguageId, LineRange } from '../types';

export const LANGUAGE_LABEL: Record<LanguageId, string> = { cpp: 'C++', python: 'Python', java: 'Java', javascript: 'JavaScript' };

export const toSlotError = (err: unknown): SlotError =>
  err instanceof ApiError
    ? { code: err.code, message: err.details ? `${err.message} ${Object.values(err.details)[0] ?? ''}`.trim() : err.message }
    : { code: 'error', message: err instanceof Error ? err.message : 'Something went wrong.' };

/**
 * One request at a time per panel: a new run aborts the previous one, and the page going away aborts
 * whatever is in flight, so a late answer never lands in a panel that moved on.
 */
export function useRequest<T>() {
  const [slot, setSlot] = useState<Slot<T>>({ state: 'idle' });
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  const run = useCallback(async (fn: (signal: AbortSignal) => Promise<T>): Promise<T | null> => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setSlot({ state: 'loading' });
    try {
      const data = await fn(c.signal);
      if (c.signal.aborted) return null;
      setSlot({ state: 'done', data });
      return data;
    } catch (err) {
      if ((err as Error).name === 'AbortError' || c.signal.aborted) return null;
      setSlot({ state: 'error', error: toSlotError(err) });
      return null;
    } finally {
      if (ctrl.current === c) ctrl.current = null;
    }
  }, []);
  const reset = useCallback(() => {
    ctrl.current?.abort();
    ctrl.current = null;
    setSlot({ state: 'idle' });
  }, []);
  return { slot, run, reset };
}

/** The code a result was made from: results for other code are shown as out of date. */
export const codeKey = (language: LanguageId, code: string) => `${language}\u0000${code}`;

export function rangeText(r: LineRange) {
  return r.start === r.end ? `Line ${r.start}` : `Lines ${r.start}–${r.end}`;
}

export const fmtMs = (v: number | null | undefined) => (v === null || v === undefined ? 'Unavailable' : `${v} ms`);
export const fmtKb = (v: number | null | undefined) =>
  v === null || v === undefined ? 'Unavailable' : v >= 10_240 ? `${(v / 1024).toFixed(1)} MB` : `${v} KB`;
export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** The current light/dark theme, kept in step with the toggle. */
export function useTheme(): Theme {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  useEffect(() => {
    const sync = () => setTheme(currentTheme());
    window.addEventListener('codelens:theme', sync);
    return () => window.removeEventListener('codelens:theme', sync);
  }, []);
  return theme;
}
