// Unitrans buses on the map: route lines, stops with upcoming arrivals, and moving 3D buses.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { buildRibbons } from './campus.js';
import { createBusFactory } from './bus.js';

const BUS_SCALE = 1.7; // a little larger than life so buses read at campus zoom
const POLL_MS = 15_000;

// ---------------------------------------------------------------- geometry helpers

function shapeIndex(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, length: cum[cum.length - 1] };
}
function pointAt(s, d, out) {
  const { pts, cum } = s;
  d = Math.max(0, Math.min(s.length, d));
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= d) lo = mid; else hi = mid; }
  const seg = cum[hi] - cum[lo] || 1;
  const t = (d - cum[lo]) / seg;
  out.x = pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t;
  out.z = pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t;
  out.heading = Math.atan2(pts[hi][0] - pts[lo][0], pts[hi][1] - pts[lo][1]);
  return out;
}

// ---------------------------------------------------------------- main

export function createUnitrans({ scene, camera, controls, params, bounds, ui, flyTo }) {
  const group = new THREE.Group();
  scene.add(group);
  const routeGroup = new THREE.Group();
  group.add(routeGroup);
  const busGroup = new THREE.Group();
  group.add(busGroup);

  const at = params.get('at'); // e.g. ?at=08:30 replays the schedule at that time today
  const shot = params.has('shot');
  let info = null;            // public/unitrans.json
  const shapes = {};
  const routeMats = {};
  const vehicles = new Map(); // id -> state
  const stopPins = [];
  let state = { source: null, count: 0 };
  let selected = null;        // vehicle id
  let follow = false;
  let visible = true;
  const makeBus = createBusFactory(BUS_SCALE);
  const tmp = { x: 0, z: 0, heading: 0 };

  const pill = document.getElementById('transit');
  const pillText = document.getElementById('transit-text');
  const list = document.getElementById('transit-list');

  async function init() {
    info = await (await fetch('/unitrans.json')).json();
    for (const [id, pts] of Object.entries(info.shapes)) shapes[id] = shapeIndex(pts);
    // Route lines, one flat ribbon per route in its official colour.
    let order = 0;
    for (const [rid, r] of Object.entries(info.routes)) {
      const lines = r.shapes.map((sid) => ({ c: 'bus', w: 3.4, p: info.shapes[sid] }));
      const mat = new THREE.MeshBasicMaterial({
        color: r.color, transparent: true, opacity: 0.5, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40 - order,
      });
      const mesh = new THREE.Mesh(buildRibbons(lines, () => true), mat);
      mesh.position.y = 0.3;
      mesh.renderOrder = 60 + order++;
      routeMats[rid] = mat;
      routeGroup.add(mesh);
    }
    // Stops inside the map, as bus pins with arrivals on click.
    const [x0, z0, x1, z1] = bounds;
    for (const s of info.stops) {
      if (s.x < x0 || s.x > x1 || s.z < z0 || s.z > z1) continue;
      const el = document.createElement('div');
      el.className = 'pin stop';
      el.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 3h14a2 2 0 0 1 2 2v12a2 2 0 0 1-1 1.7V21h-3v-2H7v2H4v-2.3A2 2 0 0 1 3 17V5a2 2 0 0 1 2-2zm0 3v5h14V6zm2 8a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm10 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z"/></svg>';
      el.title = `${s.name} · ${s.routes.join(' ')}`;
      el.addEventListener('click', (e) => { e.stopPropagation(); openStop(s); });
      const obj = new CSS2DObject(el);
      obj.position.set(s.x, 5, s.z);
      group.add(obj);
      stopPins.push({ obj, el, s, show: true });
    }
    pill.addEventListener('click', () => { list.hidden = !list.hidden; renderList(); });
    await poll();
    if (!shot) setInterval(poll, POLL_MS);
  }

  // ---------------------------------------------------------------- data

  async function poll() {
    let body;
    try {
      body = await (await fetch(`/api/unitrans/vehicles${at ? `?at=${encodeURIComponent(at)}` : ''}`)).json();
    } catch {
      pillText.textContent = 'Unitrans · offline';
      pill.dataset.source = 'off';
      return;
    }
    const seen = new Set();
    for (const v of body.vehicles) {
      seen.add(v.id);
      let s = vehicles.get(v.id);
      if (!s) s = addVehicle(v);
      const sameShape = s.shape === v.shape && v.shape;
      const cur = s.shape ? currentD(s) : null;
      s.v = v;
      s.t = 0;
      s.dur = (body.lookahead || 15);
      if (v.shape && shapes[v.shape]) {
        s.from = sameShape && cur !== null && Math.abs(cur - v.d) < 600 ? cur : v.d;
        s.to = body.source === 'schedule' ? v.d2 : v.d;
        s.shape = v.shape;
      } else {
        s.shape = null;
        s.fromXZ = s.posKnown ? [s.mesh.position.x, s.mesh.position.z] : [v.x, v.z];
        s.toXZ = [v.x, v.z];
      }
      s.badge.style.background = v.color || '#c8102e';
      s.badge.textContent = v.route;
      s.mesh.userData.setSign(v.route, v.routeName);
      s.el.title = `${v.route} ${v.headsign || ''}`;
    }
    for (const [id, s] of vehicles) {
      if (!seen.has(id)) {
        busGroup.remove(s.mesh);
        s.label.element.remove();
        s.mesh.remove(s.label);
        vehicles.delete(id);
        if (selected === id) { selected = null; follow = false; }
      }
    }
    state = { source: body.source, count: body.vehicles.length, simulated: body.simulated, time: body.time, next: body.nextDeparture, liveError: body.liveError };
    const when = body.simulated ? ` (${fmtTime(body.time)})` : "";
    if (body.source === 'live') pillText.textContent = `Unitrans · ${state.count} buses live`;
    else if (state.count) pillText.textContent = `Unitrans · ${state.count} buses on schedule${when}`;
    else pillText.textContent = body.nextDeparture ? `Unitrans · first bus ${fmtTime(body.nextDeparture)}` : 'Unitrans · no service now';
    pill.dataset.source = body.source;
    if (!list.hidden) renderList();
    if (selected && vehicles.has(selected)) showBus(vehicles.get(selected), false);
  }

  function addVehicle(v) {
    const mesh = makeBus(v.id, v.route, v.routeName);
    mesh.userData.busId = v.id;
    const el = document.createElement('div');
    el.className = 'bus-tag';
    const badge = document.createElement('b');
    el.append(badge);
    el.addEventListener('click', (e) => { e.stopPropagation(); select(v.id); });
    const label = new CSS2DObject(el);
    label.position.set(0, mesh.userData.height + 2.5, 0);
    mesh.add(label);
    busGroup.add(mesh);
    const s = { mesh, label, el, badge, v, t: 0, dur: 15, from: 0, to: 0, shape: null, heading: 0, posKnown: false };
    vehicles.set(v.id, s);
    return s;
  }

  function currentD(s) {
    const k = Math.min(1, s.t / s.dur);
    return s.from + (s.to - s.from) * k;
  }

  // ---------------------------------------------------------------- per frame

  function update(dt) {
    if (!info) return;
    const placed = [];
    for (const s of vehicles.values()) {
      s.t += dt;
      let x, z, heading;
      if (s.shape) {
        pointAt(shapes[s.shape], currentD(s), tmp);
        ({ x, z, heading } = tmp);
      } else {
        const k = Math.min(1, s.t / s.dur);
        x = s.fromXZ[0] + (s.toXZ[0] - s.fromXZ[0]) * k;
        z = s.fromXZ[1] + (s.toXZ[1] - s.fromXZ[1]) * k;
        heading = s.v.bearing !== null && s.v.bearing !== undefined ? (s.v.bearing * Math.PI) / 180 : s.heading;
        // GTFS bearing is clockwise from north; map z points south, x east.
        if (s.v.bearing !== null && s.v.bearing !== undefined) heading = Math.PI - heading;
      }
      if (!s.posKnown) { s.heading = heading; s.posKnown = true; }
      let dh = heading - s.heading;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      s.heading += dh * Math.min(1, dt * 6);
      // Buses waiting at the same terminal share one point on the route line, so park them side by side, three to a row.
      const slot = placed.filter((q) => Math.hypot(q.x - x, q.z - z) < 20 && Math.cos(q.heading - heading) > 0.5).length;
      placed.push({ x, z, heading });
      const side = (slot % 3) * 5.6, behind = Math.floor(slot / 3) * 25;
      const ease = s.parked ? Math.min(1, dt * 1.5) : 1;
      s.parked ||= { side, behind };
      s.parked.side += (side - s.parked.side) * ease;
      s.parked.behind += (behind - s.parked.behind) * ease;
      const sin = Math.sin(s.heading), cos = Math.cos(s.heading);
      x += -cos * s.parked.side - sin * s.parked.behind;
      z += sin * s.parked.side - cos * s.parked.behind;
      const dx = x - s.mesh.position.x, dz = z - s.mesh.position.z;
      s.mesh.position.set(x, 0.15, z);
      s.mesh.rotation.y = s.heading;
      if (follow && selected === s.v.id) {
        controls.target.x += dx; controls.target.z += dz;
        camera.position.x += dx; camera.position.z += dz;
      }
    }
    // Stop pins only when close.
    if ((update.n = (update.n || 0) + 1) % 6 === 0) {
      for (const p of stopPins) {
        const show = visible && camera.position.distanceTo(p.obj.position) < 420;
        if (show !== p.show) { p.el.classList.toggle('hidden-label', !show); p.show = show; }
      }
    }
  }

  // ---------------------------------------------------------------- interaction

  function select(id, fly = true) {
    const s = vehicles.get(id);
    if (!s) return;
    selected = id;
    setHighlight(s.v.route);
    showBus(s, true);
    if (fly) {
      flyTo(s.mesh.position.clone().setY(0), 220);
      follow = true;
    }
  }
  function showBus(s, fresh) {
    const v = s.v;
    const where = v.next ? `Next stop: ${v.next.name}, ${v.next.eta < 60 ? 'arriving now' : `in ${Math.round(v.next.eta / 60)} min`}` : 'Next stop unknown';
    const how = state.source === 'live'
      ? `Live GPS from Unitrans${v.age !== null && v.age !== undefined ? `, updated ${v.age}s ago` : ''}`
      : `Estimated from the published schedule${state.simulated ? ` (replaying ${fmtTime(state.time)})` : ''}; live GPS not connected`;
    ui.openCard(`Unitrans · Route ${v.route}`, v.headsign || v.routeName || `Route ${v.route}`, where, [
      { name: v.routeName || `Route ${v.route}`, sub: how },
    ], { keepSelection: !fresh, onClose: () => { selected = null; follow = false; setHighlight(null); } });
  }
  async function openStop(s) {
    ui.openCard('Unitrans stop', s.name, `Routes ${s.routes.join(', ')} · loading arrivals…`, [], { onClose: () => setHighlight(null) });
    flyTo(new THREE.Vector3(s.x, 0, s.z), 260);
    try {
      const r = await (await fetch(`/api/unitrans/stop?id=${encodeURIComponent(s.id)}${at ? `&at=${encodeURIComponent(at)}` : ''}`)).json();
      const rows = r.arrivals.map((a) => ({
        name: `${a.route} · ${a.headsign}`,
        sub: `${fmtTime(a.time)} (${a.in < 60 ? 'now' : `in ${Math.round(a.in / 60)} min`}) · scheduled`,
        color: a.color,
      }));
      ui.openCard('Unitrans stop', s.name, rows.length ? `Routes ${s.routes.join(', ')}` : `Routes ${s.routes.join(', ')} · no buses in the next 3 hours`, rows, { onClose: () => setHighlight(null) });
    } catch {
      ui.openCard('Unitrans stop', s.name, `Routes ${s.routes.join(', ')} · arrivals unavailable`, []);
    }
  }
  function setHighlight(rid) {
    for (const [id, m] of Object.entries(routeMats)) m.opacity = rid ? (id === rid ? 0.95 : 0.12) : 0.5;
  }
  function renderList() {
    const counts = {};
    for (const s of vehicles.values()) counts[s.v.route] = (counts[s.v.route] || 0) + 1;
    const ids = Object.keys(counts).sort();
    const note = document.createElement('div');
    note.className = 'transit-note';
    note.textContent = state.source === 'live'
      ? 'Live GPS positions from Unitrans.'
      : `Positions estimated from the Unitrans schedule${info?.feed?.version ? ` (${info.feed.version})` : ''}. Live GPS needs a Swiftly API key.`;
    const rows = ids.map((rid) => {
      const b = document.createElement('button');
      b.className = 'transit-row';
      const chip = document.createElement('b');
      chip.textContent = rid;
      chip.style.background = info.routes[rid]?.color || '#c8102e';
      const name = document.createElement('span');
      name.textContent = info.routes[rid]?.name || '';
      const n = document.createElement('i');
      n.textContent = `${counts[rid]} bus${counts[rid] > 1 ? 'es' : ''}`;
      b.append(chip, name, n);
      b.addEventListener('click', () => {
        const first = [...vehicles.values()].find((s) => s.v.route === rid);
        if (first) select(first.v.id);
      });
      return b;
    });
    if (!ids.length) {
      const empty = document.createElement('div');
      empty.className = 'transit-note';
      empty.textContent = state.next ? `No buses running right now. First bus at ${fmtTime(state.next)}.` : 'No buses running right now.';
      rows.push(empty);
    }
    list.replaceChildren(...rows, note);
  }

  function pick(raycaster) {
    const hit = raycaster.intersectObjects(busGroup.children, false)[0];
    if (!hit) return false;
    select(hit.object.userData.busId, false);
    follow = true;
    return true;
  }
  function setVisible(on) {
    visible = on;
    group.visible = on;
    for (const p of stopPins) { p.el.classList.toggle('hidden-label', !on); p.show = on; }
    for (const s of vehicles.values()) s.el.style.display = on ? '' : 'none';
  }

  controls.addEventListener('start', () => { follow = false; });
  const ready = init();
  return { ready, update, pick, setVisible, select, vehicles, stopFollow: () => { follow = false; } };
}

export function fmtTime(secs) {
  const h = Math.floor(secs / 3600) % 24, m = Math.floor((secs % 3600) / 60);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
