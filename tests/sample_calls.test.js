import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sampleCalls = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../data/sample_calls.json'), 'utf8')
);

describe('Sample calls regression suite', () => {
  beforeEach(async () => {
    const res = await request(app).post('/reset');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, data: { reset: true } });
  });

  it('matches every expected output in data/sample_calls.json', async () => {
    for (const sample of sampleCalls) {
      const res = await request(app)
        .post(`/tools/${sample.tool}`)
        .send(sample.request);

      expect(res.status, `Tool ${sample.tool} HTTP status`).toBe(200);
      expect(res.body.ok, `Tool ${sample.tool} ok`).toBe(true);

      if (sample.tool === 'search_faqs') {
        expect(res.body.data.results.length).toBeGreaterThanOrEqual(1);
        expect(res.body.data.results[0]).toEqual(sample.response.data.results[0]);
        const ids = res.body.data.results.map((r) => r.faq_id);
        expect(ids).not.toContain('F020');
        expect(ids).not.toContain('F021');
      } else {
        expect(res.body, `Tool ${sample.tool} response`).toEqual(sample.response);
      }
    }
  });
});
