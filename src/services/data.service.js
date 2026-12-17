import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getIstDateParts, normalizeLegacyDate, parseIsoDateTime } from './time.service.js';
import { clearActionLog, readActionLog, withActionLock } from './actionLog.service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../data');

function readJsonSync(filename) {
  const fullPath = path.join(DATA_DIR, filename);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

function buildInitialState() {
  const metaRaw = readJsonSync('meta.json');
  const nowParsed = parseIsoDateTime(metaRaw.now);
  const meta = {
    now: metaRaw.now,
    nowMs: nowParsed.ms,
    timezone: metaRaw.timezone,
  };

  const studentsRaw = readJsonSync('students.json');
  const parentsRaw = readJsonSync('parents.json');
  const coachesRaw = readJsonSync('coaches.json');
  const roadmapsRaw = readJsonSync('roadmaps.json');
  const sessionsRaw = readJsonSync('sessions.json');
  const progressRaw = readJsonSync('progress_logs.json');
  const faqsRaw = readJsonSync('faqs.json');

  const studentsById = new Map();
  for (const s of studentsRaw) {
    studentsById.set(s.student_id, structuredClone(s));
  }

  const parentsById = new Map();
  for (const p of parentsRaw) {
    parentsById.set(p.parent_id, structuredClone(p));
  }

  const coachesById = new Map();
  for (const c of coachesRaw) {
    coachesById.set(c.coach_id, structuredClone(c));
  }

  const roadmapsByStudentId = new Map();
  for (const r of roadmapsRaw) {
    roadmapsByStudentId.set(r.student_id, structuredClone(r));
  }

  // Deduplicate sessions by session_id (dataset contains duplicate S057)
  const sessionsById = new Map();
  for (const s of sessionsRaw) {
    if (!sessionsById.has(s.session_id)) {
      const startParsed = parseIsoDateTime(s.start);
      sessionsById.set(s.session_id, {
        ...structuredClone(s),
        startMs: startParsed.ms,
      });
    }
  }

  // Normalize progress logs (legacy DD/MM/YYYY dates and lowercase student_id st003)
  const progressLogs = progressRaw.map((entry) => ({
    ...structuredClone(entry),
    student_id: entry.student_id.trim().toUpperCase(),
    date: normalizeLegacyDate(entry.date),
  }));

  const faqs = faqsRaw.map((f) => structuredClone(f));

  return {
    meta,
    studentsById,
    parentsById,
    coachesById,
    roadmapsByStudentId,
    sessionsById,
    progressLogs,
    faqs,
    rescheduleCounts: new Map(), // key: `${student_id}:${YYYY-MM}` -> count
    counters: {
      task: 0,
      feedback: 0,
    },
  };
}

let state = buildInitialState();
let initPromise = null;

function applyActionEntry(entry) {
  if (!entry || typeof entry !== 'object') return;
  if (entry.tool === 'reschedule_session') {
    const sessionId = entry.args?.session_id;
    const newDatetime = entry.args?.new_datetime;
    const session = state.sessionsById.get(sessionId);
    if (session && typeof newDatetime === 'string') {
      const parsed = parseIsoDateTime(newDatetime);
      session.start = parsed.istIso;
      session.startMs = parsed.ms;
      const actionTimeMs =
        typeof entry.timestamp === 'string'
          ? parseIsoDateTime(entry.timestamp).ms
          : state.meta.nowMs;
      const monthKey = `${session.student_id}:${getIstDateParts(actionTimeMs).yearMonth}`;
      state.rescheduleCounts.set(monthKey, (state.rescheduleCounts.get(monthKey) ?? 0) + 1);
    }
  } else if (entry.tool === 'escalate_to_coach') {
    state.counters.task += 1;
  } else if (entry.tool === 'log_feedback') {
    state.counters.feedback += 1;
  }
}

/**
 * Replay any persisted actions_log.jsonl entries once on startup.
 */
export async function ensureInitialized() {
  if (!initPromise) {
    initPromise = (async () => {
      const entries = await readActionLog();
      for (const entry of entries) {
        applyActionEntry(entry);
      }
    })();
  }
  return initPromise;
}

/**
 * Restore original dataset from data/*.json and clear actions_log.jsonl.
 */
export async function resetStore() {
  return withActionLock(async () => {
    state = buildInitialState();
    await clearActionLog();
    initPromise = Promise.resolve();
  });
}

export function getStore() {
  return state;
}

export function nextTaskId() {
  state.counters.task += 1;
  return `T-${String(state.counters.task).padStart(4, '0')}`;
}

export function nextFeedbackId() {
  state.counters.feedback += 1;
  return `FB-${String(state.counters.feedback).padStart(4, '0')}`;
}

export function getMonthlyRescheduleCount(studentId, yearMonth) {
  return state.rescheduleCounts.get(`${studentId}:${yearMonth}`) ?? 0;
}

export function incrementMonthlyRescheduleCount(studentId, yearMonth) {
  const key = `${studentId}:${yearMonth}`;
  state.rescheduleCounts.set(key, (state.rescheduleCounts.get(key) ?? 0) + 1);
}
