// Campus life: students walking, cycling and riding e-scooters along the real path network.
// Agents wander the OpenStreetMap paths, keep to the right, prefer going straight at junctions,
// and thin out at night. Everything is instanced, so hundreds of agents cost a few draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SCALE = 2.3;                         // larger than life so people read at campus zoom, like the buses
const CENTER = { x: 280, z: 0 }, RADIUS = 850; // the campus core the agents stay in
const TYPES = {
  walker: { count: 1400, speed: [1.1, 1.6], lane: [0.5, 1.6], allow: { foot: 4, bike: 1 } },
  bike: { count: 650, speed: [4.0, 6.5], lane: [1.0, 1.4], allow: { bike: 5, road: 1.5, foot: 0.6 } },
  scooter: { count: 140, speed: [5.0, 6.8], lane: [0.8, 1.2], allow: { bike: 5, road: 1.5, foot: 0.4 } },
};
// Shirt colours: lots of Aggie navy and gold, plus everyday colours.
const SHIRTS = ['#022851', '#022851', '#ffbf00', '#f2f2f2', '#2b2b2b', '#7a8590', '#b33a3a', '#2f7d6d', '#8a4fa3', '#d9822b', '#4a6fa5', '#e6d3b3'];
// Shared e-scooter body colour (easy to change to match a real fleet).
const SCOOTER_COLOR = '#2fbf71';

// ---------------------------------------------------------------- models (front faces +z, feet at y = 0)

function part(geo, color, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0 } = {}) {
  if (ry) geo.rotateY(ry);
  if (rx) geo.rotateX(rx);
  if (rz) geo.rotateZ(rz);
  geo.translate(x, y, z);
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const c = new THREE.Color(color);
  const arr = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) { arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const finish = (parts) => mergeGeometries(parts, false).scale(SCALE, SCALE, SCALE);

const SKIN = '#c99a76', PANTS = '#3b4352', HAIR = '#2d2520', DARK = '#23272d';
export function walkerGeos() {
  const base = finish([
    part(box(0.14, 0.82, 0.18), PANTS, { x: -0.1, y: 0.41 }),
    part(box(0.14, 0.82, 0.18), PANTS, { x: 0.1, y: 0.41 }),
    part(new THREE.IcosahedronGeometry(0.13, 1), SKIN, { y: 1.62 }),
    part(box(0.27, 0.09, 0.27), HAIR, { y: 1.73, z: -0.02 }),
    part(box(0.3, 0.36, 0.16), '#4a5260', { y: 1.2, z: -0.2 }),   // backpack
  ]);
  const shirt = finish([part(box(0.42, 0.62, 0.24), '#ffffff', { y: 1.14 })]);
  return { base, shirt };
}
export function bikeGeos() {
  const wheel = () => new THREE.TorusGeometry(0.33, 0.045, 5, 12);
  const base = finish([
    part(wheel(), DARK, { y: 0.34, z: 0.56, ry: Math.PI / 2 }),
    part(wheel(), DARK, { y: 0.34, z: -0.56, ry: Math.PI / 2 }),
    part(box(0.05, 0.05, 1.05), '#8c96a0', { y: 0.62 }),
    part(box(0.05, 0.5, 0.05), '#8c96a0', { y: 0.55, z: -0.18 }),
    part(box(0.5, 0.04, 0.04), DARK, { y: 1.02, z: 0.45 }),
    part(box(0.13, 0.62, 0.16), PANTS, { x: -0.1, y: 0.62, z: -0.05 }),
    part(box(0.13, 0.62, 0.16), PANTS, { x: 0.1, y: 0.62, z: -0.05 }),
    part(new THREE.IcosahedronGeometry(0.13, 1), SKIN, { y: 1.68, z: 0.12 }),
    part(new THREE.SphereGeometry(0.16, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), '#e9edf1', { y: 1.72, z: 0.12 }), // helmet
  ]);
  const shirt = finish([part(box(0.4, 0.6, 0.24), '#ffffff', { y: 1.22, z: 0.02, rx: 0.32 })]);
  return { base, shirt };
}
export function scooterGeos() {
  const wheel = () => new THREE.CylinderGeometry(0.11, 0.11, 0.06, 10);
  const base = finish([
    part(box(0.2, 0.07, 0.85), SCOOTER_COLOR, { y: 0.14 }),
    part(box(0.06, 1.0, 0.06), DARK, { y: 0.65, z: 0.42, rx: -0.12 }),
    part(box(0.5, 0.05, 0.05), DARK, { y: 1.13, z: 0.48 }),
    part(wheel(), DARK, { y: 0.11, z: 0.42, rz: Math.PI / 2 }),
    part(wheel(), DARK, { y: 0.11, z: -0.4, rz: Math.PI / 2 }),
    part(box(0.13, 0.8, 0.16), PANTS, { x: -0.08, y: 0.58, z: 0.05 }),
    part(box(0.13, 0.8, 0.16), PANTS, { x: 0.08, y: 0.58, z: -0.12 }),
    part(new THREE.IcosahedronGeometry(0.13, 1), SKIN, { y: 1.72 }),
    part(box(0.27, 0.09, 0.27), HAIR, { y: 1.83, z: -0.02 }),
  ]);
  const shirt = finish([part(box(0.42, 0.6, 0.24), '#ffffff', { y: 1.27 })]);
  return { base, shirt };
}

// ---------------------------------------------------------------- path graph

function buildGraph(lines) {
  const nodes = [];
  const index = new Map();
  const nodeAt = (p) => {
    const key = `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
    let id = index.get(key);
    if (id === undefined) {
      id = nodes.length;
      index.set(key, id);
      nodes.push({ x: p[0], z: p[1], edges: [] });
    }
    return id;
  };
  const segments = { foot: [], bike: [], road: [] };
  for (const ln of lines) {
    if (!(ln.c in segments) || ln.hi) continue;
    for (let i = 0; i < ln.p.length - 1; i++) {
      const a = nodeAt(ln.p[i]), b = nodeAt(ln.p[i + 1]);
      if (a === b) continue;
      const inA = Math.hypot(nodes[a].x - CENTER.x, nodes[a].z - CENTER.z) < RADIUS;
      const inB = Math.hypot(nodes[b].x - CENTER.x, nodes[b].z - CENTER.z) < RADIUS;
      if (!inA || !inB) continue;
      nodes[a].edges.push({ to: b, c: ln.c });
      nodes[b].edges.push({ to: a, c: ln.c });
      segments[ln.c].push([a, b]);
    }
  }
  return { nodes, segments };
}

// ---------------------------------------------------------------- main

export function createTraffic(scene, lines) {
  const { nodes, segments } = buildGraph(lines);
  const group = new THREE.Group();
  scene.add(group);
  const baseMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const shirtMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const geos = { walker: walkerGeos(), bike: bikeGeos(), scooter: scooterGeos() };
  const kinds = {};
  let seed = 12345;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pickRange = ([a, b]) => a + (b - a) * rand();

  for (const [type, cfg] of Object.entries(TYPES)) {
    const base = new THREE.InstancedMesh(geos[type].base, baseMat, cfg.count);
    const shirt = new THREE.InstancedMesh(geos[type].shirt, shirtMat, cfg.count);
    const pool = Object.keys(cfg.allow).flatMap((c) => segments[c]);
    const agents = [];
    for (let i = 0; i < cfg.count && pool.length; i++) {
      const [a, b] = pool[Math.floor(rand() * pool.length)];
      const ag = {
        from: a, to: b, s: rand(), speed: pickRange(cfg.speed), lane: pickRange(cfg.lane),
        heading: 0, phase: rand() * 10, len: 1,
      };
      ag.len = Math.max(0.01, Math.hypot(nodes[b].x - nodes[a].x, nodes[b].z - nodes[a].z));
      ag.s *= ag.len;
      agents.push(ag);
      shirt.setColorAt(i, new THREE.Color(SHIRTS[Math.floor(rand() * SHIRTS.length)]));
    }
    shirt.instanceColor.needsUpdate = true;
    for (const m of [base, shirt]) {
      m.castShadow = true;
      m.receiveShadow = false;
      m.frustumCulled = false; // agents move every frame; the bounding sphere would go stale
      group.add(m);
    }
    kinds[type] = { cfg, base, shirt, agents };
  }

  function nextNode(ag, cfg) {
    const here = nodes[ag.to];
    const dx = here.x - nodes[ag.from].x, dz = here.z - nodes[ag.from].z;
    const dl = Math.hypot(dx, dz) || 1;
    let total = 0;
    const options = [];
    for (const e of here.edges) {
      const w0 = cfg.allow[e.c];
      if (!w0 || e.to === ag.from) continue;
      const n = nodes[e.to];
      const ex = n.x - here.x, ez = n.z - here.z;
      const cos = (ex * dx + ez * dz) / ((Math.hypot(ex, ez) || 1) * dl);
      const w = w0 * (0.25 + Math.max(0, cos) * 2.5); // mostly carry straight on
      options.push([e.to, w]);
      total += w;
    }
    if (!options.length) return ag.from; // dead end: turn around
    let r = rand() * total;
    for (const [to, w] of options) { if ((r -= w) <= 0) return to; }
    return options[options.length - 1][0];
  }

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  let clock = 0, density = 1;

  function update(dt) {
    if (!group.visible) return;
    clock += dt;
    for (const [type, k] of Object.entries(kinds)) {
      const { cfg, base, shirt, agents } = k;
      const shown = Math.floor(agents.length * density);
      for (let i = 0; i < shown; i++) {
        const ag = agents[i];
        ag.s += ag.speed * dt;
        let guard = 0;
        while (ag.s >= ag.len && guard++ < 8) {
          ag.s -= ag.len;
          const nxt = nextNode(ag, cfg);
          ag.from = ag.to;
          ag.to = nxt;
          ag.len = Math.max(0.01, Math.hypot(nodes[nxt].x - nodes[ag.from].x, nodes[nxt].z - nodes[ag.from].z));
        }
        const a = nodes[ag.from], b = nodes[ag.to];
        const t = Math.min(1, ag.s / ag.len);
        const dx = (b.x - a.x) / ag.len, dz = (b.z - a.z) / ag.len;
        const target = Math.atan2(dx, dz);
        let dh = target - ag.heading;
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        ag.heading += dh * Math.min(1, dt * (type === 'walker' ? 8 : 5));
        // Keep right: offset to the right of the direction of travel.
        const x = a.x + (b.x - a.x) * t - dz * ag.lane;
        const z = a.z + (b.z - a.z) * t + dx * ag.lane;
        const bob = type === 'walker' ? Math.abs(Math.sin((clock + ag.phase) * 6.5)) * 0.05 * SCALE : 0;
        pos.set(x, 0.15 + bob, z);
        q.setFromAxisAngle(up, ag.heading);
        m.compose(pos, q, sc);
        base.setMatrixAt(i, m);
        shirt.setMatrixAt(i, m);
      }
      base.count = shirt.count = shown;
      base.instanceMatrix.needsUpdate = true;
      shirt.instanceMatrix.needsUpdate = true;
    }
  }

  return {
    group,
    update,
    counts: () => Object.fromEntries(Object.entries(kinds).map(([t, k]) => [t, k.base.count])),
    where(type, i = 0) { const ag = kinds[type].agents[i]; const a = nodes[ag.from], b = nodes[ag.to], t = ag.s / ag.len; return [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t]; },
    setNight(n) { density = 1 - 0.75 * n; }, // campus empties out after dark
    setVisible(on) { group.visible = on; },
  };
}
