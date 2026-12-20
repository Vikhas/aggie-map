// The gap planner: given minutes, travel mode, start, end and what someone wants, work out which stops really fit.
//
// No AI in this file. Distances come from OpenStreetMap paths, opening hours from data/hours.json and OpenStreetMap,
// and every minute shown to the user is added up here. server/nexus.js only turns a sentence into these inputs.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import OpeningHours from 'opening_hours';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(readFileSync(path.join(root, p), 'utf8'));

export const WALK = 1.3;        // metres per second
export const RIDE = 4.0;        // about 14 km/h, a relaxed campus pace
export const LOCK_MIN = 2;      // locking and unlocking a bike at the stop
export const BUFFER_MIN = 5;    // always arrive this early
export const DEFAULT_START = 'Memorial Union';
export const DEFAULT_MINUTES = 45;

// Minutes spent at a stop: queue plus eating there, or just queue plus pickup. Estimates, not measurements.
const VISIT = {
  quick: { stay: 25, go: 10 }, sitdown: { stay: 40, go: 20 }, commons: { stay: 30, go: null },
  cafe: { stay: 20, go: 7 }, market: { stay: null, go: 8 },
};
const DESSERT = /ice_cream|frozen_yogurt/;
const TEA = /bubble_tea/;

// ---------------------------------------------------------------- data

let D;
export function load() {
  if (D) return D;
  const campus = readJson('public/campus.json');
  const net = readJson('data/paths.json');
  const checked = readJson('data/hours.json');

  const out = net.nodes.map(() => []);
  const into = net.nodes.map(() => []);
  for (const [a, b, d, , bike] of net.edges) {
    const walk = d / WALK, ride = d / RIDE;
    const there = bike === 0 ? Infinity : bike === 3 ? walk : ride;
    const back = bike === 0 ? Infinity : bike === 3 || bike === 2 ? walk : ride; // wrong way on a one-way: walk the bike
    out[a].push([b, walk, there, d]); out[b].push([a, walk, back, d]);
    into[b].push([a, walk, there, d]); into[a].push([b, walk, back, d]);
  }

  const buildings = new Map();
  for (const b of campus.buildings) {
    if (!b.name) continue;
    const old = buildings.get(b.name);
    if (!old || old.area < b.area) buildings.set(b.name, b);
  }

  const places = [];
  for (const p of campus.places) {
    if ((p.k !== 'food' && p.k !== 'coffee') || !p.name || p.a === 'bar') continue;
    if (places.some((q) => q.osmName === p.name && Math.hypot(q.x - p.x, q.z - p.z) < 60)) continue; // mapped twice
    const fix = checked.places.find((c) => c.name === p.name && (!c.near || Math.hypot(c.near[0] - p.x, c.near[1] - p.z) < 60));
    const cuisine = (fix?.cuisine || p.cuisine || '').split(';').filter(Boolean);
    const dessert = p.a === 'ice_cream' || cuisine.some((c) => DESSERT.test(c));
    const tea = cuisine.some((c) => TEA.test(c));
    const market = p.a === 'marketplace';
    const serves = new Set();
    if (p.k === 'coffee' && !dessert && !tea) serves.add('coffee');
    if (fix?.also) serves.add(fix.also);
    if (p.k === 'food' && !dessert && !market) serves.add('meal');
    if (p.k === 'coffee' || dessert || market || fix?.also) serves.add('snack');
    places.push({
      name: fix?.label || p.name, osmName: p.name, x: p.x, z: p.z, cuisine, serves,
      style: fix?.style || (market ? 'market' : p.k === 'coffee' || dessert ? 'cafe' : p.a === 'fast_food' ? 'quick' : 'sitdown'),
      hours: fix?.hours || p.hours || null, official: !!fix, checkedOn: fix ? checked.checked : null,
      closures: fix?.closures || [], unconfirmed: fix?.unconfirmed || [], gone: fix?.gone || null, note: fix?.note || null,
      source: fix?.source || null,
    });
  }
  D = { nodes: net.nodes, out, into, buildings, places };
  D.cuisines = [...new Set(places.flatMap((p) => p.cuisine))].sort();
  return D;
}

// ---------------------------------------------------------------- building names

const plain = (s) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]/g, ' ').replace(/\b(the|hall|building|center|centre)\b/g, ' ').replace(/\s+/g, ' ').trim();
const ALIAS = { mu: 'Memorial Union', arc: 'Activities and Recreation Center', library: 'Shields Library', lib: 'Shields Library', tlc: 'Teaching and Learning Complex', scc: 'Student Community Center' };

export function findBuilding(text) {
  if (!text) return null;
  const { buildings } = load();
  if (buildings.has(text)) return buildings.get(text);
  const q = plain(text);
  if (!q) return null;
  if (ALIAS[q] && buildings.has(ALIAS[q])) return buildings.get(ALIAS[q]);
  const want = q.split(' ');
  const all = [...buildings.values()].sort((a, b) => b.area - a.area);
  return all.find((b) => plain(b.name) === q) || all.find((b) => { const w = plain(b.name).split(' '); return want.every((t) => w.includes(t)); }) || null;
}

// ---------------------------------------------------------------- travel times

function nearestNode(x, z) {
  const { nodes } = load();
  let best = 0, bd = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    const d = (nodes[i][0] - x) ** 2 + (nodes[i][1] - z) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return { node: best, off: Math.sqrt(bd) };
}

// Quickest route from one node to everywhere (or, with reverse, from everywhere to it). Binary-heap Dijkstra.
function spread(start, mode, reverse) {
  const { nodes, out, into } = load();
  const graph = reverse ? into : out;
  const col = mode === 'bike' ? 2 : 1;
  const time = new Float64Array(nodes.length).fill(Infinity);
  const dist = new Float64Array(nodes.length);
  const prev = new Int32Array(nodes.length).fill(-1);
  const heap = [[0, start]];
  time[start] = 0;
  while (heap.length) {
    const [t, n] = heap[0];
    const last = heap.pop();
    if (heap.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[c][0] >= last[0]) break;
        heap[i] = heap[c]; i = c;
      }
      heap[i] = last;
    }
    if (t > time[n]) continue;
    for (const e of graph[n]) {
      const nt = t + e[col];
      if (nt >= time[e[0]]) continue;
      time[e[0]] = nt; dist[e[0]] = dist[n] + e[3]; prev[e[0]] = n;
      let i = heap.length;
      heap.push(null);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= nt) break;
        heap[i] = heap[p]; i = p;
      }
      heap[i] = [nt, e[0]];
    }
  }
  return { time, dist, prev };
}

function trail(field, node, reverse) {
  const { nodes } = load();
  const pts = [];
  for (let n = node; n !== -1; n = field.prev[n]) pts.push(nodes[n]);
  return reverse ? pts : pts.reverse();
}

function spot(b) {
  const [x, z] = b.sign ? b.sign : b.c;
  return { name: b.name, x, z, ...nearestNode(x, z) };
}

// ---------------------------------------------------------------- opening hours

const HM = (d) => `${((d.getHours() + 11) % 12) + 1}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parsed = new Map();
function parseHours(text) {
  if (!parsed.has(text)) {
    let oh = null;
    try { oh = new OpeningHours(text); } catch { /* unreadable hours count as unknown */ }
    parsed.set(text, oh);
  }
  return parsed.get(text);
}

// Will the place be open for the whole visit? Dates here carry Davis wall-clock time in their local fields.
export function openFor(place, arrive, leave) {
  const day = iso(arrive);
  if (place.gone) return { state: 'closed', why: place.gone };
  const shut = place.closures.find(([from, to]) => from <= day && day <= to);
  if (shut) return { state: 'closed', why: `closed (${shut[2]})` };
  const oh = place.hours && parseHours(place.hours);
  if (!oh || place.unconfirmed.some(([from, to]) => from <= day && day <= to)) return { state: 'unknown', why: 'opening hours not confirmed' };
  if (oh.getUnknown(arrive)) return { state: 'unknown', why: 'opening hours not confirmed' };
  const next = oh.getNextChange(arrive);
  if (!oh.getState(arrive)) {
    const sameDay = next && iso(next) === day;
    return { state: 'closed', why: next ? `opens ${sameDay ? '' : `${DAY[next.getDay()]} `}${HM(next)}` : 'closed' };
  }
  if (next && next < leave) return { state: 'closed', why: `closes ${HM(next)}, too soon` };
  return { state: 'open', why: next ? `open until ${HM(next)}` : 'open 24 hours' };
}

// ---------------------------------------------------------------- the plan

/** Pull a request from anywhere (AI, rules or the form) into safe, known values. */
export function cleanRequest(r = {}) {
  const { cuisines } = load();
  const notes = [];
  let minutes = Number.isFinite(r.minutes) ? Math.round(r.minutes) : null;
  if (minutes === null) { minutes = DEFAULT_MINUTES; notes.push(`No time given, so I assumed ${DEFAULT_MINUTES} minutes.`); }
  if (minutes < 5 || minutes > 240) { minutes = Math.min(240, Math.max(5, minutes)); notes.push(`I can plan 5 to 240 minutes, so I used ${minutes}.`); }
  const mode = r.mode === 'bike' ? 'bike' : 'walk';
  if (r.mode !== 'bike' && r.mode !== 'walk') notes.push('No travel mode given, so I assumed walking.');
  let from = findBuilding(r.from), to = findBuilding(r.to);
  if (r.from && !from) notes.push(`I couldn't find "${String(r.from).slice(0, 40)}" on the map.`);
  if (r.to && !to) notes.push(`I couldn't find "${String(r.to).slice(0, 40)}" on the map.`);
  if (!from) { from = findBuilding(DEFAULT_START); notes.push(`Starting from ${DEFAULT_START}. Change "From" if you're elsewhere.`); }
  if (!to) to = from;
  const want = ['meal', 'coffee', 'snack'].includes(r.want) ? r.want : 'meal';
  const cuisine = Array.isArray(r.cuisine) && want !== 'coffee' ? [...new Set(r.cuisine)].filter((c) => cuisines.includes(c)) : [];
  return { request: { minutes, mode, from: from.name, to: to.name, want, cuisine, takeaway: r.takeaway === true }, notes };
}

export function makePlan(raw, now) {
  const { places } = load();
  const { request, notes } = cleanRequest(raw);
  const a = spot(findBuilding(request.from)), b = spot(findBuilding(request.to));
  const fromA = spread(a.node, request.mode, false);
  const toB = spread(b.node, request.mode, true);
  const start = new Date(+now.date.slice(0, 4), +now.date.slice(4, 6) - 1, +now.date.slice(6), 0, Math.floor(now.secs / 60));
  const at = (min) => new Date(start.getTime() + min * 60_000);
  const lock = request.mode === 'bike' ? LOCK_MIN : 0;
  const direct = Math.ceil((fromA.time[b.node] + (a.off + b.off) / WALK) / 60);

  const fits = [], out = [];
  for (const p of places) {
    if (!p.serves.has(request.want)) continue;
    const n = nearestNode(p.x, p.z);
    const there = Math.max(1, Math.ceil((fromA.time[n.node] + (a.off + n.off) / WALK) / 60));
    const back = Math.max(1, Math.ceil((toB.time[n.node] + (b.off + n.off) / WALK) / 60));
    if (!Number.isFinite(there + back)) continue;
    const visit = VISIT[p.style];
    const spare = request.minutes - there - back - lock - BUFFER_MIN;
    const match = request.cuisine.length > 0 && p.cuisine.some((c) => request.cuisine.includes(c));
    const base = { p, n, there, back, match };
    const tries = [];
    if (visit.stay && !request.takeaway) tries.push(['stay', visit.stay]);
    if (visit.go) tries.push(['go', visit.go]);
    if (!tries.length) tries.push(['stay', visit.stay]); // dining commons have no takeaway
    const first = tries.find(([, m]) => m <= spare);
    if (p.gone) { out.push({ ...base, why: p.gone, kind: 'closed' }); continue; }
    if (!first) {
      const need = there + back + lock + BUFFER_MIN + Math.min(...tries.map(([, m]) => m));
      out.push({ ...base, why: `needs about ${need} min`, kind: 'time' });
      continue;
    }
    const arrive = at(there + lock / 2);
    let [style, stop] = first;
    let open = openFor(p, arrive, new Date(arrive.getTime() + stop * 60_000));
    if (open.state === 'closed' && style === 'stay' && visit.go && visit.go <= spare) {
      const quick = openFor(p, arrive, new Date(arrive.getTime() + visit.go * 60_000));
      if (quick.state !== 'closed') { style = 'go'; stop = visit.go; open = quick; }
    }
    if (open.state === 'closed') { out.push({ ...base, why: open.why, kind: 'closed' }); continue; }
    fits.push({ ...base, style, stop, open, total: there + back + lock + stop });
  }

  if (request.cuisine.length && !fits.some((f) => f.match)) {
    notes.push(`Nothing matching "${request.cuisine.join(', ').replace(/_/g, ' ')}" fits, so these are the closest other choices.`);
  }
  // What you asked for, then confirmed hours, then eating there over takeaway, then the least travel
  // (or, for someone in a rush, the least time overall).
  const order = (f) => [f.match ? 0 : 1, f.open.state === 'open' ? 0 : 1, f.style === 'stay' || request.takeaway ? 0 : 1, request.takeaway ? f.total : f.there + f.back];
  fits.sort((x, y) => { const i = order(x), j = order(y); for (let k = 0; k < i.length; k++) if (i[k] !== j[k]) return i[k] - j[k]; return 0; });

  const options = fits.slice(0, 3).map((f) => {
    const arrive = f.there + lock / 2, leave = arrive + f.stop, end = f.total;
    return {
      name: f.p.name, x: f.p.x, z: f.p.z, cuisine: f.p.cuisine.map((c) => c.replace(/_/g, ' ')), match: f.match, style: f.style,
      hours: { state: f.open.state, text: f.open.why, official: f.p.official, checkedOn: f.p.checkedOn, source: f.p.source },
      note: f.p.note,
      there: f.there, stop: f.stop, back: f.back, lock, total: end, spare: request.minutes - end,
      thereMetres: Math.round(fromA.dist[f.n.node] + a.off + f.n.off), backMetres: Math.round(toB.dist[f.n.node] + b.off + f.n.off),
      times: { start: HM(at(0)), arrive: HM(at(arrive)), leave: HM(at(leave)), end: HM(at(end)) },
      paths: { there: [[a.x, a.z], ...trail(fromA, f.n.node, false), [f.p.x, f.p.z]], back: [[f.p.x, f.p.z], ...trail(toB, f.n.node, true), [b.x, b.z]] },
    };
  });
  out.sort((x, y) => (y.match - x.match) || (x.kind === 'closed' ? 0 : 1) - (y.kind === 'closed' ? 0 : 1) || (x.there + x.back) - (y.there + y.back));
  return {
    request, notes, options,
    ruledOut: out.slice(0, 5).map((o) => ({ name: o.p.name, why: o.why })),
    checked: fits.length + out.length, fitting: fits.length, direct,
    from: { name: a.name, x: a.x, z: a.z }, to: { name: b.name, x: b.x, z: b.z },
    now: { label: `${DAY[start.getDay()]}, ${start.toLocaleString('en-US', { month: 'short', day: 'numeric' })}, ${HM(start)}`, simulated: now.simulated },
    due: HM(at(request.minutes)), buffer: BUFFER_MIN,
  };
}
