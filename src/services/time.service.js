import { AppError, ERROR_CODES } from '../utils/errors.js';

export const IST_OFFSET = '+05:30';
export const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
export const MS_PER_HOUR = 60 * 60 * 1000;

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LEGACY_DMY_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const ISO_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?$/;

function assertValidCalendarDate(year, month, day, raw) {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, `Invalid calendar date: "${raw}".`);
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, `Invalid calendar date: "${raw}".`);
  }
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Parse a strict YYYY-MM-DD date string.
 * @returns {{ year: number, month: number, day: number, isoDate: string }}
 */
export function parseStrictDateOnly(value) {
  if (typeof value !== 'string') {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, 'Date must be a YYYY-MM-DD string.');
  }
  const trimmed = value.trim();
  const match = DATE_ONLY_RE.exec(trimmed);
  if (!match) {
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      `Invalid date format "${value}". Expected YYYY-MM-DD.`
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  assertValidCalendarDate(year, month, day, value);
  return {
    year,
    month,
    day,
    isoDate: `${match[1]}-${match[2]}-${match[3]}`,
  };
}

/**
 * Parse progress_logs.json dates supporting both YYYY-MM-DD and legacy DD/MM/YYYY.
 * @returns {string} Canonical YYYY-MM-DD
 */
export function normalizeLegacyDate(value) {
  if (typeof value !== 'string') {
    throw new Error(`Invalid legacy date value: ${value}`);
  }
  const trimmed = value.trim();
  if (DATE_ONLY_RE.test(trimmed)) {
    return parseStrictDateOnly(trimmed).isoDate;
  }
  const dmy = LEGACY_DMY_RE.exec(trimmed);
  if (dmy) {
    const isoCandidate = `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    return parseStrictDateOnly(isoCandidate).isoDate;
  }
  throw new Error(`Unrecognized date format in dataset: "${value}"`);
}

/**
 * Parse an ISO-8601 datetime string into UTC epoch milliseconds and canonical IST representation.
 * If timezone offset is omitted, defaults to Asia/Kolkata (+05:30).
 * Rejects date-only inputs with needs_clarification when allowDateOnly is false.
 */
export function parseIsoDateTime(value, { requireTime = true } = {}) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, 'Datetime must be a non-empty ISO-8601 string.');
  }
  const trimmed = value.trim();

  if (DATE_ONLY_RE.test(trimmed)) {
    if (requireTime) {
      throw new AppError(
        ERROR_CODES.NEEDS_CLARIFICATION,
        `Datetime "${value}" is missing a time of day. Please provide a full ISO-8601 datetime (e.g., ${trimmed}T17:30:00+05:30).`
      );
    }
  }

  const match = ISO_DATETIME_RE.exec(trimmed);
  if (!match) {
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      `Invalid ISO-8601 datetime "${value}". Expected format like YYYY-MM-DDTHH:mm:ss+05:30.`
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  const msPart = match[7] ? Number(match[7].padEnd(3, '0')) : 0;
  const tz = match[8] ?? IST_OFFSET;

  assertValidCalendarDate(year, month, day, value);

  if (hour > 23 || minute > 59 || second > 59) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, `Invalid time component in "${value}".`);
  }

  let offsetMs = 0;
  if (tz !== 'Z') {
    const sign = tz[0] === '+' ? 1 : -1;
    const [tzH, tzM] = tz.slice(1).split(':').map(Number);
    if (tzH > 23 || tzM > 59) {
      throw new AppError(ERROR_CODES.INVALID_REQUEST, `Invalid timezone offset in "${value}".`);
    }
    offsetMs = sign * (tzH * 60 + tzM) * 60 * 1000;
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, msPart) - offsetMs;
  const istParts = getIstDateParts(utcMs);

  return {
    ms: utcMs,
    hasExplicitOffset: Boolean(match[8]),
    istIso: toIstIsoString(utcMs),
    istDate: istParts.isoDate,
    istYearMonth: istParts.yearMonth,
  };
}

/**
 * Convert UTC epoch ms to Asia/Kolkata (+05:30) calendar parts.
 */
export function getIstDateParts(utcMs) {
  const istDate = new Date(utcMs + IST_OFFSET_MS);
  const year = istDate.getUTCFullYear();
  const month = istDate.getUTCMonth() + 1;
  const day = istDate.getUTCDate();
  const hour = istDate.getUTCHours();
  const minute = istDate.getUTCMinutes();
  const second = istDate.getUTCSeconds();
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    isoDate: `${year}-${pad2(month)}-${pad2(day)}`,
    yearMonth: `${year}-${pad2(month)}`,
  };
}

/**
 * Format UTC epoch ms as an ISO-8601 string in +05:30.
 */
export function toIstIsoString(utcMs) {
  const p = getIstDateParts(utcMs);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}${IST_OFFSET}`;
}

/**
 * Check if a UTC instant falls within Alcovia's winter break (Dec 30 - Jan 3 inclusive in IST).
 */
export function isWinterBreakIst(utcMs) {
  const { month, day } = getIstDateParts(utcMs);
  return (month === 12 && day >= 30) || (month === 1 && day <= 3);
}

/**
 * Difference in hours (toMs - fromMs).
 */
export function hoursBetween(fromMs, toMs) {
  return (toMs - fromMs) / MS_PER_HOUR;
}
