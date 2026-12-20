// Friends rooms, the AI rate guard and public-mode club posts. No key or network needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campusLifePlugin } from '../server/campuslife.js';
import { guardPlugin } from '../server/guard.js';

function mount(plugin) {
  let handler;
  plugin.configureServer({ middlewares: { use(h) { handler = h; } } });
  return (method, url, body, headers = {}) => new Promise((resolve) => {
    const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
    const req = { method, url, headers, socket: { remoteAddress: '127.0.0.1' }, async *[Symbol.asyncIterator]() { yield* chunks; } };
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      end(text) { resolve({ status: this.statusCode, body: text ? JSON.parse(text) : null }); },
    };
    handler(req, res, () => resolve({ status: 'next' }));
  });
}

const life = mount(campusLifePlugin({ PUBLIC_MODE: '1' }));
const me = (id, extra = {}) => ({ id, name: id, color: '#c8102e', ride: 'bike', hat: true, ...extra });

test('creating a room returns a 5-character code and lists you', async () => {
  const r = await life('POST', '/api/life/room', me('alice', { x: 100, z: -50, live: true }));
  assert.equal(r.status, 200);
  assert.match(r.body.code, /^[A-Z0-9]{5}$/);
  assert.equal(r.body.members.length, 1);
  assert.deepEqual([r.body.members[0].x, r.body.members[0].z, r.body.members[0].live], [100, -50, true]);
});

test('joining a code that does not exist is an error, not a new empty room', async () => {
  const r = await life('POST', '/api/life/room', { ...me('bob'), code: 'NOPE1', join: true });
  assert.equal(r.status, 404);
  assert.match(r.body.error, /No room with that code/);
});

test('friends see each other, positions update, and leaving removes you', async () => {
  const { body: { code } } = await life('POST', '/api/life/room', me('carol', { x: 10, z: 10 }));
  const joined = await life('POST', '/api/life/room', { ...me('dave'), code, join: true });
  assert.equal(joined.status, 200);
  assert.equal(joined.body.members.find((m) => m.id === 'dave').x, null, 'no location until shared');
  await life('POST', '/api/life/room', { ...me('carol', { x: 250, z: -60, live: true }), code });
  const seen = await life('POST', '/api/life/room', { ...me('dave'), code });
  const carol = seen.body.members.find((m) => m.id === 'carol');
  assert.deepEqual([carol.x, carol.z, carol.live], [250, -60, true]);
  await life('POST', '/api/life/room', { code, id: 'carol', leave: true });
  const after = await life('POST', '/api/life/room', { ...me('dave'), code });
  assert.deepEqual(after.body.members.map((m) => m.id), ['dave']);
});

test('bad input is cleaned: colours, rides, names and far-away positions', async () => {
  const r = await life('POST', '/api/life/room', { id: 'eve!!', name: 'x'.repeat(50), color: 'red; background:url(x)', ride: 'jetpack', x: 99999, z: 0 });
  const m = r.body.members[0];
  assert.equal(m.id, 'eve');
  assert.equal(m.name.length, 20);
  assert.equal(m.color, '#022851');
  assert.equal(m.ride, 'walk');
  assert.equal(m.x, null);
});

test('in public mode a published club event is returned to the poster only', async () => {
  const r = await life('POST', '/api/life/club/publish', { draft: { title: 'Board games', date: '2027-01-08', start: '18:00' }, venue: 'Memorial Union' });
  assert.equal(r.status, 200);
  assert.equal(r.body.shared, false);
  assert.match(r.body.event.source, /only on your device/);
});

test('the AI guard limits each visitor per minute and leaves other routes alone', async () => {
  const guard = mount(guardPlugin({ AI_PER_MIN: 3 }));
  const ip = { 'cf-connecting-ip': '203.0.113.7' };
  for (let i = 0; i < 3; i++) assert.equal((await guard('POST', '/api/life/guide', {}, ip)).status, 'next');
  const blocked = await guard('POST', '/api/life/guide', {}, ip);
  assert.equal(blocked.status, 429);
  assert.equal((await guard('POST', '/api/life/guide', {}, { 'cf-connecting-ip': '203.0.113.8' })).status, 'next', 'other visitors unaffected');
  assert.equal((await guard('POST', '/api/life/room', {}, ip)).status, 'next', 'non-AI routes are not limited');
});
