const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { password, campus } = require('./demo-data');

const base = (process.env.CAMPUS_TEST_ORIGIN || 'http://127.0.0.1:5000') + '/api';
const headers = (token) => ({
  'Content-Type': 'application/json',
  ...(token ? { Authorization: 'Bearer ' + token } : {}),
});

async function request(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(base + path, {
    method, headers: headers(token), body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  return { code: response.status, data: await response.json() };
}

async function login(role) {
  const result = await request('/session', {
    method: 'POST',
    body: { email: role + '@example.test', password },
  });
  assert.equal(result.code, 200, JSON.stringify(result));
  return result.data;
}

test('SOS reaches only authorized recipients, survives retries, and stops after finish', async () => {
  const student = await login('mahasiswa');
  const friend = await login('kontak');
  const unrelated = await login('kontak2');
  const petugas = await login('petugas');
  const token = student.token;

  const refreshed = await request('/session/refresh', {
    method: 'POST', body: { refreshToken: student.refreshToken },
  });
  assert.equal(refreshed.code, 200, JSON.stringify(refreshed));
  assert.equal((await request('/me', { token: refreshed.data.token })).data.uid, 'student');
  assert.equal((await request('/me')).code, 401);
  assert.equal((await request('/inbox', { token })).code, 403);

  const id = randomBytes(16).toString('hex');
  const post = (path, body, source = token) => request('/sos/' + id + path, { method: 'POST', token: source, body });
  const inbox = async (session) => (await request('/inbox', { token: session.token })).data.alerts;
  const time = new Date(Date.now() - 4000).toISOString();
  const initial = { occurredAt: time, location: null };
  assert.equal((await post('', initial, friend.token)).code, 403);
  assert.equal((await post('', initial)).data.status, 'active');
  assert.equal((await post('', initial)).data.status, 'active');
  const matches = (list) => list.filter((alert) => alert.id.endsWith(id));
  const first = matches(await inbox(friend));
  assert.equal(first.length, 1);
  assert.equal(first[0].location, null);
  assert.equal(first[0].occurredAt, time);
  assert.equal(matches(await inbox(petugas)).length, 1);
  assert.equal(matches(await inbox(unrelated)).length, 0);

  const location = { ...campus.post, accuracy: 15, observedAt: new Date().toISOString() };
  assert.equal((await post('/location', { location })).data.status, 'active');
  assert.equal((await post('/location', { location: { ...location, accuracy: 100, observedAt: time } })).code, 200);
  const updated = matches(await inbox(friend))[0];
  assert.equal(updated.location.distanceToPost, 0);
  assert.equal(updated.location.inCampus, true);
  assert.equal(updated.location.accuracy, 15);

  assert.equal((await post('/finish')).data.status, 'finished');
  assert.equal((await post('/location', { location: { ...location, accuracy: 99 } })).data.status, 'finished');
  assert.equal((await post('', initial)).data.status, 'finished');
  const finished = matches(await inbox(friend))[0];
  assert.equal(finished.status, 'finished');
  assert.equal(finished.location.accuracy, 15);

  const cancelled = randomBytes(16).toString('hex');
  const cancelledPath = '/sos/' + cancelled;
  assert.equal((await request(cancelledPath + '/finish', { method: 'POST', token })).data.status, 'finished');
  assert.equal((await request(cancelledPath, { method: 'POST', token, body: initial })).data.status, 'finished');
  assert.equal((await inbox(petugas)).filter((alert) => alert.id.endsWith(cancelled)).length, 0);
});
