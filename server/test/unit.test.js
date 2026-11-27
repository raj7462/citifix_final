// Tests that need no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'unit-test-secret-unit-test-secret-123456';
process.env.CLIENT_URL = 'https://cityfix.example.app';

const { createApp } = await import('../src/app.js');
const { validateEnv } = await import('../src/config/env.js');
const { detectType } = await import('../src/middleware/upload.js');
const { sanitize } = await import('../src/middleware/sanitize.js');
const { formatComplaint, formatUser } = await import('../src/utils/serialize.js');
const { resolveHigherAuthorityTarget, routeComplaint } = await import('../src/utils/routingEngine.js');
const { str, password, escapeRegex } = await import('../src/utils/validate.js');

const app = createApp();
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);

test('health reports 503 when the database is disconnected', async () => {
  const res = await request(app).get('/api/health');
  assert.equal(res.status, 503);
  assert.equal(res.body.database, 'disconnected');
});

test('CORS allows only the configured origin', async () => {
  const ok = await request(app).options('/api/complaints').set('Origin', 'https://cityfix.example.app').set('Access-Control-Request-Method', 'GET');
  assert.equal(ok.headers['access-control-allow-origin'], 'https://cityfix.example.app');
  const bad = await request(app).options('/api/complaints').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'GET');
  assert.equal(bad.headers['access-control-allow-origin'], undefined);
});

test('security headers are set', async () => {
  const res = await request(app).get('/api/health');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.ok(res.headers['strict-transport-security']);
  assert.equal(res.headers['x-powered-by'], undefined);
});

test('protected routes reject anonymous and forged requests', async () => {
  const routes = [
    ['get', '/api/auth/me'], ['post', '/api/complaints'], ['patch', '/api/complaints/abc/verify'],
    ['post', '/api/complaints/abc/forward-higher'], ['post', '/api/broadcasts'], ['delete', '/api/broadcasts/abc'],
    ['patch', '/api/users/me'], ['get', '/api/admin/applications'], ['get', '/api/admin/applications/abc/credential'],
  ];
  for (const [method, url] of routes) {
    assert.equal((await request(app)[method](url)).status, 401, `${method} ${url}`);
    assert.equal((await request(app)[method](url).set('Authorization', 'Bearer forged.token.value')).status, 401, `${method} ${url}`);
  }
});

test('the old uploads folder and unknown routes are not served', async () => {
  assert.equal((await request(app).get('/uploads/private/secret.pdf')).status, 404);
  assert.equal((await request(app).get('/api/nope')).body.success, false);
});

test('scheduled job endpoint requires the secret', async () => {
  assert.equal((await request(app).post('/api/jobs/run')).status, 401);
  assert.equal((await request(app).post('/api/jobs/run').set('x-cron-secret', 'guess')).status, 401);
});

test('registration rejects weak passwords, admin role and operator objects', async () => {
  const base = { username: 'someone', email: 'a@example.com', phone: '9876543210', password: 'Passw0rd!x', primaryLocality: 'Rohini' };
  for (const bad of [{ password: undefined }, { password: 'short1' }, { role: 'admin' }, { email: { $ne: null } }, { role: 'authority', authorityDepartment: 'Made Up Office', badgeId: '1' }]) {
    const res = await request(app).post('/api/auth/register').send({ ...base, ...bad });
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
  assert.equal((await request(app).post('/api/auth/login').send({ email: { $gt: '' }, password: 'x' })).status, 400);
});

test('portal report upload rejects a disguised file', async () => {
  const res = await request(app).post('/api/portal-issues').attach('screenshot', Buffer.from('<script>alert(1)</script>'), { filename: 'x.png', contentType: 'image/png' });
  assert.equal(res.status, 400);
});

test('file type detection uses content', () => {
  assert.equal(detectType(PNG), 'image/png');
  assert.equal(detectType(Buffer.from('%PDF-1.7 aaaaaaaa')), 'application/pdf');
  assert.equal(detectType(Buffer.from('<svg xmlns="x"></svg>')), null);
});

test('sanitizer strips operators', () => {
  const req = { body: { a: { $gt: 1, ok: 2 }, 'b.c': 1 }, params: {} };
  sanitize(req, {}, () => {});
  assert.deepEqual(req.body, { a: { ok: 2 } });
});

test('validators', () => {
  assert.throws(() => str({ $ne: 1 }));
  assert.throws(() => password('lettersonly'));
  assert.equal(password('abcd1234'), 'abcd1234');
  assert.ok(new RegExp(escapeRegex('(a+)+$')).test('(a+)+$'));
});

test('routing and higher authority recipients', () => {
  const category = 'Waterlogging and drainage problems';
  assert.equal(routeComplaint(category).department, 'Delhi Jal Board');
  delete process.env.HIGHER_AUTHORITY_EMAIL;
  delete process.env.HIGHER_AUTHORITY_EMAILS;
  assert.equal(resolveHigherAuthorityTarget({ category }).email, '', 'no guessed address');
  process.env.HIGHER_AUTHORITY_EMAILS = '{"Delhi Jal Board":"office@example.org"}';
  assert.equal(resolveHigherAuthorityTarget({ category }).email, 'office@example.org');
});

test('public complaint view hides identities and contact data', () => {
  const out = formatComplaint({
    supporters: ['u1', 'u2'], thread: [{ author: 'u1', message: 'hi' }], forwardedToEmail: 'x@example.org',
    createdBy: { _id: 'u1', username: 'a', primaryLocality: 'Rohini' }, resolutionVotes: [{ user: 'u1', works: true }],
  }, null);
  assert.equal(out.supporters.length, 2);
  assert.ok(!JSON.stringify(out).includes('u1'));
  assert.equal(out.forwardedToEmail, undefined);
  assert.deepEqual(out.votes, { works: 1, notWorks: 0, mine: null });
});

test('user view never includes secrets and pending partners are unverified', () => {
  const out = formatUser({ _id: '1', role: 'volunteer', approvalStatus: 'pending', password: 'h', credentialRef: 'r', bookmarks: [] });
  assert.equal(out.password, undefined);
  assert.equal(out.credentialRef, undefined);
  assert.equal(out.isVerifiedPartner, false);
});

test('production configuration is validated', () => {
  const saved = { ...process.env };
  Object.assign(process.env, { NODE_ENV: 'production', MONGO_URI: '', JWT_SECRET: 'cityfix_super_secret_jwt_key_2026', CLIENT_URL: '' });
  assert.throws(() => validateEnv(), /MONGO_URI[\s\S]*placeholder[\s\S]*CLIENT_URL/);
  Object.assign(process.env, {
    MONGO_URI: 'mongodb+srv://example.invalid/db', JWT_SECRET: 'x'.repeat(48), CLIENT_URL: 'https://a.example',
    CLOUDINARY_CLOUD_NAME: 'a', CLOUDINARY_API_KEY: 'b', CLOUDINARY_API_SECRET: 'c', BREVO_API_KEY: 'd', BREVO_SENDER_EMAIL: 'e@example.org',
  });
  assert.doesNotThrow(() => validateEnv());
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
});
