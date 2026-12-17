import {
  escalateToCoachArgsSchema,
  getProgressArgsSchema,
  getRoadmapArgsSchema,
  listSessionsArgsSchema,
  listStudentsArgsSchema,
  logFeedbackArgsSchema,
  rescheduleSessionArgsSchema,
  searchFaqsArgsSchema,
  zodToInputJsonSchema,
} from '../schemas/tool.schemas.js';
import { escalateToCoachHandler } from './escalateToCoach.js';
import { getProgressHandler } from './getProgress.js';
import { getRoadmapHandler } from './getRoadmap.js';
import { listSessionsHandler } from './listSessions.js';
import { listStudentsHandler } from './listStudents.js';
import { logFeedbackHandler } from './logFeedback.js';
import { rescheduleSessionHandler } from './rescheduleSession.js';
import { searchFaqsHandler } from './searchFaqs.js';

export const TOOL_REGISTRY = new Map([
  [
    'list_students',
    {
      name: 'list_students',
      description:
        'List the students the authenticated caller is authorized to access (a teen sees only themselves; a parent sees only their linked children; a coach sees only their assigned students). Optionally filter by a case-insensitive name substring. Call this first when you need a verified student_id before calling student-specific tools; never guess or fabricate student IDs. Returns only non-sensitive summary fields (student_id, name, grade, coach_id, status).',
      schema: listStudentsArgsSchema,
      handler: listStudentsHandler,
    },
  ],
  [
    'get_roadmap',
    {
      name: 'get_roadmap',
      description:
        'Retrieve a student’s personal goals, milestones, statuses (done, in_progress, not_started), and due dates. Caller must be authorized for student_id (otherwise returns "forbidden"). If the student exists and is authorized but has no roadmap yet (e.g., newly onboarded), returns "not_found"—do not invent goals or milestones.',
      schema: getRoadmapArgsSchema,
      handler: getRoadmapHandler,
    },
  ],
  [
    'list_sessions',
    {
      name: 'list_sessions',
      description:
        'List mentor sessions for an authorized student, sorted earliest-first. Use status="upcoming" for scheduled sessions at or after the current time, status="past" for sessions before the current time, or omit status to see all sessions (including cancelled). Returns public session fields only (session_id, student_id, type, mentor_name, start, duration_min, status, summary); private mentor/internal notes are never returned. Returns "forbidden" if caller is not authorized for student_id, or "not_found" if student_id does not exist.',
      schema: listSessionsArgsSchema,
      handler: listSessionsHandler,
    },
  ],
  [
    'get_progress',
    {
      name: 'get_progress',
      description:
        'Retrieve dated progress log entries for an authorized student, sorted earliest-first. Optional "from" and "to" parameters (inclusive YYYY-MM-DD dates) filter entries by date range. Rejects inverted date ranges ("from" > "to") or malformed dates with "invalid_request". Returns "forbidden" if caller is not authorized for student_id.',
      schema: getProgressArgsSchema,
      handler: getProgressHandler,
    },
  ],
  [
    'search_faqs',
    {
      name: 'search_faqs',
      description:
        'Search Alcovia program FAQs using keywords or a natural-language question. Results are deterministically ranked with newer policy updates prioritized ahead of older superseded entries, and automatically scoped to the caller’s role (teens and parents only see public FAQs; coaches also see internal operational FAQs). Returns an empty results list when no FAQ matches—never guess or fabricate policy answers.',
      schema: searchFaqsArgsSchema,
      handler: searchFaqsHandler,
    },
  ],
  [
    'reschedule_session',
    {
      name: 'reschedule_session',
      description:
        'Move an existing scheduled upcoming mentor session to a new date and time for an authorized student, and record the action in the audit log. Requires exact session_id (obtain via list_sessions) and a full ISO-8601 new_datetime (date + time; defaults to +05:30 if offset omitted). Enforces program rules: session must exist ("not_found" otherwise), caller must be authorized for the student ("forbidden" otherwise), session must have status "scheduled" and be at least 12 hours in the future, new_datetime must be at least 12 hours in the future, different from the current time, outside the winter break (30 Dec to 3 Jan IST), and within the student’s limit of 3 reschedules per month. Returns "needs_clarification" if only a date without time is supplied, or "invalid_request" for policy/format violations.',
      schema: rescheduleSessionArgsSchema,
      handler: rescheduleSessionHandler,
    },
  ],
  [
    'escalate_to_coach',
    {
      name: 'escalate_to_coach',
      description:
        'Create an escalation task for an authorized student’s assigned coach and record it in the action log (does not send external notifications). Use this when a user requests changes or support requiring coach intervention (e.g., "mentor_change", "programme_pause", "schedule_conflict", "wellbeing", "billing", "other"). Requires student_id, reason, and a clear factual summary. Returns "forbidden" if caller is not authorized for student_id, or "not_found" if the student does not exist.',
      schema: escalateToCoachArgsSchema,
      handler: escalateToCoachHandler,
    },
  ],
  [
    'log_feedback',
    {
      name: 'log_feedback',
      description:
        'Record qualitative feedback or a complaint for an authorized student in the action log. Requires student_id and non-empty feedback text. Returns "forbidden" if caller is not authorized for student_id, "not_found" if student_id does not exist, or "invalid_request" if text is empty or invalid.',
      schema: logFeedbackArgsSchema,
      handler: logFeedbackHandler,
    },
  ],
]);

export function getToolDefinitions() {
  return [...TOOL_REGISTRY.values()].map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: zodToInputJsonSchema(tool.schema),
  }));
}
