// The gap planner panel: asks /api/plan, lists the stops that fit and draws the chosen route on the map.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { buildRibbons, buildJoints } from './campus.js';

const THERE = '#0b63ce', BACK = '#d9480f';

function h(tag, props = {}, ...kids) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  return el;
}

export function createPlanner({ scene, params, flyTo, closeCard, buildings }) {
  const form = document.getElementById('ask');
  const input = document.getElementById('ask-text');
  const go = document.getElementById('ask-go');
  const panel = document.getElementById('plan');
  const at = params.get('at');
  const group = new THREE.Group();
  scene.add(group);
  let plan = null, picked = 0, turn = 0, dot = null, clock = 0;

  const names = new Set(buildings.filter((b) => b.name).map((b) => b.name));

  // ---------------------------------------------------------------- asking

  async function ask(body) {
    const mine = ++turn;
    go.disabled = true;
    go.textContent = '…';
    document.body.classList.add('planning');
    panel.hidden = false;
    panel.classList.add('busy');
    if (!plan) panel.replaceChildren(h('p', { className: 'plan-note', textContent: 'Checking routes and opening hours…' }));
    let reply;
    try {
      const res = await fetch(`/api/plan${at ? `?at=${encodeURIComponent(at)}` : ''}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
      });
      reply = await res.json();
    } catch {
      reply = { error: "Couldn't reach the planner. Check that the server is running, then try again." };
    }
    if (mine !== turn) return; // a newer question is already on its way
    go.disabled = false;
    go.textContent = 'Plan';
    panel.classList.remove('busy');
    closeCard();
    if (reply.error) {
      plan = null;
      clearRoute();
      panel.replaceChildren(closer(), h('p', { className: 'plan-note', textContent: reply.error }));
      return;
    }
    plan = reply;
    picked = 0;
    render();
    if (plan.options.length) showRoute(plan.options[0]);
    else clearRoute();
  }

  function change(part) {
    const { minutes, mode, from, to, want, cuisine, takeaway } = plan.request;
    ask({ request: { minutes, mode, from, to, want, cuisine, takeaway, ...part } });
  }

  function close() {
    turn++;
    plan = null;
    panel.hidden = true;
    go.disabled = false;
    go.textContent = 'Plan';
    document.body.classList.remove('planning');
    clearRoute();
  }

  // ---------------------------------------------------------------- panel

  const closer = () => h('button', { type: 'button', className: 'card-close', ariaLabel: 'Close plan', textContent: '×', onclick: close });

  function placeField(label, key) {
    const el = h('input', { value: plan.request[key], ariaLabel: label });
    el.setAttribute('list', 'building-names');
    el.addEventListener('focus', () => el.select());
    el.addEventListener('change', () => { if (names.has(el.value)) change({ [key]: el.value }); else el.value = plan.request[key]; });
    return h('label', { className: 'field wide' }, h('span', { textContent: label }), el);
  }
  function choice(label, key, options) {
    const el = h('select', { ariaLabel: label }, ...options.map(([value, text]) => h('option', { value: String(value), textContent: text })));
    el.value = String(plan.request[key]);
    el.addEventListener('change', () => change({ [key]: key === 'minutes' ? +el.value : key === 'takeaway' ? el.value === 'true' : el.value }));
    return h('label', { className: 'field' }, el);
  }

  function option(o, i) {
    const on = i === picked;
    const bike = plan.request.mode === 'bike';
    const title = h('span', { className: 'opt-title' }, h('b', { textContent: o.name }), h('i', { textContent: `${o.total} min` }));
    const hours = h('span', { className: `opt-hours ${o.hours.state}`, textContent: o.hours.state === 'open' ? `Open: ${o.hours.text.replace(/^open /, '')}` : 'Opening hours not confirmed' });
    const btn = h('button', { type: 'button', className: 'opt', ariaPressed: String(on), onclick: () => { picked = i; render(); showRoute(o); } }, title, hours);
    if (!on) return h('li', {}, btn);
    const verb = bike ? 'Bike' : 'Walk';
    const step = (time, text, cls = '') => h('li', { className: cls }, h('time', { textContent: time }), h('span', { textContent: text }));
    const dist = (m) => `${Math.max(0.1, m / 1609).toFixed(1)} mi`;
    const steps = h('ol', { className: 'steps' },
      step(o.times.start, `${verb} from ${plan.from.name} · ${o.there} min, ${dist(o.thereMetres)}`, 'there'),
      step(o.times.arrive, `${o.style === 'go' ? 'Order to go' : 'Order and sit down'} · about ${o.stop} min`),
      step(o.times.leave, `${verb} to ${plan.to.name} · ${o.back} min, ${dist(o.backMetres)}`, 'back'),
      step(o.times.end, `There with ${o.spare} min to spare`, 'done'));
    const small = [bike && `Includes ${o.lock} min to lock up.`, o.note && `${o.note}.`].filter(Boolean).join(' ');
    let source = null;
    if (o.hours.state === 'open') {
      source = o.hours.official
        ? h('a', { href: o.hours.source, target: '_blank', rel: 'noopener', textContent: `Hours checked ${o.hours.checkedOn}` })
        : h('span', { textContent: 'Hours from OpenStreetMap; worth a quick check.' });
    }
    return h('li', { className: 'on' }, btn, steps, h('p', { className: 'opt-small' }, small && `${small} `, source));
  }

  function render() {
    const r = plan.request;
    const mins = [...new Set([15, 20, 30, 45, 60, 75, 90, 120, r.minutes])].sort((x, y) => x - y);
    const n = plan.options.length;
    const reader = plan.reader.by === 'nexus' ? `Read by Nexus Auto (${plan.reader.model}) in ${(plan.reader.ms / 1000).toFixed(1)} s`
      : plan.reader.by === 'rules' ? 'Nexus is unavailable, so I used simple keyword reading. Check the details above.' : null;
    const food = r.cuisine.length ? ` (${r.cuisine.join(', ').replace(/_/g, ' ')})` : '';
    panel.replaceChildren(
      closer(),
      h('h2', { textContent: n ? `Be there by ${plan.due}` : 'Nothing fits this gap' }),
      h('p', { className: 'plan-when', textContent: `${plan.now.simulated ? 'Replaying' : 'Planning from'} ${plan.now.label}` }),
      h('div', { className: 'fields' },
        placeField('From', 'from'), placeField('To', 'to'),
        choice('Time', 'minutes', mins.map((m) => [m, `${m} min`])),
        choice('By', 'mode', [['walk', 'Walking'], ['bike', 'Bike']]),
        choice('For', 'want', [['meal', `Food${r.want === 'meal' ? food : ''}`], ['coffee', 'Coffee'], ['snack', 'Snack']]),
        choice('Style', 'takeaway', [['false', 'Sit down'], ['true', 'To go']])),
      ...plan.notes.map((t) => h('p', { className: 'plan-note', textContent: t })),
      n ? h('ul', { className: 'opts' }, ...plan.options.map(option))
        : h('p', { className: 'plan-note', textContent: 'Try more time, a bike, or food to go.' }),
      plan.ruledOut.length ? h('details', { open: !n }, h('summary', { textContent: `Why not somewhere else? ${plan.checked} places checked` }),
        h('ul', { className: 'ruled' }, ...plan.ruledOut.map((o) => h('li', {}, h('b', { textContent: o.name }), ` ${o.why}`)))) : null ?? '',
      h('p', { className: 'plan-foot', textContent: `Every plan keeps at least ${plan.buffer} spare minutes. Travel and queue times are estimates.${reader ? ` ${reader}.`.replace('..', '.') : ''}` }),
    );
    panel.scrollTop = 0;
  }

  // ---------------------------------------------------------------- route on the map

  function clearRoute() {
    for (const o of [...group.children]) {
      group.remove(o);
      if (o.isCSS2DObject) o.element.remove();
      else { o.geometry.dispose(); o.material.dispose(); }
    }
    dot = null;
    scene.fog.near = 1400;
    scene.fog.far = 4200;
  }
  function line(points, color, width, order) {
    // One short ribbon per segment with a round joint at each corner, so sharp turns stay an even width.
    const item = points.slice(1).map((p, i) => ({ c: 'route', w: width, p: [points[i], p] }));
    const mat = () => new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide, toneMapped: false });
    for (const geo of [buildRibbons(item, () => true), buildJoints(item, () => true)]) {
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, mat());
      mesh.position.y = 0.6;
      mesh.renderOrder = order;
      group.add(mesh);
    }
  }
  function flag(x, z, text, cls) {
    const obj = new CSS2DObject(h('div', { className: `flag ${cls}`, textContent: text }));
    obj.position.set(x, 8, z);
    obj.center.set(0.5, 1);
    group.add(obj);
  }
  function showRoute(o) {
    clearRoute();
    const same = plan.from.name === plan.to.name;
    line(o.paths.back, '#ffffff', 11, 200); line(o.paths.there, '#ffffff', 11, 200);
    line(o.paths.back, BACK, 6, 201); line(o.paths.there, THERE, 6, 202);
    flag(plan.from.x, plan.from.z, window.innerWidth < 640 ? 'Start' : same ? `Start and end: ${plan.from.name}` : `Start: ${plan.from.name}`, 'start');
    if (!same) flag(plan.to.x, plan.to.z, window.innerWidth < 640 ? 'Next' : `Next: ${plan.to.name}`, 'end');
    flag(o.x, o.z, o.name, 'stop');
    const pts = [...o.paths.there, ...o.paths.back];
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(7, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffbf00', depthTest: false, transparent: true, toneMapped: false }));
    mesh.renderOrder = 203;
    group.add(mesh);
    dot = { mesh, pts, cum };
    clock = 0;
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const wide = window.innerWidth > 800;
    const aspect = (window.innerWidth - (wide ? 380 : 0)) / window.innerHeight;
    const dist = Math.min(3100, Math.max(420, Math.max((x1 - x0) / aspect, (z1 - z0) * (wide ? 1 : 2)) * (wide ? 2.35 : 2.9) + 200));
    scene.fog.near = Math.max(1400, dist * 1.3); // keep far-off routes out of the haze
    scene.fog.far = Math.max(4200, dist * 3);
    // Aim left of the route on wide screens so the panel doesn't cover it.
    const shift = wide ? dist * 0.574 * (190 / window.innerHeight) : 0;
    const lift = wide ? -dist * 0.02 : -dist * 0.17; // on phones the panel fills the top, so keep the route low
    flyTo(new THREE.Vector3((x0 + x1) / 2 - shift, 0, (z0 + z1) / 2 + lift), dist, new THREE.Vector3(0, 0.82, 0.57));
  }
  function update(dt) {
    if (!dot) return;
    const total = dot.cum[dot.cum.length - 1];
    clock = (clock + dt / 9) % 1;
    const d = clock * total;
    let i = 1;
    while (i < dot.cum.length - 1 && dot.cum[i] < d) i++;
    const k = (d - dot.cum[i - 1]) / (dot.cum[i] - dot.cum[i - 1] || 1);
    const [ax, az] = dot.pts[i - 1], [bx, bz] = dot.pts[i];
    dot.mesh.position.set(ax + (bx - ax) * k, 0.7, az + (bz - az) * k);
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) { input.focus(); return; }
    input.blur();
    ask({ text });
  });
  return { update, close };
}
