import { z } from 'zod';

const nonEmptyTrimmedString = (label) =>
  z
    .string({ error: `${label} must be a non-empty string.` })
    .trim()
    .min(1, `${label} must be a non-empty string.`);

export const listStudentsArgsSchema = z
  .object({
    name: nonEmptyTrimmedString('name')
      .describe(
        'Optional case-insensitive substring to filter authorized students by name (e.g., "Aarav"). Omit to list all students the caller can access.'
      )
      .optional(),
  })
  .strict();

export const getRoadmapArgsSchema = z
  .object({
    student_id: nonEmptyTrimmedString('student_id').describe(
      'Exact student ID (e.g., "ST001"). Call list_students first if you do not already know the authorized student_id.'
    ),
  })
  .strict();

export const listSessionsArgsSchema = z
  .object({
    student_id: nonEmptyTrimmedString('student_id').describe(
      'Exact student ID (e.g., "ST001") belonging to an authorized student.'
    ),
    status: z
      .enum(['upcoming', 'past'])
      .describe(
        'Optional temporal filter relative to the current time: "upcoming" (scheduled sessions at or after now) or "past" (sessions before now). Omit to return all sessions regardless of status or time.'
      )
      .optional(),
  })
  .strict();

export const getProgressArgsSchema = z
  .object({
    student_id: nonEmptyTrimmedString('student_id').describe(
      'Exact student ID (e.g., "ST012") belonging to an authorized student.'
    ),
    from: nonEmptyTrimmedString('from')
      .describe('Optional inclusive start date in YYYY-MM-DD format (e.g., "2026-11-01").')
      .optional(),
    to: nonEmptyTrimmedString('to')
      .describe('Optional inclusive end date in YYYY-MM-DD format (e.g., "2026-12-21").')
      .optional(),
  })
  .strict();

export const searchFaqsArgsSchema = z
  .object({
    query: nonEmptyTrimmedString('query').describe(
      'Natural-language question or keywords to search Alcovia program FAQs (e.g., "how long is a mentor session").'
    ),
  })
  .strict();

export const rescheduleSessionArgsSchema = z
  .object({
    session_id: nonEmptyTrimmedString('session_id').describe(
      'Exact session ID (e.g., "S005") obtained from list_sessions.'
    ),
    new_datetime: nonEmptyTrimmedString('new_datetime').describe(
      'New session start datetime in ISO-8601 format with date, time, and timezone offset (e.g., "2026-12-28T17:30:00+05:30"). Defaults to Asia/Kolkata (+05:30) if offset is omitted.'
    ),
  })
  .strict();

export const escalateToCoachArgsSchema = z
  .object({
    student_id: nonEmptyTrimmedString('student_id').describe(
      'Exact student ID (e.g., "ST009") belonging to an authorized student.'
    ),
    reason: nonEmptyTrimmedString('reason')
      .max(100, 'reason must be at most 100 characters.')
      .describe(
        'Short escalation category/reason (e.g., "mentor_change", "programme_pause", "schedule_conflict", "wellbeing", "billing", "other").'
      ),
    summary: nonEmptyTrimmedString('summary')
      .max(2000, 'summary must be at most 2000 characters.')
      .describe(
        'Clear factual summary of the issue and any requested preferences for the student’s assigned coach.'
      ),
  })
  .strict();

export const logFeedbackArgsSchema = z
  .object({
    student_id: nonEmptyTrimmedString('student_id').describe(
      'Exact student ID (e.g., "ST010") belonging to an authorized student.'
    ),
    text: nonEmptyTrimmedString('text')
      .max(2000, 'text must be at most 2000 characters.')
      .describe('Feedback or complaint text to record for the student.'),
  })
  .strict();

/**
 * Convert a Zod schema to clean JSON Schema for GET /tools.
 */
export function zodToInputJsonSchema(zodSchema) {
  const raw = z.toJSONSchema(zodSchema);
  // Strip $schema header if present so each tool's input_schema is compact and uniform
  const { $schema, ...rest } = raw;
  return rest;
}
