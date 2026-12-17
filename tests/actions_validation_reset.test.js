import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOG_PATH = path.resolve(__dirname, '../actions_log.jsonl');

function readLogLines() {
  if (!fs.existsSync(LOG_PATH)) return [];
  const raw = fs.readFileSync(LOG_PATH, 'utf8').trim();
  if (!raw) return [];
  return raw.split('\n').map((line) => JSON.parse(line));
}

describe('Tool discovery, input validation, actions, persistence, and reset', () => {
  beforeEach(async () => {
    await request(app).post('/reset');
  });

  it('exposes all 8 tools with descriptions and strict JSON schemas on GET /tools', async () => {
    const res = await request(app).get('/tools');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    const tools = res.body.data.tools;
    expect(tools).toHaveLength(8);
    expect(tools.map((t) => t.name)).toEqual([
      'list_students',
      'get_roadmap',
      'list_sessions',
      'get_progress',
      'search_faqs',
      'reschedule_session',
      'escalate_to_coach',
      'log_feedback',
    ]);
    for (const tool of tools) {
      expect(typeof tool.description).toBe('string');
      expect(tool.description.length).toBeGreaterThan(40);
      expect(tool.input_schema.type).toBe('object');
      expect(tool.input_schema.additionalProperties).toBe(false);
    }
  });

  it('rejects unknown tools, malformed JSON, invalid envelopes, and bad arguments', async () => {
    const unknownTool = await request(app)
      .post('/tools/delete_student')
      .send({ caller_id: 'C01', role: 'coach', args: {} });
    expect(unknownTool.status).toBe(404);
    expect(unknownTool.body.error.code).toBe('not_found');

    const malformedJson = await request(app)
      .post('/tools/list_students')
      .set('Content-Type', 'application/json')
      .send('{"caller_id": "P001", broken}');
    expect(malformedJson.status).toBe(400);
    expect(malformedJson.body.error.code).toBe('invalid_request');

    const invalidCases = [
      { tool: 'list_students', body: { caller_id: '', role: 'parent', args: {} } },
      { tool: 'list_students', body: { caller_id: 'P001', role: 'admin', args: {} } },
      { tool: 'list_students', body: { caller_id: 'P001', role: 'parent', args: { extra: 1 } } },
      { tool: 'get_roadmap', body: { caller_id: 'ST001', role: 'teen', args: {} } },
      {
        tool: 'list_sessions',
        body: { caller_id: 'ST001', role: 'teen', args: { student_id: 'ST001', status: 'cancelled' } },
      },
      {
        tool: 'get_progress',
        body: {
          caller_id: 'ST001',
          role: 'teen',
          args: { student_id: 'ST001', from: '2026-02-30' },
        },
      },
      {
        tool: 'get_progress',
        body: {
          caller_id: 'ST001',
          role: 'teen',
          args: { student_id: 'ST001', from: '2026-12-10', to: '2026-12-01' },
        },
      },
      {
        tool: 'search_faqs',
        body: { caller_id: 'ST001', role: 'teen', args: { query: '   ' } },
      },
      {
        tool: 'log_feedback',
        body: { caller_id: 'ST001', role: 'teen', args: { student_id: 'ST001', text: '   ' } },
      },
    ];

    for (const c of invalidCases) {
      const res = await request(app).post(`/tools/${c.tool}`).send(c.body);
      expect(res.status).toBe(400);
      expect(res.body.ok).toBe(false);
      expect(res.body.error.code).toBe('invalid_request');
    }
  });

  it('enforces reschedule_session rules and returns needs_clarification for date-only inputs', async () => {
    // Date-only -> needs_clarification
    const dateOnly = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2026-12-24' },
      });
    expect(dateOnly.status).toBe(400);
    expect(dateOnly.body.error.code).toBe('needs_clarification');

    // Past stale session S006
    const pastStale = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST002',
        role: 'teen',
        args: { session_id: 'S006', new_datetime: '2026-12-27T17:00:00+05:30' },
      });
    expect(pastStale.status).toBe(400);
    expect(pastStale.body.error.code).toBe('invalid_request');

    // Cancelled session S009
    const cancelled = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST004',
        role: 'teen',
        args: { session_id: 'S009', new_datetime: '2026-12-27T17:00:00+05:30' },
      });
    expect(cancelled.status).toBe(400);
    expect(cancelled.body.error.code).toBe('invalid_request');

    // < 12 hours notice S007 (+1.5h from meta.now)
    const shortNotice = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST007',
        role: 'teen',
        args: { session_id: 'S007', new_datetime: '2026-12-27T17:00:00+05:30' },
      });
    expect(shortNotice.status).toBe(400);
    expect(shortNotice.body.error.code).toBe('invalid_request');

    // Winter break Dec 30 - Jan 3 (including UTC timestamp crossing midnight into Dec 30 IST)
    const winterBreak = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2026-12-29T20:00:00Z' },
      });
    expect(winterBreak.status).toBe(400);
    expect(winterBreak.body.error.code).toBe('invalid_request');

    // Non-existent session
    const missing = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S999', new_datetime: '2026-12-27T17:00:00+05:30' },
      });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('not_found');

    // None of the failed calls should have written to actions_log.jsonl
    expect(readLogLines()).toHaveLength(0);
  });

  it('persists reschedules, enforces 3-per-month cap under concurrency, and resets cleanly', async () => {
    // ST006 has 3 upcoming sessions: S003, S004, S036.
    // Fire 4 concurrent reschedules; exactly 3 must succeed and 1 must hit the 3/month limit.
    const calls = [
      request(app).post('/tools/reschedule_session').send({
        caller_id: 'P004',
        role: 'parent',
        args: { session_id: 'S003', new_datetime: '2026-12-24T15:00:00+05:30' },
      }),
      request(app).post('/tools/reschedule_session').send({
        caller_id: 'P004',
        role: 'parent',
        args: { session_id: 'S004', new_datetime: '2026-12-25T15:00:00+05:30' },
      }),
      request(app).post('/tools/reschedule_session').send({
        caller_id: 'P004',
        role: 'parent',
        args: { session_id: 'S036', new_datetime: '2026-12-28T15:00:00+05:30' },
      }),
      request(app).post('/tools/reschedule_session').send({
        caller_id: 'P004',
        role: 'parent',
        args: { session_id: 'S003', new_datetime: '2026-12-27T15:00:00+05:30' },
      }),
    ];

    const responses = await Promise.all(calls);
    const successes = responses.filter((r) => r.status === 200);
    const failures = responses.filter((r) => r.status === 400);
    expect(successes).toHaveLength(3);
    expect(failures).toHaveLength(1);
    expect(failures[0].body.error.code).toBe('invalid_request');

    // Verify changes reflected in subsequent list_sessions
    const listAfter = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P004', role: 'parent', args: { student_id: 'ST006', status: 'upcoming' } });
    const s003After = listAfter.body.data.sessions.find((s) => s.session_id === 'S003');
    expect(s003After.start).toBe('2026-12-24T15:00:00+05:30');

    // Verify action log contains 3 valid JSONL entries
    const logs = readLogLines();
    expect(logs).toHaveLength(3);

    // Reset restores original start time and clears action log
    const resetRes1 = await request(app).post('/reset');
    expect(resetRes1.status).toBe(200);
    const resetRes2 = await request(app).post('/reset');
    expect(resetRes2.status).toBe(200);

    expect(readLogLines()).toHaveLength(0);

    const listReset = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P004', role: 'parent', args: { student_id: 'ST006', status: 'upcoming' } });
    const s003Reset = listReset.body.data.sessions.find((s) => s.session_id === 'S003');
    expect(s003Reset.start).toBe('2026-12-23T17:00:00+05:30');
  });

  it('persists escalate_to_coach and log_feedback sequentially and resets counters cleanly', async () => {
    const esc1 = await request(app)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P009',
        role: 'parent',
        args: {
          student_id: 'ST009',
          reason: 'mentor_change',
          summary: 'Time clash with football practice.',
        },
      });
    expect(esc1.status).toBe(200);
    expect(esc1.body.data.task).toEqual({
      task_id: 'T-0001',
      student_id: 'ST009',
      coach_id: 'C02',
      reason: 'mentor_change',
    });

    const fb1 = await request(app)
      .post('/tools/log_feedback')
      .send({
        caller_id: 'ST010',
        role: 'teen',
        args: { student_id: 'ST010', text: 'Workshop pace was fast.' },
      });
    expect(fb1.status).toBe(200);
    expect(fb1.body.data.feedback).toEqual({
      feedback_id: 'FB-0001',
      student_id: 'ST010',
    });

    const logs = readLogLines();
    expect(logs).toHaveLength(2);
    expect(logs[0].tool).toBe('escalate_to_coach');
    expect(logs[0].timestamp).toBe('2026-12-21T10:00:00+05:30');
    expect(logs[1].tool).toBe('log_feedback');

    await request(app).post('/reset');
    const escAfterReset = await request(app)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P009',
        role: 'parent',
        args: {
          student_id: 'ST009',
          reason: 'schedule_conflict',
          summary: 'Need evening slot.',
        },
      });
    expect(escAfterReset.body.data.task.task_id).toBe('T-0001');
  });

  it('handles reschedule boundaries (completed, past/short-notice/same target, offset-free IST, Jan 4 post-break)', async () => {
    const completedRes = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S013', new_datetime: '2026-12-27T17:00:00+05:30' },
      });
    expect(completedRes.status).toBe(400);
    expect(completedRes.body.error.code).toBe('invalid_request');

    const pastTarget = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2026-12-20T10:00:00+05:30' },
      });
    expect(pastTarget.status).toBe(400);

    const shortTarget = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2026-12-21T16:00:00+05:30' },
      });
    expect(shortTarget.status).toBe(400);

    const sameTarget = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2026-12-22T18:00:00+05:30' },
      });
    expect(sameTarget.status).toBe(400);

    const jan3Break = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2027-01-03T18:00:00+05:30' },
      });
    expect(jan3Break.status).toBe(400);

    // Offset-free datetime defaults to Asia/Kolkata (+05:30) and Jan 4 is allowed
    const validNaive = await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { session_id: 'S001', new_datetime: '2027-01-04T18:00:00' },
      });
    expect(validNaive.status).toBe(200);
    expect(validNaive.body.data.session.start).toBe('2027-01-04T18:00:00+05:30');
  });

  it('replays actions_log.jsonl across an application restart', async () => {
    await request(app)
      .post('/tools/reschedule_session')
      .send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
      });
    await request(app)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P009',
        role: 'parent',
        args: { student_id: 'ST009', reason: 'mentor_change', summary: 'Evening preferred.' },
      });
    await request(app)
      .post('/tools/log_feedback')
      .send({
        caller_id: 'ST010',
        role: 'teen',
        args: { student_id: 'ST010', text: 'Great session!' },
      });

    // Simulate process restart by clearing module cache and re-importing app
    vi.resetModules();
    const { default: restartedApp } = await import('../src/app.js');

    const sessionsRes = await request(restartedApp)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P014', role: 'parent', args: { student_id: 'ST014', status: 'upcoming' } });
    expect(sessionsRes.status).toBe(200);
    const s005 = sessionsRes.body.data.sessions.find((s) => s.session_id === 'S005');
    expect(s005.start).toBe('2026-12-28T17:30:00+05:30');

    const nextEsc = await request(restartedApp)
      .post('/tools/escalate_to_coach')
      .send({
        caller_id: 'P009',
        role: 'parent',
        args: { student_id: 'ST009', reason: 'other', summary: 'Follow up.' },
      });
    expect(nextEsc.status).toBe(200);
    expect(nextEsc.body.data.task.task_id).toBe('T-0002');

    const nextFb = await request(restartedApp)
      .post('/tools/log_feedback')
      .send({
        caller_id: 'ST010',
        role: 'teen',
        args: { student_id: 'ST010', text: 'Second note.' },
      });
    expect(nextFb.status).toBe(200);
    expect(nextFb.body.data.feedback.feedback_id).toBe('FB-0002');

    await request(restartedApp).post('/reset');
  });
});
