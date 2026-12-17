import { AppError, ERROR_CODES } from '../utils/errors.js';
import { getStore } from './data.service.js';

export const ROLES = Object.freeze({
  TEEN: 'teen',
  PARENT: 'parent',
  COACH: 'coach',
});

/**
 * Verify that caller_id exists for the declared role.
 * Never reveals whether an ID belongs to a different role.
 */
export function authenticateCaller(callerId, role) {
  const store = getStore();

  if (role === ROLES.TEEN) {
    const student = store.studentsById.get(callerId);
    if (!student) {
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'Caller identity could not be verified for role "teen".'
      );
    }
    return { callerId, role, entity: student };
  }

  if (role === ROLES.PARENT) {
    const parent = store.parentsById.get(callerId);
    if (!parent) {
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'Caller identity could not be verified for role "parent".'
      );
    }
    return { callerId, role, entity: parent };
  }

  if (role === ROLES.COACH) {
    const coach = store.coachesById.get(callerId);
    if (!coach) {
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'Caller identity could not be verified for role "coach".'
      );
    }
    return { callerId, role, entity: coach };
  }

  throw new AppError(ERROR_CODES.INVALID_REQUEST, `Unsupported role "${role}".`);
}

/**
 * Check whether an authenticated caller has access to a given student record.
 */
export function canAccessStudent(caller, student) {
  if (!student) return false;

  if (caller.role === ROLES.TEEN) {
    return caller.callerId === student.student_id;
  }

  if (caller.role === ROLES.PARENT) {
    return (
      Array.isArray(caller.entity.student_ids) &&
      caller.entity.student_ids.includes(student.student_id) &&
      Array.isArray(student.parent_ids) &&
      student.parent_ids.includes(caller.callerId)
    );
  }

  if (caller.role === ROLES.COACH) {
    return (
      Array.isArray(caller.entity.student_ids) &&
      caller.entity.student_ids.includes(student.student_id) &&
      student.coach_id === caller.callerId
    );
  }

  return false;
}

/**
 * Return all student records the authenticated caller is authorized to access.
 */
export function getAuthorizedStudents(caller) {
  const store = getStore();
  const authorized = [];
  for (const student of store.studentsById.values()) {
    if (canAccessStudent(caller, student)) {
      authorized.push(student);
    }
  }
  return authorized;
}

/**
 * Look up a student by ID and enforce caller authorization.
 * Returns the student if found and authorized; throws not_found or forbidden otherwise.
 */
export function assertCanAccessStudent(caller, studentId) {
  const store = getStore();
  const student = store.studentsById.get(studentId);
  if (!student) {
    throw new AppError(ERROR_CODES.NOT_FOUND, `Student "${studentId}" was not found.`);
  }
  if (!canAccessStudent(caller, student)) {
    throw new AppError(
      ERROR_CODES.FORBIDDEN,
      `Caller "${caller.callerId}" (${caller.role}) is not authorized to access student "${studentId}".`
    );
  }
  return student;
}

/**
 * Filter FAQs by caller role audience visibility.
 * Teens and parents can only read "all" audience FAQs; coaches can also read "internal" FAQs.
 */
export function filterFaqsForRole(faqs, role) {
  if (role === ROLES.COACH) {
    return faqs.filter((faq) => faq.audience === 'all' || faq.audience === 'internal');
  }
  return faqs.filter((faq) => faq.audience === 'all');
}
