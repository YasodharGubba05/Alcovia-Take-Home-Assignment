import { appendActionLog, withActionLock } from '../services/actionLog.service.js';
import { assertCanAccessStudent } from '../services/authorization.service.js';
import { getStore, nextFeedbackId } from '../services/data.service.js';

export async function logFeedbackHandler({ caller, args }) {
  return withActionLock(async () => {
    const student = assertCanAccessStudent(caller, args.student_id);
    const store = getStore();

    const feedbackId = `FB-${String(store.counters.feedback + 1).padStart(4, '0')}`;
    const feedback = {
      feedback_id: feedbackId,
      student_id: student.student_id,
    };

    await appendActionLog({
      timestamp: store.meta.now,
      tool: 'log_feedback',
      caller_id: caller.callerId,
      role: caller.role,
      student_id: student.student_id,
      args: {
        student_id: student.student_id,
        text: args.text,
      },
      result: { feedback },
    });

    nextFeedbackId();
    return { feedback };
  });
}
