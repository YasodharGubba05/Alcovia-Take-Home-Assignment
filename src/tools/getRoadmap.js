import { assertCanAccessStudent } from '../services/authorization.service.js';
import { getStore } from '../services/data.service.js';
import { AppError, ERROR_CODES } from '../utils/errors.js';

export async function getRoadmapHandler({ caller, args }) {
  const student = assertCanAccessStudent(caller, args.student_id);
  const store = getStore();
  const roadmap = store.roadmapsByStudentId.get(student.student_id);

  if (!roadmap) {
    throw new AppError(
      ERROR_CODES.NOT_FOUND,
      `No roadmap found for student "${student.student_id}".`
    );
  }

  return {
    student_id: roadmap.student_id,
    updated_at: roadmap.updated_at,
    goals: structuredClone(roadmap.goals),
  };
}
