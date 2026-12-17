import { appendActionLog, withActionLock } from '../services/actionLog.service.js';
import { assertCanAccessStudent } from '../services/authorization.service.js';
import { getStore, nextTaskId } from '../services/data.service.js';
import { AppError, ERROR_CODES } from '../utils/errors.js';

export async function escalateToCoachHandler({ caller, args }) {
  return withActionLock(async () => {
    const student = assertCanAccessStudent(caller, args.student_id);
    const store = getStore();
    const coach = store.coachesById.get(student.coach_id);

    if (!coach) {
      throw new AppError(
        ERROR_CODES.NOT_FOUND,
        `Assigned coach "${student.coach_id}" for student "${student.student_id}" was not found.`
      );
    }

    const taskId = `T-${String(store.counters.task + 1).padStart(4, '0')}`;
    const task = {
      task_id: taskId,
      student_id: student.student_id,
      coach_id: coach.coach_id,
      reason: args.reason,
    };

    await appendActionLog({
      timestamp: store.meta.now,
      tool: 'escalate_to_coach',
      caller_id: caller.callerId,
      role: caller.role,
      student_id: student.student_id,
      args: {
        student_id: student.student_id,
        reason: args.reason,
        summary: args.summary,
      },
      result: { task },
    });

    nextTaskId();
    return { task };
  });
}
