const express = require('express');
const request = require('supertest');
const {
  validateSignup,
  validateLogin,
  validateVerifyOTP,
  validateResetPassword,
} = require('../middleware/authValidator');

// Mount each validator in front of a stub handler that echoes the
// (possibly normalised) body, so we can assert on both rejections and
// what the controller would receive.
const app = express();
app.use(express.json());
const echo = (req, res) => res.status(200).json(req.body);
app.post('/signup', validateSignup, echo);
app.post('/login', validateLogin, echo);
app.post('/verify', validateVerifyOTP, echo);
app.post('/reset', validateResetPassword, echo);

const validSignup = {
  name: 'Love Varshney',
  email: 'Student@College.EDU',
  password: 'password123',
  mobileNumber: '+919876543210',
};

describe('POST /signup validation', () => {
  test('accepts a valid payload and lower-cases the email', async () => {
    const res = await request(app).post('/signup').send(validSignup);
    expect(res.status).toBe(200);
    expect(res.body.email).toBe('student@college.edu');
    expect(res.body.name).toBe('Love Varshney');
  });

  test('trims surrounding whitespace from fields', async () => {
    const res = await request(app)
      .post('/signup')
      .send({ ...validSignup, name: '  Love  ', email: '  a@b.com  ' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Love');
    expect(res.body.email).toBe('a@b.com');
  });

  test.each([
    ['name', 'Name is required.'],
    ['email', 'Email is required.'],
    ['password', 'Password is required.'],
  ])('rejects a missing %s', async (field, message) => {
    const body = { ...validSignup };
    delete body[field];
    const res = await request(app).post('/signup').send(body);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe(message);
  });

  test('rejects an object in place of a string (NoSQL injection)', async () => {
    const res = await request(app)
      .post('/signup')
      .send({ ...validSignup, email: { $gt: '' } });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Email must be a string.');
  });

  test.each(['plainaddress', 'user@domain', '@college.edu', 'user@.com'])(
    'rejects malformed email %p',
    async (email) => {
      const res = await request(app).post('/signup').send({ ...validSignup, email });
      expect(res.status).toBe(400);
      expect(res.body.errors).toContain('Invalid email format.');
    }
  );

  test('rejects an email longer than 254 characters', async () => {
    const email = `${'a'.repeat(250)}@x.com`;
    const res = await request(app).post('/signup').send({ ...validSignup, email });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/must not exceed 254/);
  });

  test('password boundary: 7 chars rejected, 8 chars accepted', async () => {
    const short = await request(app).post('/signup').send({ ...validSignup, password: '1234567' });
    expect(short.status).toBe(400);
    expect(short.body.message).toBe('Password must be at least 8 characters.');

    const ok = await request(app).post('/signup').send({ ...validSignup, password: '12345678' });
    expect(ok.status).toBe(200);
  });

  test('password boundary: 128 chars accepted, 129 chars rejected', async () => {
    const ok = await request(app).post('/signup').send({ ...validSignup, password: 'p'.repeat(128) });
    expect(ok.status).toBe(200);

    const long = await request(app).post('/signup').send({ ...validSignup, password: 'p'.repeat(129) });
    expect(long.status).toBe(400);
    expect(long.body.message).toBe('Password must not exceed 128 characters.');
  });

  test('rejects names with digits or symbols', async () => {
    const res = await request(app).post('/signup').send({ ...validSignup, name: 'L0ve<script>' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/^Name must be 2-100 characters/);
  });

  test('rejects an invalid mobile number but allows it to be omitted', async () => {
    const bad = await request(app).post('/signup').send({ ...validSignup, mobileNumber: '12345' });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/^Mobile number must be 10-15 digits/);

    const { mobileNumber, ...withoutMobile } = validSignup;
    const ok = await request(app).post('/signup').send(withoutMobile);
    expect(ok.status).toBe(200);
  });

  test('reports every format error at once', async () => {
    const res = await request(app)
      .post('/signup')
      .send({ name: '1', email: 'bad', password: 'short', mobileNumber: 'abc' });
    expect(res.status).toBe(400);
    expect(res.body.errors).toHaveLength(4);
  });
});

describe('POST /login validation', () => {
  test('accepts valid credentials', async () => {
    const res = await request(app).post('/login').send({ email: 'A@B.com', password: 'x' });
    expect(res.status).toBe(200);
    expect(res.body.email).toBe('a@b.com');
  });

  test('does not enforce the 8-char minimum on login (existing accounts)', async () => {
    const res = await request(app).post('/login').send({ email: 'a@b.com', password: 'short' });
    expect(res.status).toBe(200);
  });

  test('rejects operator-object password (auth bypass attempt)', async () => {
    const res = await request(app)
      .post('/login')
      .send({ email: 'admin@nextgen.com', password: { $ne: null } });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Password must be a string.');
  });

  test('rejects whitespace-only password', async () => {
    const res = await request(app).post('/login').send({ email: 'a@b.com', password: '   ' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Password is required.');
  });
});

describe('POST /verify (OTP) validation', () => {
  test('accepts a 6-digit OTP', async () => {
    const res = await request(app).post('/verify').send({ email: 'a@b.com', otp: '123456' });
    expect(res.status).toBe(200);
  });

  test.each(['12345', '1234567', '12a456', '12 456'])('rejects OTP %p', async (otp) => {
    const res = await request(app).post('/verify').send({ email: 'a@b.com', otp });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('OTP must be exactly 6 digits.');
  });

  test('rejects a numeric (non-string) OTP', async () => {
    const res = await request(app).post('/verify').send({ email: 'a@b.com', otp: 123456 });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('OTP must be a string.');
  });
});

describe('POST /reset (password reset) validation', () => {
  test('accepts a valid reset request', async () => {
    const res = await request(app)
      .post('/reset')
      .send({ email: 'a@b.com', otp: '654321', password: 'newpassword' });
    expect(res.status).toBe(200);
  });

  test('applies the 8-char minimum to the new password', async () => {
    const res = await request(app)
      .post('/reset')
      .send({ email: 'a@b.com', otp: '654321', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Password must be at least 8 characters.');
  });
});
