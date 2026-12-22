import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { matchSimulator } from '../src/simulator/matchSimulator.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/testDb.js';

describe('Authentication and Authorization (M1)', () => {
  const app = createApp();

  beforeAll(async () => {
    await connectTestDb();
  }, 60000);

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await disconnectTestDb();
  });

  it('signs up a fan and excludes passwordHash from response', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      email: 'Fan@Example.com ',
      password: 'strong-password-123',
      name: 'Example Fan',
    });

    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user).toMatchObject({
      email: 'fan@example.com',
      name: 'Example Fan',
      role: 'fan',
    });
    expect(res.body.user.passwordHash).toBeUndefined();
  });

  it('prevents privilege escalation when role="admin" is passed to signup', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      email: 'hacker@example.com',
      password: 'strong-password-123',
      name: 'Sneaky User',
      role: 'admin',
    });

    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('fan');

    const stored = await User.findOne({ email: 'hacker@example.com' }).lean();
    expect(stored?.role).toBe('fan');
  });

  it('rejects duplicate email registrations including concurrent requests', async () => {
    const payload = {
      email: 'dup@example.com',
      password: 'strong-password-123',
      name: 'Dup Fan',
    };

    const [r1, r2] = await Promise.all([
      request(app).post('/api/auth/signup').send(payload),
      request(app).post('/api/auth/signup').send(payload),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);
  });

  it('rejects invalid email and short password on signup', async () => {
    const badEmail = await request(app).post('/api/auth/signup').send({
      email: 'not-an-email',
      password: 'strong-password-123',
      name: 'Fan',
    });
    expect(badEmail.status).toBe(400);

    const shortPw = await request(app).post('/api/auth/signup').send({
      email: 'ok@example.com',
      password: '123',
      name: 'Fan',
    });
    expect(shortPw.status).toBe(400);
  });

  it('logs in with valid credentials and rejects incorrect credentials', async () => {
    await request(app).post('/api/auth/signup').send({
      email: 'login@example.com',
      password: 'correct-password',
      name: 'Login Fan',
    });

    const okRes = await request(app).post('/api/auth/login').send({
      email: 'LOGIN@example.com',
      password: 'correct-password',
    });
    expect(okRes.status).toBe(200);
    expect(typeof okRes.body.token).toBe('string');
    expect(okRes.body.user.passwordHash).toBeUndefined();

    const wrongPw = await request(app).post('/api/auth/login').send({
      email: 'login@example.com',
      password: 'wrong-password',
    });
    expect(wrongPw.status).toBe(401);
  });

  it('validates Bearer tokens on /api/auth/me and rejects invalid/expired JWTs', async () => {
    const unauth = await request(app).get('/api/auth/me');
    expect(unauth.status).toBe(401);

    const invalidJwt = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(invalidJwt.status).toBe(401);

    const expiredToken = jwt.sign(
      { sub: '507f1f77bcf86cd799439011', email: 'a@b.com', role: 'fan' },
      env.JWT_SECRET,
      { expiresIn: -10 },
    );
    const expiredRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);

    const signupRes = await request(app).post('/api/auth/signup').send({
      email: 'me@example.com',
      password: 'strong-password-123',
      name: 'Me User',
    });
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${signupRes.body.token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe('me@example.com');
  });

  it('enforces admin-only access on POST /api/matches/demo/simulate', async () => {
    await matchSimulator.ensureMatchInitialized('demo');

    const unauth = await request(app).post('/api/matches/demo/simulate').send({});
    expect(unauth.status).toBe(401);

    const fanRes = await request(app).post('/api/auth/signup').send({
      email: 'fanonly@example.com',
      password: 'strong-password-123',
      name: 'Regular Fan',
    });
    const fanSim = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanRes.body.token}`)
      .send({});
    expect(fanSim.status).toBe(403);

    const passwordHash = await bcrypt.hash('admin-password-123', 10);
    await User.create({
      name: 'Admin User',
      email: 'admin@example.com',
      passwordHash,
      role: 'admin',
    });
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@example.com',
      password: 'admin-password-123',
    });

    const adminSim = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminLogin.body.token}`)
      .send({});
    expect(adminSim.status).toBe(200);
    expect(adminSim.body.match.lastSeq).toBe(1);
  });
});
