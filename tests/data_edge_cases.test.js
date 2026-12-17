import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/app.js';

describe('Dataset anomalies and temporal edge cases', () => {
  beforeEach(async () => {
    await request(app).post('/reset');
  });

  it('handles untrimmed lowercase student name ST011 in list_students filter', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .send({ caller_id: 'C02', role: 'coach', args: { name: 'Aarav' } });

    expect(res.status).toBe(200);
    expect(res.body.data.students.map((s) => s.student_id)).toEqual(['ST003', 'ST011']);
  });

  it('returns not_found for authorized caller requesting ST015 missing roadmap', async () => {
    const res = await request(app)
      .post('/tools/get_roadmap')
      .send({ caller_id: 'P015', role: 'parent', args: { student_id: 'ST015' } });

    expect(res.status).toBe(404);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('not_found');
  });

  it('deduplicates S057 in list_sessions', async () => {
    const res = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'P012', role: 'parent', args: { student_id: 'ST012' } });

    expect(res.status).toBe(200);
    const s057Matches = res.body.data.sessions.filter((s) => s.session_id === 'S057');
    expect(s057Matches).toHaveLength(1);
  });

  it('classifies S007 (UTC Z timestamp) as upcoming relative to meta.now IST', async () => {
    const upcomingRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST007', role: 'teen', args: { student_id: 'ST007', status: 'upcoming' } });

    expect(upcomingRes.status).toBe(200);
    expect(upcomingRes.body.data.sessions.map((s) => s.session_id)).toEqual(['S007', 'S040']);
  });

  it('classifies stale scheduled session S006 (Dec 15) as past, not upcoming', async () => {
    const upcomingRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST002', role: 'teen', args: { student_id: 'ST002', status: 'upcoming' } });
    expect(upcomingRes.status).toBe(200);
    expect(upcomingRes.body.data.sessions.map((s) => s.session_id)).toEqual(['S020']);

    const pastRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST002', role: 'teen', args: { student_id: 'ST002', status: 'past' } });
    expect(pastRes.status).toBe(200);
    expect(pastRes.body.data.sessions.map((s) => s.session_id)).toContain('S006');
  });

  it('excludes cancelled future session S009 from upcoming/past, but includes when status omitted', async () => {
    const upcomingRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST004', role: 'teen', args: { student_id: 'ST004', status: 'upcoming' } });
    expect(upcomingRes.body.data.sessions.map((s) => s.session_id)).toEqual(['S028']);

    const allRes = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST004', role: 'teen', args: { student_id: 'ST004' } });
    expect(allRes.body.data.sessions.map((s) => s.session_id)).toContain('S009');
  });

  it('handles null summary_for_family (S011) cleanly as null', async () => {
    const res = await request(app)
      .post('/tools/list_sessions')
      .send({ caller_id: 'ST009', role: 'teen', args: { student_id: 'ST009', status: 'past' } });
    const s011 = res.body.data.sessions.find((s) => s.session_id === 'S011');
    expect(s011).toBeDefined();
    expect(s011.summary).toBeNull();
  });

  it('parses DD/MM/YYYY progress dates (L006, L023, L042) and lowercase st003 (L010)', async () => {
    const st002Res = await request(app)
      .post('/tools/get_progress')
      .send({
        caller_id: 'ST002',
        role: 'teen',
        args: { student_id: 'ST002', from: '2026-12-01', to: '2026-12-18' },
      });
    expect(st002Res.status).toBe(200);
    expect(st002Res.body.data.entries.map((e) => [e.log_id, e.date])).toEqual([
      ['L005', '2026-12-07'],
      ['L006', '2026-12-17'],
      ['L057', '2026-12-18'],
    ]);

    const st003Res = await request(app)
      .post('/tools/get_progress')
      .send({
        caller_id: 'ST003',
        role: 'teen',
        args: { student_id: 'ST003' },
      });
    expect(st003Res.status).toBe(200);
    expect(st003Res.body.data.entries.map((e) => e.log_id)).toEqual([
      'L010',
      'L009',
      'L011',
      'L012',
    ]);
    expect(st003Res.body.data.entries[0].student_id).toBe('ST003');

    const emptyRangeRes = await request(app)
      .post('/tools/get_progress')
      .send({
        caller_id: 'ST003',
        role: 'teen',
        args: { student_id: 'ST003', from: '2025-01-01', to: '2025-01-31' },
      });
    expect(emptyRangeRes.status).toBe(200);
    expect(emptyRangeRes.body.data.entries).toEqual([]);

    // Single-bound filters and exact single-day inclusive match
    const fromOnly = await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'ST003', role: 'teen', args: { student_id: 'ST003', from: '2026-11-07' } });
    expect(fromOnly.body.data.entries.map((e) => e.log_id)).toEqual(['L011', 'L012']);

    const toOnly = await request(app)
      .post('/tools/get_progress')
      .send({ caller_id: 'ST003', role: 'teen', args: { student_id: 'ST003', to: '2026-11-06' } });
    expect(toOnly.body.data.entries.map((e) => e.log_id)).toEqual(['L010', 'L009']);

    const exactDay = await request(app)
      .post('/tools/get_progress')
      .send({
        caller_id: 'ST003',
        role: 'teen',
        args: { student_id: 'ST003', from: '2026-11-06', to: '2026-11-06' },
      });
    expect(exactDay.body.data.entries.map((e) => e.log_id)).toEqual(['L009']);
  });

  it('ranks newer contradictory FAQs first and returns empty results when unmatched', async () => {
    const reschedFaq = await request(app)
      .post('/tools/search_faqs')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { query: 'how do I reschedule a session' },
      });
    expect(reschedFaq.status).toBe(200);
    expect(reschedFaq.body.data.results[0].faq_id).toBe('F017');

    const refundFaq = await request(app)
      .post('/tools/search_faqs')
      .send({
        caller_id: 'P001',
        role: 'parent',
        args: { query: 'can I get a full refund' },
      });
    expect(refundFaq.status).toBe(200);
    expect(refundFaq.body.data.results[0].faq_id).toBe('F018');

    const unmatched = await request(app)
      .post('/tools/search_faqs')
      .send({
        caller_id: 'ST001',
        role: 'teen',
        args: { query: 'quantum astrophysics Mars rover' },
      });
    expect(unmatched.status).toBe(200);
    expect(unmatched.body.data.results).toEqual([]);
  });
});
