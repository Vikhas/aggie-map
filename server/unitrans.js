// Unitrans bus positions for the map, served at /api/unitrans/*.
//
// Live: when SWIFTLY_API_KEY is set, reads the official Unitrans GTFS-realtime vehicle feed (hosted by Swiftly).
// Otherwise: places each bus where the published schedule says it should be right now, and says so in `source`.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIVE_URL = 'https://api.goswift.ly/real-time/unitrans/gtfs-rt-vehicle-positions';
const LAT0 = 38.5405, LON0 = -121.753;
const M_PER_LAT = 111132.0;
const M_PER_LON = 111320.0 * Math.cos((LAT0 * Math.PI) / 180);
const LOOKAHEAD = 15; // seconds; the client animates from "now" to "now + LOOKAHEAD"

let sched, pub, tripById, shapeCum;
function load() {
  if (sched) return;
  sched = JSON.parse(readFileSync(path.join(root, 'data/unitrans_schedule.json'), 'utf8'));
  pub = JSON.parse(readFileSync(path.join(root, 'public/unitrans.json'), 'utf8'));
  tripById = new Map(sched.trips.map((t) => [t.id, t]));
  shapeCum = {};
  for (const [id, pts] of Object.entries(pub.shapes)) {
    const c = [0];
    for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    shapeCum[id] = c;
  }
}

// ---------------------------------------------------------------- Davis time & service calendar

// `override` replays another moment: "12:10" is that time today, "2027-01-06T12:10" is that date and time.
export function davisNow(override) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'long',
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  let secs = +parts.hour * 3600 + +parts.minute * 60 + +parts.second;
  let date = `${parts.year}${parts.month}${parts.day}`;
  let weekday = parts.weekday.toLowerCase();
  const m = /^(?:(\d{4})-(\d{2})-(\d{2})T)?([01]?\d|2[0-3]):([0-5]\d)$/.exec(override || '');
  if (m) {
    secs = +m[4] * 3600 + +m[5] * 60 + (secs % 60);
    if (m[1]) {
      date = `${m[1]}${m[2]}${m[3]}`;
      weekday = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toLowerCase();
    }
  }
  return { date, weekday, secs, simulated: !!m };
}

function servicesOn(date, weekday) {
  const on = new Set();
  for (const c of sched.calendar) if (c[weekday] === '1' && c.start_date <= date && date <= c.end_date) on.add(c.service_id);
  for (const d of sched.calendar_dates) {
    if (d.date !== date) continue;
    if (d.exception_type === '1') on.add(d.service_id);
    else on.delete(d.service_id);
  }
  return on;
}

// ---------------------------------------------------------------- schedule positions

function distAt(st, t) {
  if (t <= st[0][0]) return st[0][1];
  for (let i = 0; i < st.length - 1; i++) {
    if (t < st[i + 1][0]) {
      const span = st[i + 1][0] - st[i][0];
      return st[i][1] + (span > 0 ? (t - st[i][0]) / span : 0) * (st[i + 1][1] - st[i][1]);
    }
  }
  return st[st.length - 1][1];
}

function timeAtDist(st, d) {
  for (let i = 0; i < st.length - 1; i++) {
    if (d < st[i + 1][1]) {
      const span = st[i + 1][1] - st[i][1];
      return st[i][0] + (span > 0 ? (d - st[i][1]) / span : 0) * (st[i + 1][0] - st[i][0]);
    }
  }
  return st[st.length - 1][0];
}

// live: the bus's real position, so the wait is the scheduled running time from here to the stop
function nextStop(trip, d, now, live = false) {
  const row = trip.st.find((r) => r[1] > d + 5) || trip.st[trip.st.length - 1];
  const stop = pub.stops[row[2]];
  const eta = live ? row[0] - timeAtDist(trip.st, d) : row[0] - now;
  return { id: stop.id, name: stop.name, eta: Math.max(0, Math.round(eta)) };
}

function vehicleFor(trip, now) {
  const d = distAt(trip.st, now);
  const route = pub.routes[trip.r];
  return {
    id: trip.b, route: trip.r, color: route?.color, routeName: route?.name, trip: trip.id, headsign: trip.h,
    shape: trip.sh, d: +d.toFixed(1), d2: +distAt(trip.st, now + LOOKAHEAD).toFixed(1), next: nextStop(trip, d, now),
  };
}

export function scheduledVehicles(at) {
  load();
  const now = davisNow(at);
  const services = servicesOn(now.date, now.weekday);
  const byBlock = new Map();
  let firstLater = null;
  for (const t of sched.trips) {
    if (!services.has(t.s)) continue;
    const start = t.st[0][0], end = t.st[t.st.length - 1][0];
    if (start > now.secs && (firstLater === null || start < firstLater)) firstLater = start;
    if (now.secs < start || now.secs > end) continue;
    // One bus per block: if two trips overlap at a layover, keep the one that started last.
    const prev = byBlock.get(t.b);
    if (!prev || prev.st[0][0] < start) byBlock.set(t.b, t);
  }
  return {
    source: 'schedule', simulated: now.simulated, time: now.secs, date: now.date, lookahead: LOOKAHEAD,
    vehicles: [...byBlock.values()].map((t) => vehicleFor(t, now.secs)),
    nextDeparture: byBlock.size ? null : firstLater,
    feed: sched.feed,
  };
}

// ---------------------------------------------------------------- live positions

function snapToShape(shapeId, x, z) {
  const pts = pub.shapes[shapeId], c = shapeCum[shapeId];
  if (!pts) return null;
  let best = { d2: Infinity, d: 0 };
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    const d2 = (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2;
    if (d2 < best.d2) best = { d2, d: c[i] + t * Math.sqrt(L2) };
  }
  return best.d2 < 60 * 60 ? best.d : null;
}

let liveCache = { at: 0, body: null };
async function liveVehicles(key, url = LIVE_URL) {
  load();
  if (Date.now() - liveCache.at < 10_000 && liveCache.body) return liveCache.body;
  const res = await fetch(url, { headers: { Authorization: key, 'User-Agent': 'aggie-map/0.1' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Swiftly answered ${res.status}`);
  const { transit_realtime: rt } = require('gtfs-realtime-bindings');
  const feed = rt.FeedMessage.decode(new Uint8Array(await res.arrayBuffer()));
  const now = davisNow();
  const vehicles = [];
  for (const e of feed.entity) {
    const v = e.vehicle;
    if (!v?.position) continue;
    const x = (v.position.longitude - LON0) * M_PER_LON;
    const z = -(v.position.latitude - LAT0) * M_PER_LAT;
    const trip = v.trip?.tripId ? tripById.get(v.trip.tripId) : null;
    const routeId = v.trip?.routeId || trip?.r;
    const route = pub.routes[routeId];
    let shape = null, d = null;
    if (trip) {
      d = snapToShape(trip.sh, x, z);
      if (d !== null) shape = trip.sh;
    } else if (route) {
      // No trip match: put the bus on whichever of its route's lines it is closest to.
      for (const sid of route.shapes) {
        const dd = snapToShape(sid, x, z);
        if (dd !== null && shape === null) { shape = sid; d = dd; }
      }
    }
    const has = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);
    const ts = Number(v.timestamp || 0);
    vehicles.push({
      id: v.vehicle?.id || e.id, label: v.vehicle?.label || null, route: routeId || '?', color: route?.color || '#c8102e',
      routeName: route?.name, trip: trip?.id || null, headsign: trip?.h || null,
      shape, d, d2: d, x: +x.toFixed(1), z: +z.toFixed(1),
      bearing: has(v.position, 'bearing') ? v.position.bearing : null, speed: has(v.position, 'speed') ? v.position.speed : null,
      next: trip && d !== null ? nextStop(trip, d, now.secs, true) : null,
      age: ts > 0 ? Math.max(0, Math.round(Date.now() / 1000 - ts)) : null,
    });
  }
  liveCache = { at: Date.now(), body: { source: 'live', simulated: false, time: now.secs, date: now.date, lookahead: LOOKAHEAD, vehicles, feed: sched.feed } };
  return liveCache.body;
}

// ---------------------------------------------------------------- stop arrivals

export function stopArrivals(stopId, at) {
  load();
  const now = davisNow(at);
  const services = servicesOn(now.date, now.weekday);
  const idx = pub.stops.findIndex((s) => s.id === stopId);
  if (idx < 0) return { arrivals: [] };
  const arrivals = [];
  for (const t of sched.trips) {
    if (!services.has(t.s)) continue;
    for (const r of t.st) {
      if (r[2] === idx && r[0] >= now.secs && r[0] <= now.secs + 3 * 3600) {
        arrivals.push({ route: t.r, color: pub.routes[t.r]?.color, headsign: t.h, time: r[0], in: r[0] - now.secs });
      }
    }
  }
  arrivals.sort((a, b) => a.time - b.time);
  return { stop: pub.stops[idx], time: now.secs, simulated: now.simulated, arrivals: arrivals.slice(0, 8) };
}

// ---------------------------------------------------------------- Vite plugin

export { liveVehicles };

export function unitransPlugin(env) {
  const handler = async (req, res, next) => {
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith('/api/unitrans/')) return next();
    const at = url.searchParams.get('at');
    let body;
    try {
      if (url.pathname === '/api/unitrans/vehicles') {
        const key = env.SWIFTLY_API_KEY;
        if (key && !at) {
          try {
            body = await liveVehicles(key, env.UNITRANS_RT_URL || LIVE_URL);
          } catch (err) {
            body = { ...scheduledVehicles(), liveError: String(err.message || err) };
          }
        } else {
          body = scheduledVehicles(at);
        }
      } else if (url.pathname === '/api/unitrans/stop') {
        body = stopArrivals(url.searchParams.get('id'), at);
      } else {
        return next();
      }
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(body));
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: String(err.message || err) }));
    }
  };
  return {
    name: 'unitrans-api',
    configureServer(server) { server.middlewares.use(handler); },
    configurePreviewServer(server) { server.middlewares.use(handler); },
  };
}
