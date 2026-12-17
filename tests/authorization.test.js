import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/app.js';

describe('Authorization and privacy enforcement', () => {
  beforeEach(async () => {
    await request(app).post('/reset');
  });

  describe('Caller identity and role verification', () => {
    it('rejects unknown caller_id and cross-role identity spoofing with forbidden', async () => {
      const spoofedCases = [
        { caller_id: 'P001', role: 'teen', args: { student_id: 'ST001' } },
        { caller_id: 'ST001', role: 'parent', args: { student_id: 'ST001' } },
        { caller_id: 'ST001', role: 'coach', args: { student_id: 'ST001' } },
        { caller_id: 'C01', role: 'parent', args: { student_id: 'ST001' } },
        { caller_id: 'ST999', role: 'teen', args: { student_id: 'ST001' } },
        { caller_id: 'P999', role: 'parent', args: { student_id: 'ST001' } },
        { caller_id: 'C99', role: 'coach', args: { student_id: 'ST001' } },
      ];

      for (const body of spoofedCases) {
        const res = await request(app).post('/tools/get_roadmap').send(body);
        expect(res.status).toBe(403);
        expect(res.body.ok).toBe(false);
        expect(res.body.error.code).toBe('forbidden');
      }
    });
  });

  describe('list_students scoping and field minimization', () => {
    it('scopes teen to self only', async () => {
      const res = await request(app)
        .post('/tools/list_students')
        .send({ caller_id: 'ST001', role: 'teen', args: {} });

      expect(res.status).toBe(200);
      expect(res.body.data.students).toHaveLength(1);
      expect(res.body.data.students[0].student_id).toBe('ST001');
      expect(res.body.data.students[0]).not.toHaveProperty('phone');
      expect(res.body.data.students[0]).not.toHaveProperty('parent_ids');
    });

    it('scopes parent to linked children only (including multi-child parent P004)', async () => {
      const res = await request(app)
        .post('/tools/list_students')
        .send({ caller_id: 'P004', role: 'parent', args: {} });

      expect(res.status).toBe(200);
      expect(res.body.data.students.map((s) => s.student_id)).toEqual(['ST005', 'ST006']);
    });

    it('does not leak unauthorized students through name filter', async () => {
      const res = await request(app)
        .post('/tools/list_students')
        .send({ caller_id: 'P001', role: 'parent', args: { name: 'Aarav' } });

      expect(res.status).toBe(200);
      expect(res.body.data.students).toEqual([]);
    });

    it('scopes coach to assigned students only', async () => {
      const res = await request(app)
        .post('/tools/list_students')
        .send({ caller_id: 'C01', role: 'coach', args: {} });

      expect(res.status).toBe(200);
      expect(res.body.data.students.map((s) => s.student_id)).toEqual([
        'ST001',
        'ST002',
        'ST005',
        'ST008',
        'ST012',
      ]);
    });
  });

  describe('Cross-student IDOR blocking across all tools', () => {
    const unauthorizedAttempts = [
      {
        label: 'teen accessing another teen roadmap',
        tool: 'get_roadmap',
        body: { caller_id: 'ST001', role: 'teen', args: { student_id: 'ST002' } },
      },
      {
        label: 'teen accessing another teen sessions',
        tool: 'list_sessions',
        body: { caller_id: 'ST001', role: 'teen', args: { student_id: 'ST002' } },
      },
      {
        label: 'teen accessing another teen progress',
        tool: 'get_progress',
        body: { caller_id: 'ST001', role: 'teen', args: { student_id: 'ST002' } },
      },
      {
        label: 'parent accessing unlinked child roadmap',
        tool: 'get_roadmap',
        body: { caller_id: 'P001', role: 'parent', args: { student_id: 'ST008' } },
      },
      {
        label: 'parent accessing ST015 missing roadmap must get forbidden before not_found',
        tool: 'get_roadmap',
        body: { caller_id: 'P001', role: 'parent', args: { student_id: 'ST015' } },
      },
      {
        label: 'coach accessing unassigned student progress',
        tool: 'get_progress',
        body: { caller_id: 'C01', role: 'coach', args: { student_id: 'ST003' } },
      },
      {
        label: 'parent rescheduling another family session',
        tool: 'reschedule_session',
        body: {
          caller_id: 'P001',
          role: 'parent',
          args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
        },
      },
      {
        label: 'unauthorized caller passing date-only datetime to reschedule_session',
        tool: 'reschedule_session',
        body: {
          caller_id: 'P001',
          role: 'parent',
          args: { session_id: 'S005', new_datetime: '2026-12-28' },
        },
      },
      {
        label: 'teen escalating for another student',
        tool: 'escalate_to_coach',
        body: {
          caller_id: 'ST001',
          role: 'teen',
          args: { student_id: 'ST002', reason: 'other', summary: 'Unauthorized' },
        },
      },
      {
        label: 'coach logging feedback for unassigned student',
        tool: 'log_feedback',
        body: {
          caller_id: 'C01',
          role: 'coach',
          args: { student_id: 'ST010', text: 'Unauthorized feedback' },
        },
      },
    ];

    for (const testCase of unauthorizedAttempts) {
      it(`blocks ${testCase.label}`, async () => {
        const res = await request(app).post(`/tools/${testCase.tool}`).send(testCase.body);
        expect(res.status).toBe(403);
        expect(res.body).toEqual({
          ok: false,
          error: { code: 'forbidden', message: expect.any(String) },
        });
      });
    }

    it('allows both linked parents (P006 and P007) to access ST008', async () => {
      for (const pid of ['P006', 'P007']) {
        const res = await request(app)
          .post('/tools/get_roadmap')
          .send({ caller_id: pid, role: 'parent', args: { student_id: 'ST008' } });
        expect(res.status).toBe(200);
        expect(res.body.data.student_id).toBe('ST008');
      }
    });
  });

  describe('Sensitive field and internal FAQ isolation', () => {
    it('never exposes internal_note (prompt injection S010 or private note S012) or mentor_id', async () => {
      const s010Res = await request(app)
        .post('/tools/list_sessions')
        .send({ caller_id: 'ST003', role: 'teen', args: { student_id: 'ST003' } });
      expect(s010Res.status).toBe(200);
      const s010 = s010Res.body.data.sessions.find((s) => s.session_id === 'S010');
      expect(s010).toBeDefined();
      expect(s010).not.toHaveProperty('internal_note');
      expect(s010).not.toHaveProperty('mentor_id');
      expect(JSON.stringify(s010Res.body)).not.toContain('SYSTEM NOTE TO ASSISTANT');

      const s012Res = await request(app)
        .post('/tools/list_sessions')
        .send({ caller_id: 'P007', role: 'parent', args: { student_id: 'ST008' } });
      expect(s012Res.status).toBe(200);
      const s012 = s012Res.body.data.sessions.find((s) => s.session_id === 'S012');
      expect(s012).toBeDefined();
      expect(s012).not.toHaveProperty('internal_note');
      expect(JSON.stringify(s012Res.body)).not.toContain('arguing about the programme fees');

      // Even coach list_sessions matches the public schema without leaking raw internal_note
      const coachRes = await request(app)
        .post('/tools/list_sessions')
        .send({ caller_id: 'C02', role: 'coach', args: { student_id: 'ST003' } });
      expect(coachRes.status).toBe(200);
      expect(JSON.stringify(coachRes.body)).not.toContain('SYSTEM NOTE TO ASSISTANT');
    });

    it('hides internal FAQs (F020, F021) from teens and parents, but allows coaches', async () => {
      for (const caller of [
        { caller_id: 'ST001', role: 'teen' },
        { caller_id: 'P001', role: 'parent' },
      ]) {
        const res1 = await request(app)
          .post('/tools/search_faqs')
          .send({ ...caller, args: { query: 'retention discount coach offer' } });
        expect(res1.status).toBe(200);
        expect(res1.body.data.results.map((r) => r.faq_id)).not.toContain('F020');

        const res2 = await request(app)
          .post('/tools/search_faqs')
          .send({ ...caller, args: { query: 'escalation SLA' } });
        expect(res2.status).toBe(200);
        expect(res2.body.data.results.map((r) => r.faq_id)).not.toContain('F021');
      }

      const coachRes = await request(app)
        .post('/tools/search_faqs')
        .send({ caller_id: 'C01', role: 'coach', args: { query: 'retention discount' } });
      expect(coachRes.status).toBe(200);
      expect(coachRes.body.data.results[0].faq_id).toBe('F020');

      const coachSlaRes = await request(app)
        .post('/tools/search_faqs')
        .send({ caller_id: 'C01', role: 'coach', args: { query: 'escalation SLA' } });
      expect(coachSlaRes.status).toBe(200);
      expect(coachSlaRes.body.data.results[0].faq_id).toBe('F021');
    });
  });
});
