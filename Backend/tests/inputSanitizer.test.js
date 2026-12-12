const express = require('express');
const request = require('supertest');
const { sanitize, sanitizeInput } = require('../middleware/inputSanitizer');

describe('sanitize()', () => {
  test('strips top-level MongoDB operators', () => {
    expect(sanitize({ email: 'a@b.com', $where: 'sleep(1000)' })).toEqual({ email: 'a@b.com' });
  });

  test('strips operators nested inside objects (classic login bypass payload)', () => {
    const payload = { email: { $gt: '' }, password: { $ne: null } };
    expect(sanitize(payload)).toEqual({ email: {}, password: {} });
  });

  test('strips operators inside arrays of objects', () => {
    const payload = { answers: [{ q: 1, $set: { score: 100 } }, { q: 2 }] };
    expect(sanitize(payload)).toEqual({ answers: [{ q: 1 }, { q: 2 }] });
  });

  test('keeps safe keys and primitive values untouched', () => {
    const payload = { name: 'Love', age: 21, active: true, tags: ['a', 'b'], meta: null };
    expect(sanitize(payload)).toEqual(payload);
  });

  test('does not strip a "$" that is only part of a string value', () => {
    expect(sanitize({ code: 'echo $HOME' })).toEqual({ code: 'echo $HOME' });
  });

  test('returns null and undefined as-is', () => {
    expect(sanitize(null)).toBeNull();
    expect(sanitize(undefined)).toBeUndefined();
  });
});

describe('sanitizeInput middleware (via HTTP)', () => {
  const app = express();
  app.use(express.json());
  app.use(sanitizeInput);
  app.post('/echo', (req, res) => res.json(req.body));

  test('removes injected operators from the JSON body before the route sees it', async () => {
    const res = await request(app)
      .post('/echo')
      .send({ email: { $gt: '' }, password: 'secret123', $or: [{ role: 'admin' }] });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ email: {}, password: 'secret123' });
  });

  test('passes a clean body through unchanged', async () => {
    const body = { email: 'student@college.edu', password: 'password123' };
    const res = await request(app).post('/echo').send(body);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(body);
  });
});
