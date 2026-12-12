const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

// Replace the Mongoose model so these tests need no database.
jest.mock('../models/user', () => ({ findById: jest.fn() }));

const User = require('../models/user');
const config = require('../config');
const { requireAuth, requireAdmin } = require('../middleware/authMiddleware');

const app = express();
app.get('/protected', requireAuth, (req, res) => res.json({ id: req.user._id, role: req.user.role }));
app.get('/admin', requireAuth, requireAdmin, (req, res) => res.json({ ok: true }));

const sign = (payload, options) => jwt.sign(payload, config.jwtSecret, options);
const candidate = { _id: 'user-1', role: 'candidate' };
const admin = { _id: 'admin-1', role: 'admin' };

beforeEach(() => {
  User.findById.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  console.error.mockRestore();
});

describe('requireAuth', () => {
  test('401 when no token is sent', async () => {
    const res = await request(app).get('/protected');
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Authentication required');
    expect(User.findById).not.toHaveBeenCalled();
  });

  test('allows a valid Bearer token and loads the user', async () => {
    User.findById.mockResolvedValue(candidate);
    const res = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${sign({ id: 'user-1' })}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 'user-1', role: 'candidate' });
    expect(User.findById).toHaveBeenCalledWith('user-1');
  });

  test('accepts the token from ?token= (EventSource/SSE fallback)', async () => {
    User.findById.mockResolvedValue(candidate);
    const res = await request(app).get(`/protected?token=${sign({ id: 'user-1' })}`);
    expect(res.status).toBe(200);
  });

  test('401 for a token signed with the wrong secret', async () => {
    const forged = jwt.sign({ id: 'user-1' }, 'not-the-real-secret');
    const res = await request(app).get('/protected').set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid token');
  });

  test('401 for an expired token', async () => {
    const expired = sign({ id: 'user-1', exp: Math.floor(Date.now() / 1000) - 60 });
    const res = await request(app).get('/protected').set('Authorization', `Bearer ${expired}`);
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid token');
  });

  test('401 for a malformed token', async () => {
    const res = await request(app).get('/protected').set('Authorization', 'Bearer not.a.jwt');
    expect(res.status).toBe(401);
  });

  test('401 when the user in the token no longer exists', async () => {
    User.findById.mockResolvedValue(null);
    const res = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${sign({ id: 'deleted-user' })}`);
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('User not found');
  });

  // Regression test for the "random logout" bug (load_testing/reports/BUG-REPORT-random-logout.md):
  // a MongoDB timeout used to be reported as 401, which made the frontend
  // wipe the token and log a valid user out.
  test('REGRESSION: a database timeout returns 503, not 401, so the user is not logged out', async () => {
    User.findById.mockRejectedValue(
      new Error('Operation `users.findOne()` buffering timed out after 10000ms')
    );
    const res = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${sign({ id: 'user-1' })}`);

    expect(res.status).toBe(503);
    expect(res.status).not.toBe(401);
    expect(res.body.message).toBe('Service temporarily unavailable');
  });
});

describe('requireAdmin', () => {
  test('403 for a logged-in candidate', async () => {
    User.findById.mockResolvedValue(candidate);
    const res = await request(app)
      .get('/admin')
      .set('Authorization', `Bearer ${sign({ id: 'user-1' })}`);
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Admin access denied');
  });

  test('allows an admin through', async () => {
    User.findById.mockResolvedValue(admin);
    const res = await request(app)
      .get('/admin')
      .set('Authorization', `Bearer ${sign({ id: 'admin-1' })}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });
});
