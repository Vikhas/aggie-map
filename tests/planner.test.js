// Run with: npm test. No network or API key needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makePlan, openFor, load, findBuilding, BUFFER_MIN } from '../server/planner.js';
import { answer, readWithRules, minutesUntil } from '../server/nexus.js';
import { davisNow } from '../server/unitrans.js';

const LUNCH = davisNow('2027-01-06T12:10'); // a Wednesday in winter quarter
const BREAK = davisNow('2026-12-21T12:10'); // a Monday in winter break
const place = (name) => load().places.find((p) => p.name === name);

test('every plan adds up and keeps the spare minutes', () => {
  for (const mode of ['walk', 'bike']) {
    for (const minutes of [20, 30, 45, 60, 90]) {
      for (const want of ['meal', 'coffee', 'snack']) {
        for (const o of makePlan({ minutes, mode, want, from: 'Wellman Hall', to: 'Kemper Hall' }, LUNCH).options) {
          assert.equal(o.total, o.there + o.stop + o.back + o.lock);
          assert.ok(o.total + BUFFER_MIN <= minutes, `${o.name}: ${o.total} in ${minutes}`);
        }
      }
    }
  }
});

test('campus places closed for winter break are never offered', () => {
  const plan = makePlan({ minutes: 60, mode: 'walk', want: 'meal', from: 'Silo' }, BREAK);
  const shut = ['Coffee House (CoHo)', 'The Gunrock', 'Spokes Grill', 'Latitude Restaurant', 'Crepe Bistro'];
  assert.ok(!plan.options.some((o) => shut.includes(o.name)));
});

test('a place that closed permanently is ruled out even in term', () => {
  assert.equal(openFor(place('Crepe Bistro'), new Date(2027, 0, 6, 12, 0), new Date(2027, 0, 6, 12, 30)).state, 'closed');
});

test('a visit must finish before closing time', () => {
  const p = place('Spokes Grill'); // closes 6:30 PM on Wednesdays
  assert.equal(openFor(p, new Date(2027, 0, 6, 17, 30), new Date(2027, 0, 6, 17, 55)).state, 'open');
  assert.equal(openFor(p, new Date(2027, 0, 6, 18, 20), new Date(2027, 0, 6, 18, 45)).state, 'closed');
});

test('missing hours are reported as unconfirmed, not open', () => {
  assert.equal(openFor(place('Chipotle'), new Date(2027, 0, 6, 12, 0), new Date(2027, 0, 6, 12, 30)).state, 'unknown');
});

test('bad AI output cannot get through', () => {
  const plan = makePlan({ minutes: 'lots', mode: 'teleport', from: 'Hogwarts', want: 'gold', cuisine: ['<script>'], takeaway: 'yes' }, LUNCH);
  assert.deepEqual(plan.request, { minutes: 45, mode: 'walk', from: 'Memorial Union', to: 'Memorial Union', want: 'meal', cuisine: [], takeaway: false });
  assert.ok(plan.notes.some((n) => n.includes('Hogwarts')));
});

test('building nicknames and deadlines', () => {
  assert.equal(findBuilding('the lib').name, 'Shields Library');
  assert.equal(findBuilding('wellman').name, 'Wellman Hall');
  assert.equal(minutesUntil('12:50', LUNCH), 40);
  assert.equal(minutesUntil('00:20', davisNow('2027-01-06T23:50')), 30);
  assert.equal(minutesUntil('11:00', LUNCH), null);
});

test('keyword reading works without Nexus', async () => {
  const r = readWithRules("I have 45 minutes between Wellman and Kemper, I'm hungry and on my bike");
  assert.deepEqual([r.minutes, r.mode, r.from, r.to, r.want], [45, 'bike', 'Wellman Hall', 'Kemper Hall', 'meal']);
  const reply = await answer({ text: '30 min coffee from shields' }, LUNCH, { FIREWORKS_API_KEY: 'test', FIREWORKS_BASE_URL: 'http://127.0.0.1:1' });
  assert.equal(reply.reader.by, 'rules');
  assert.equal(reply.request.from, 'Shields Library');
  assert.ok(reply.options.length > 0);
});
