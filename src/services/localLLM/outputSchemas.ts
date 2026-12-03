import { z } from 'zod';
import type { GroundedExplanationOutput, QueryUnderstandingOutput } from '../../types/localLLM';

const ALLOWED_INTENTS = [
  'greeting',
  'gratitude',
  'eligibility',
  'condition',
  'definition',
  'application_method',
  'deadline',
  'quantity',
  'cost',
  'comparison',
  'exception',
  'calculation',
  'source_request',
  'explanation',
  'follow_up',
  'correction',
  'topic_change',
  'out_of_scope',
  'unknown',
] as const;

export const QueryUnderstandingSchema = z.object({
  intent: z.enum(ALLOWED_INTENTS),
  topics: z.array(z.string().min(1).max(40)).max(4),
  rewrittenQueries: z.array(z.string().min(2).max(120)).max(3),
  entities: z
    .object({
      studentType: z.enum(['undergraduate', 'graduate']).optional(),
      degreeType: z.enum(['bachelor', 'master', 'doctor', 'combined']).optional(),
      grade: z.number().int().min(1).max(6).optional(),
      subjectGrade: z.string().max(4).optional(),
      credits: z.number().min(0).max(200).optional(),
      gpa: z.number().min(0).max(4.5).optional(),
    })
    .default({}),
  missingSlots: z.array(z.string().max(30)).max(3).default([]),
  needsClarification: z.boolean().default(false),
  clarificationQuestion: z.string().max(160).nullable().default(null),
});

export const GroundedExplanationSchema = z.object({
  naturalExplanation: z.string().min(10).max(650),
  referencedFactIds: z.array(z.string().min(1).max(60)).max(6).default([]),
  cautionNote: z.string().max(220).nullable().default(null),
  followUpSuggestions: z.array(z.string().min(3).max(80)).max(3).default([]),
});

export function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  // Strip optional markdown code fences
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('JSON 객체를 찾을 수 없습니다.');
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

export function parseQueryUnderstandingOutput(
  raw: string
): { ok: true; data: QueryUnderstandingOutput } | { ok: false; error: string } {
  try {
    const obj = extractJsonObject(raw);
    const parsed = QueryUnderstandingSchema.safeParse(obj);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') };
    }
    return { ok: true, data: parsed.data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function parseGroundedExplanationOutput(
  raw: string
): { ok: true; data: GroundedExplanationOutput } | { ok: false; error: string } {
  try {
    const obj = extractJsonObject(raw);
    const parsed = GroundedExplanationSchema.safeParse(obj);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') };
    }
    return { ok: true, data: parsed.data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
