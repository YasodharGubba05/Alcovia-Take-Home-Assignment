import { assertCanAccessStudent } from '../services/authorization.service.js';
import { getStore } from '../services/data.service.js';
import { parseStrictDateOnly } from '../services/time.service.js';
import { AppError, ERROR_CODES } from '../utils/errors.js';

export async function getProgressHandler({ caller, args }) {
  const student = assertCanAccessStudent(caller, args.student_id);
  const store = getStore();

  const fromIso = args.from ? parseStrictDateOnly(args.from).isoDate : null;
  const toIso = args.to ? parseStrictDateOnly(args.to).isoDate : null;

  if (fromIso && toIso && fromIso > toIso) {
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      `"from" date (${fromIso}) must not be after "to" date (${toIso}).`
    );
  }

  const entries = store.progressLogs.filter((entry) => {
    if (entry.student_id !== student.student_id) return false;
    if (fromIso && entry.date < fromIso) return false;
    if (toIso && entry.date > toIso) return false;
    return true;
  });

  entries.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.log_id.localeCompare(b.log_id);
  });

  return {
    entries: entries.map((e) => ({
      log_id: e.log_id,
      student_id: e.student_id,
      date: e.date,
      text: e.text,
    })),
  };
}
