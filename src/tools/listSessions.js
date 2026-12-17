import { assertCanAccessStudent } from '../services/authorization.service.js';
import { getStore } from '../services/data.service.js';

export function formatPublicSession(session) {
  return {
    session_id: session.session_id,
    student_id: session.student_id,
    type: session.type,
    mentor_name: session.mentor_name,
    start: session.start,
    duration_min: session.duration_min,
    status: session.status,
    summary: session.summary_for_family || null,
  };
}

export async function listSessionsHandler({ caller, args }) {
  const student = assertCanAccessStudent(caller, args.student_id);
  const store = getStore();
  const nowMs = store.meta.nowMs;

  const studentSessions = [];
  for (const session of store.sessionsById.values()) {
    if (session.student_id !== student.student_id) continue;

    if (args.status === 'upcoming') {
      if (session.startMs >= nowMs && session.status === 'scheduled') {
        studentSessions.push(session);
      }
    } else if (args.status === 'past') {
      if (session.startMs < nowMs) {
        studentSessions.push(session);
      }
    } else {
      studentSessions.push(session);
    }
  }

  studentSessions.sort((a, b) => {
    if (a.startMs !== b.startMs) return a.startMs - b.startMs;
    return a.session_id.localeCompare(b.session_id);
  });

  return {
    sessions: studentSessions.map(formatPublicSession),
  };
}
