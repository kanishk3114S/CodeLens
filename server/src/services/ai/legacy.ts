import type { AiReview } from './index.js';

/**
 * Saved sessions from before schema 2.0 hold the Phase 1 review shape (codeQuality, why, evidence /
 * recommendation). This maps one onto the current shape when it is read back, so old history still
 * renders. Nothing is invented: fields the old schema did not have are left empty, and severities the
 * old review never gave are marked low, which is the most conservative reading for the scoring rubric.
 */
interface LegacyReview {
  summary?: string;
  alreadyEfficient?: boolean;
  efficiencyVerdict?: string;
  codeQuality?: Array<{ category: 'readability' | 'maintainability' | 'implementation'; title: string; detail: string; lineStart: number | null; lineEnd: number | null }>;
  optimizations?: Array<{ title: string; priority: 'high' | 'medium' | 'low'; evidence: string; recommendation: string; tradeoffs: string; lineStart: number | null; lineEnd: number | null; confidence: 'high' | 'medium' | 'low' }>;
  patterns?: Array<{ name: string; status: 'used' | 'could_apply'; why: string; limitations: string; confidence: 'high' | 'medium' | 'low' }>;
  nextSteps?: string[];
  limitations?: string[];
  schemaVersion?: string;
  provider?: string;
  model?: string;
  generatedAt?: string;
}

/**
 * Schema 2.0 reviews lack the 2.1 fields (issue impact and generic flag, pattern supportingProperty
 * and improvesComplexity, optimization evidence). They are filled with empty or neutral values, never
 * invented content: an unknown improvement is "no", so nothing claims a Big-O gain it never stated.
 */
function fillCurrentFields(r: AiReview): AiReview {
  return {
    ...r,
    strengths: r.strengths ?? [],
    issues: (r.issues ?? []).map((i) => ({ ...i, impact: i.impact ?? '', generic: i.generic ?? false })),
    patterns: (r.patterns ?? []).map((p) => ({
      ...p,
      supportingProperty: p.supportingProperty ?? '',
      improvesComplexity: p.improvesComplexity ?? (p.status === 'used' ? 'not_applicable' : 'no'),
    })),
    optimizations: (r.optimizations ?? []).map((o) => ({ ...o, evidence: o.evidence ?? '' })),
  };
}

export function upgradeStoredReview(raw: unknown): AiReview | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as LegacyReview & Partial<AiReview>;
  if (r.schemaVersion && r.schemaVersion.startsWith('2.')) return fillCurrentFields(r as AiReview);
  return {
    summary: r.summary ?? '',
    alreadyEfficient: Boolean(r.alreadyEfficient),
    efficiencyVerdict: r.efficiencyVerdict ?? '',
    strengths: [],
    issues: (r.codeQuality ?? []).map((f) => ({
      category: f.category,
      severity: 'low' as const,
      title: f.title,
      description: f.detail,
      evidence: '',
      impact: '',
      recommendation: '',
      lineStart: f.lineStart,
      lineEnd: f.lineEnd,
      evidenceVerified: false,
      generic: false,
    })),
    patterns: (r.patterns ?? []).map((p) => ({
      name: p.name,
      status: p.status,
      evidence: '',
      explanation: p.why,
      supportingProperty: '',
      improvesComplexity: p.status === 'used' ? ('not_applicable' as const) : ('no' as const),
      whenApplicable: '',
      tradeoffs: p.limitations,
      lineStart: null,
      lineEnd: null,
      confidence: p.confidence,
      evidenceVerified: false,
    })),
    optimizations: (r.optimizations ?? []).map((o) => ({
      title: o.title,
      // the old schema did not say whether a change affected the Big-O
      kind: 'constant_factor' as const,
      priority: o.priority,
      issue: o.evidence,
      evidence: '',
      whyItMatters: '',
      suggestion: o.recommendation,
      tradeoffs: o.tradeoffs,
      exampleCode: null,
      lineStart: o.lineStart,
      lineEnd: o.lineEnd,
      confidence: o.confidence,
      evidenceVerified: false,
    })),
    complexityDisagreement: null,
    nextSteps: r.nextSteps ?? [],
    limitations: [...(r.limitations ?? []), 'This review was saved by an earlier version of CodeLens and has fewer details.'],
    schemaVersion: r.schemaVersion ?? '1.0',
    provider: r.provider ?? 'anthropic',
    model: r.model ?? 'unknown',
    generatedAt: r.generatedAt ?? new Date(0).toISOString(),
    coverage: { lines: 0, bytes: 0, complete: true },
  };
}
