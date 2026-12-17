import { getAuthorizedStudents } from '../services/authorization.service.js';

export async function listStudentsHandler({ caller, args }) {
  const authorized = getAuthorizedStudents(caller);
  const nameFilter = args.name ? args.name.trim().toLowerCase() : null;

  const matched = nameFilter
    ? authorized.filter((s) => s.name.trim().toLowerCase().includes(nameFilter))
    : authorized;

  matched.sort((a, b) => a.student_id.localeCompare(b.student_id));

  return {
    students: matched.map((s) => ({
      student_id: s.student_id,
      name: s.name,
      grade: s.grade,
      coach_id: s.coach_id,
      status: s.status,
    })),
  };
}
