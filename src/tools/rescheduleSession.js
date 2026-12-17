import { appendActionLog, withActionLock } from '../services/actionLog.service.js';
import { assertCanAccessStudent } from '../services/authorization.service.js';
import {
  getMonthlyRescheduleCount,
  getStore,
  incrementMonthlyRescheduleCount,
} from '../services/data.service.js';
import {
  getIstDateParts,
  hoursBetween,
  isWinterBreakIst,
  parseIsoDateTime,
} from '../services/time.service.js';
import { AppError, ERROR_CODES } from '../utils/errors.js';
import { formatPublicSession } from './listSessions.js';

const MIN_NOTICE_HOURS = 12;
const MAX_RESCHEDULES_PER_MONTH = 3;

export async function rescheduleSessionHandler({ caller, args }) {
  return withActionLock(async () => {
    const store = getStore();
    const session = store.sessionsById.get(args.session_id);

    if (!session) {
      throw new AppError(
        ERROR_CODES.NOT_FOUND,
        `Session "${args.session_id}" was not found.`
      );
    }

    const student = assertCanAccessStudent(caller, session.student_id);
    const newDt = parseIsoDateTime(args.new_datetime, { requireTime: true });
    const nowMs = store.meta.nowMs;

    if (session.status !== 'scheduled') {
      throw new AppError(
        ERROR_CODES.INVALID_REQUEST,
        `Session "${session.session_id}" has status "${session.status}" and cannot be rescheduled.`
      );
    }

    if (session.startMs < nowMs) {
      throw new AppError(
        ERROR_CODES.INVALID_REQUEST,
        `Session "${session.session_id}" is already in the past and cannot be rescheduled.`
      );
    }

    if (hoursBetween(nowMs, session.startMs) < MIN_NOTICE_HOURS) {
      throw new AppError(
        ERROR_CODES.INVALID_REQUEST,
        `Session "${session.session_id}" starts in less than ${MIN_NOTICE_HOURS} hours and cannot be rescheduled.`
      );
    }

    if (newDt.ms <= nowMs) {
      throw new AppError(
        ERROR_CODES.INVALID_REQUEST,
        `New datetime "${args.new_datetime}" must be in the future.`
      );
    }

    if (hoursBetween(nowMs, newDt.ms) < MIN_NOTICE_HOURS) {
      throw new AppError(
        ERROR_CODES.INVALID_REQUEST,
        `New datetime "${args.new_datetime}" must be at least ${MIN_NOTICE_HOURS} hours from now.`
      );
    }

    if (newDt.ms === session.startMs) {
      throw new AppError(
        ERROR_CODES.INVALID_REQUEST,
        'New datetime must be different from the current session start time.'
      );
    }

    if (isWinterBreakIst(newDt.ms)) {
      throw new AppError(
        ERROR_CODES.INVALID_REQUEST,
        `Cannot reschedule to "${newDt.istIso}" because no sessions are held during the winter break (30 December to 3 January).`
      );
    }

    const currentYearMonth = getIstDateParts(nowMs).yearMonth;
    if (getMonthlyRescheduleCount(student.student_id, currentYearMonth) >= MAX_RESCHEDULES_PER_MONTH) {
      throw new AppError(
        ERROR_CODES.INVALID_REQUEST,
        `Student "${student.student_id}" has already reached the maximum of ${MAX_RESCHEDULES_PER_MONTH} rescheduled sessions this month.`
      );
    }

    const updatedSession = {
      ...session,
      start: newDt.istIso,
      startMs: newDt.ms,
    };

    await appendActionLog({
      timestamp: store.meta.now,
      tool: 'reschedule_session',
      caller_id: caller.callerId,
      role: caller.role,
      student_id: student.student_id,
      args: {
        session_id: session.session_id,
        new_datetime: newDt.istIso,
      },
      previous_start: session.start,
      result: {
        session: formatPublicSession(updatedSession),
      },
    });

    session.start = updatedSession.start;
    session.startMs = updatedSession.startMs;
    incrementMonthlyRescheduleCount(student.student_id, currentYearMonth);

    return {
      session: formatPublicSession(session),
    };
  });
}
