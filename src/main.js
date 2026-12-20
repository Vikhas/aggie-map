import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { HorizontalTiltShiftShader } from 'three/addons/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from 'three/addons/shaders/VerticalTiltShiftShader.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import {
  buildBuildings, makeBuildingMaterial, buildAreas, buildRibbons, buildJoints, dashLines,
  buildTrees, buildStreetLights, buildSigns, GROUND_COLORS,
} from './campus.js';
import { createUnitrans } from './unitrans.js';
import { createTraffic } from './traffic.js';
import { createPlanner } from './planner.js';
import { createLife } from './life.js';
import { createWeather } from './weather.js';
import { createSky } from './sky.js';

const params = new URLSearchParams(location.search);
const QUALITY = params.get('quality') || 'high'; // high | low
const LANDMARKS = {
  'Memorial Union': 'MU', 'Shields Library': 'Library', 'Mrak Hall': 'Mrak', 'Mondavi Center': 'Mondavi',
  'Activities and Recreation Center': 'ARC', 'Segundo Dining Commons': 'Dining', 'Tercero Commons': 'Dining',
  'Silo': 'Silo', 'Teaching and Learning Complex': 'TLC', 'Social Sciences & Humanities Building': 'SS&H',
  'Wellman Hall': 'Wellman', 'Jan Shrem and Maria Manetti Shrem Museum of Art': 'Museum',
  'Student Community Center': 'SCC', 'Sproul Hall': 'Sproul', 'Giedt Hall': 'Giedt', 'Kemper Hall': 'Kemper',
};
const SHORT_NAMES = { 'Jan Shrem and Maria Manetti Shrem Museum of Art': 'Manetti Shrem Museum' };
const HOME = { target: new THREE.Vector3(290, 0, -40), offset: new THREE.Vector3(-300, 360, 470) };

// ---------------------------------------------------------------- renderer & scene

const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('shot') });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY === 'high' ? 2 : 1.25));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
app.appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.setSize(window.innerWidth, window.innerHeight);
labelRenderer.domElement.style.position = 'fixed';
labelRenderer.domElement.style.inset = '0';
labelRenderer.domElement.style.pointerEvents = 'none';
app.appendChild(labelRenderer.domElement);

const DAY_SKY = new THREE.Color('#b9d2ea');   // horizon haze; the sky dome fades up to blue
const NIGHT_SKY = new THREE.Color('#142036');
const scene = new THREE.Scene();
scene.background = DAY_SKY.clone();
scene.fog = new THREE.Fog(DAY_SKY.clone(), 1900, 5600);

const camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 10, 9000);
camera.position.set(0, 2600, 2600);

const controls = new MapControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.screenSpacePanning = false;
controls.minDistance = 70;
controls.maxDistance = 3200;
controls.maxPolarAngle = 1.38; // low enough to see the horizon and sky
controls.zoomToCursor = true;

// Lights
const hemi = new THREE.HemisphereLight('#f4f8ff', '#b8a487', 1.25);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff0d8', 3.1);
const SUN_DIR = new THREE.Vector3(0.66, 0.62, 0.12).normalize();
sun.castShadow = true;
sun.shadow.mapSize.set(QUALITY === 'high' ? 4096 : 2048, QUALITY === 'high' ? 4096 : 2048);
sun.shadow.camera.left = -700; sun.shadow.camera.right = 700;
sun.shadow.camera.top = 700; sun.shadow.camera.bottom = -700;
sun.shadow.camera.near = 100; sun.shadow.camera.far = 4000;
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
sun.shadow.radius = 3;
scene.add(sun, sun.target);

// Weather follows the National Weather Service forecast; ?wx=rain (or the Layers menu) overrides it for demos.
const weather = createWeather({ scene, controls, sun, hemi });
const sky = createSky(scene);
if (params.get('wx')) { weather.setMode(params.get('wx')); document.getElementById('wx-mode').value = params.get('wx'); }
document.getElementById('wx-mode').addEventListener('change', (e) => weather.setMode(e.target.value));

// ---------------------------------------------------------------- post-processing

const size = new THREE.Vector2(window.innerWidth, window.innerHeight);
const rt = new THREE.WebGLRenderTarget(size.x * renderer.getPixelRatio(), size.y * renderer.getPixelRatio(), {
  type: THREE.HalfFloatType, samples: 4,
});
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
let gtao = null;
if (QUALITY === 'high') {
  gtao = new GTAOPass(scene, camera, size.x, size.y);
  gtao.updateGtaoMaterial({ radius: 9, distanceExponent: 1.6, thickness: 6, scale: 1.15, samples: 16 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
  gtao.blendIntensity = 0.85;
  composer.addPass(gtao);
}
const bloom = new UnrealBloomPass(size, 0.0, 0.5, 0.9);
bloom.enabled = false;
composer.addPass(bloom);
composer.addPass(new OutputPass());
const tiltH = new ShaderPass(HorizontalTiltShiftShader);
const tiltV = new ShaderPass(VerticalTiltShiftShader);
composer.addPass(tiltH);
composer.addPass(tiltV);
function setTilt() {
  const w = window.innerWidth, h = window.innerHeight;
  tiltH.uniforms.h.value = 2.2 / w;
  tiltV.uniforms.v.value = 2.2 / h;
  tiltH.uniforms.r.value = tiltV.uniforms.r.value = 0.48;
}
setTilt();

// ---------------------------------------------------------------- campus

const buildingUniforms = { uNight: { value: 0 }, uSel: { value: -1 } };
let data, unitrans, traffic, planner, life, buildingMesh, trees, signs, streetLights, bikeMat, roadMarkings = [];
const ROAD_COLORS = {
  foot: '#f6f1e7', curb: '#f4f1ea', road: '#7b7f88', arterial: '#6c7079', highway: '#61656d',
  bike: '#3f9f8f', bikeEdge: '#e9f4ef', bikeHighlight: '#0fc4af', centre: '#f2c94c', bikeLine: '#f7f4ea',
};
const labels = [];
const pins = [];

async function init() {
  data = await (await fetch('/campus.json')).json();

  // Ground plane writes depth and catches shadows; flat layers sit just above it.
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(14000, 14000).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#e8dcc6', roughness: 1 }),
  );
  ground.receiveShadow = true;
  scene.add(ground);

  let order = 1;
  const flat = (geometry, color, opts = {}) => {
    const mat = new THREE.MeshStandardMaterial({
      color, roughness: opts.rough ?? 0.95, metalness: 0, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1 - order * 0.1, polygonOffsetUnits: -4 - order,
          });
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.y = 0.12;
    mesh.receiveShadow = true;
    mesh.renderOrder = order++;
    scene.add(mesh);
    return mesh;
  };

  const areas = buildAreas(data.areas);
  const AREA_ORDER = ['farmland', 'meadow', 'orchard', 'wood', 'grass', 'garden', 'dirt', 'parking', 'plaza', 'water', 'pitch', 'track', 'pool'];
  areas.sort((a, b) => AREA_ORDER.indexOf(a.type) - AREA_ORDER.indexOf(b.type));
  for (const a of areas) {
    if (a.type === 'water' || a.type === 'pool') continue;
    flat(a.geometry, GROUND_COLORS[a.type]);
  }
  const water = (f) => f.c === 'water';
  flat(buildRibbons(data.lines, water), GROUND_COLORS.water, { rough: 0.25 });
  for (const a of areas) if (a.type === 'water' || a.type === 'pool') flat(a.geometry, GROUND_COLORS[a.type], { rough: 0.2 });

  // Streets and paths, bottom to top. Colours are chosen to read apart on the beige ground at campus zoom:
  // light walkways, teal bike paths (Davis is a bike town), dark asphalt framed by a pale curb, and lane
  // markings that appear only when the camera is close enough for them to be more than a pixel wide.
  const isRoad = (l) => l.c === 'road' && !l.hi;
  const isBike = (l) => l.c === 'bike';
  const isFoot = (l) => l.c === 'foot';
  const BIKE_W = 1.3;                                                   // bike paths drawn a little wider than life
  flat(buildRibbons(data.lines, isFoot, 1, 0.6), ROAD_COLORS.foot);
  const footJoints = buildJoints(data.lines, isFoot, 1, 0.6);
  if (footJoints) flat(footJoints, ROAD_COLORS.foot);
  flat(buildRibbons(data.lines, isRoad, 1, 2.6), ROAD_COLORS.curb);    // curb and sidewalk edge
  const curbJoints = buildJoints(data.lines, isRoad, 1, 2.6);
  if (curbJoints) flat(curbJoints, ROAD_COLORS.curb);
  flat(buildRibbons(data.lines, isBike, BIKE_W, 1.2), ROAD_COLORS.bikeEdge);
  const bikeEdgeJoints = buildJoints(data.lines, isBike, BIKE_W, 1.2);
  if (bikeEdgeJoints) flat(bikeEdgeJoints, ROAD_COLORS.bikeEdge);
  const bike = flat(buildRibbons(data.lines, isBike, BIKE_W), ROAD_COLORS.bike);
  bikeMat = bike.material;
  const bikeJoints = buildJoints(data.lines, isBike, BIKE_W);
  if (bikeJoints) flat(bikeJoints, ROAD_COLORS.bike).material = bikeMat;
  flat(buildRibbons(data.lines, isRoad), ROAD_COLORS.road);
  const roadJoints = buildJoints(data.lines, isRoad);
  if (roadJoints) flat(roadJoints, ROAD_COLORS.road);
  flat(buildRibbons(data.lines, (l) => isRoad(l) && l.w >= 10), ROAD_COLORS.arterial);
  flat(buildRibbons(data.lines, (l) => l.c === 'road' && l.hi, 0.9), ROAD_COLORS.highway);
  const marks = [
    flat(buildRibbons(dashLines(data.lines, (l) => isRoad(l) && l.w >= 7, { on: 3, off: 6, width: 0.35 }), () => true), ROAD_COLORS.centre),
    flat(buildRibbons(dashLines(data.lines, isBike, { on: 1.5, off: 2.5, width: 0.22 }), () => true), ROAD_COLORS.bikeLine),
  ];
  for (const m of marks) { m.material.transparent = true; m.material.opacity = 0; m.visible = false; }
  roadMarkings = marks;

  // Buildings
  const geo = buildBuildings(data.buildings);
  buildingMesh = new THREE.Mesh(geo, makeBuildingMaterial(buildingUniforms));
  buildingMesh.castShadow = true;
  buildingMesh.receiveShadow = true;
  buildingMesh.renderOrder = 100;
  scene.add(buildingMesh);

  trees = buildTrees(data.trees);
  trees.children.forEach((m) => { m.renderOrder = 101; });
  scene.add(trees);

  signs = buildSigns(data.buildings, SHORT_NAMES);
  signs.group.renderOrder = 101;
  scene.add(signs.group);

  traffic = createTraffic(scene, data.lines);
  traffic.update(0.016);

  streetLights = buildStreetLights(data.lines);
  scene.add(streetLights);

  makeLabels();
  makePins();
  fillSearch();
  unitrans = createUnitrans({ scene, camera, controls, params, bounds: data.bounds, ui: { openCard }, flyTo });
  planner = createPlanner({ scene, params, flyTo, closeCard, buildings: data.buildings });
  life = createLife({ scene, camera, controls, params, flyTo, openCard, renderer });
  goHome(true);
  document.getElementById('loading').classList.add('done');
  await unitrans.ready.catch((err) => console.warn('Unitrans unavailable', err));
  window.__ready = true;
}

// ---------------------------------------------------------------- labels & pins

const byId = new Map();
function makeLabels() {
  const largest = new Map();
  for (const b of data.buildings) {
    byId.set(b.id, b);
    if (b.name && (!largest.has(b.name) || largest.get(b.name).area < b.area)) largest.set(b.name, b);
  }
  for (const b of largest.values()) {
    const landmark = b.name in LANDMARKS;
    if (!landmark && b.area < 350) continue;
    const el = document.createElement('div');
    el.className = `tag${landmark ? ' landmark' : ''}`;
    const badge = landmark ? LANDMARKS[b.name] : (b.name.match(/\b[A-Z]/g) || ['•']).slice(0, 2).join('');
    el.innerHTML = `<span class="badge"></span><span class="nm"></span>`;
    el.querySelector('.badge').textContent = badge;
    el.querySelector('.nm').textContent = SHORT_NAMES[b.name] || b.name;
    el.addEventListener('click', (e) => { e.stopPropagation(); selectBuilding(b, true); });
    const obj = new CSS2DObject(el);
    obj.position.set(b.c[0], b.h + (b.pitch ? 3 : 1.5), b.c[1]);
    scene.add(obj);
    labels.push({ obj, el, b, landmark, show: true });
  }
}

const ICONS = {
  food: '<svg viewBox="0 0 24 24"><path d="M7 2v8a2 2 0 0 0 2 2v10h2V12a2 2 0 0 0 2-2V2h-1.5v6h-1V2h-1.5v6h-1V2zm9 0c-1.7 0-3 2.2-3 5v6h2v9h2V2z"/></svg>',
  coffee: '<svg viewBox="0 0 24 24"><path d="M4 8h13v5a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6zm13 1h1.5a2.5 2.5 0 0 1 0 5H17v-2h1.5a.5.5 0 0 0 0-1H17zM3 20h16v2H3z"/></svg>',
  bus: '<svg viewBox="0 0 24 24"><path d="M5 3h14a2 2 0 0 1 2 2v12a2 2 0 0 1-1 1.7V21h-3v-2H7v2H4v-2.3A2 2 0 0 1 3 17V5a2 2 0 0 1 2-2zm0 3v5h14V6zm2 8a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm10 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z"/></svg>',
  study: '<svg viewBox="0 0 24 24"><path d="M4 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zm16 0h-4a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h5z"/></svg>',
};
function makePins() {
  for (const p of data.places) {
    if (!ICONS[p.k] || !p.name || p.k === 'bus') continue; // bus stops come from the Unitrans schedule
    const el = document.createElement('div');
    el.className = `pin ${p.k}`;
    el.innerHTML = ICONS[p.k];
    el.title = p.name;
    el.addEventListener('click', (e) => { e.stopPropagation(); showPlace(p); });
    const obj = new CSS2DObject(el);
    const host = buildingAt(p.x, p.z);
    obj.position.set(p.x, (host ? host.h : 0) + 6, p.z);
    scene.add(obj);
    pins.push({ obj, el, p, show: true });
  }
}

function pointInPoly(x, z, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}
function buildingAt(x, z) {
  for (const b of data.buildings) {
    if (Math.abs(b.c[0] - x) > 200 || Math.abs(b.c[1] - z) > 200) continue;
    if (pointInPoly(x, z, b.outer)) return b;
  }
  return null;
}

const layerState = { labels: true, food: true };
const tmpV = new THREE.Vector3();
let frame = 0;
function updateLabels() {
  if (++frame % 6) return;
  const camDist = camera.position.distanceTo(controls.target);
  for (const l of labels) {
    const d = camera.position.distanceTo(tmpV.set(l.b.c[0], l.b.h, l.b.c[1]));
    const limit = l.landmark ? 3400 : 260 + Math.sqrt(l.b.area) * 9;
    const show = layerState.labels && d < limit && (l.landmark || camDist < 900);
    if (show !== l.show) { l.el.classList.toggle('hidden-label', !show); l.show = show; }
  }
  for (const p of pins) {
    const d = camera.position.distanceTo(tmpV.set(p.p.x, 0, p.p.z));
    const show = layerState.food && d < (p.p.k === 'bus' ? 900 : 1300);
    if (show !== p.show) { p.el.classList.toggle('hidden-label', !show); p.show = show; }
  }
}

// ---------------------------------------------------------------- selection & info card

const card = document.getElementById('card');
const KIND_LABEL = {
  university: 'Campus building', dormitory: 'Student housing', apartments: 'Apartments', house: 'House',
  houses: 'Houses', greenhouse: 'Greenhouse', commercial: 'Commercial', retail: 'Shops', office: 'Office',
  yes: 'Building', roof: 'Shelter', garage: 'Garage', residential: 'Residential',
};
function placesIn(b) {
  return data.places.filter((p) => p.name && Math.abs(p.x - b.c[0]) < 250 && Math.abs(p.z - b.c[1]) < 250 && pointInPoly(p.x, p.z, b.outer));
}
function selectBuilding(b, fly) {
  buildingUniforms.uSel.value = b.id;
  const floors = Math.max(1, Math.round((b.h - 1.2) / 3.6));
  openCard(
    b.name ? (KIND_LABEL[b.kind] || 'Building') : 'Unnamed building',
    b.name ? (SHORT_NAMES[b.name] || b.name) : (KIND_LABEL[b.kind] || 'Building'),
    `About ${floors} floor${floors > 1 ? 's' : ''} (estimated) · ${Math.round(b.area).toLocaleString()} m² footprint${b.addr ? ` · ${b.addr}` : ''}`,
    placesIn(b),
  );
  if (fly) flyTo(new THREE.Vector3(b.c[0], 0, b.c[1]), Math.max(260, Math.sqrt(b.area) * 4 + b.h * 6));
}
function showPlace(p) {
  const host = buildingAt(p.x, p.z);
  buildingUniforms.uSel.value = host ? host.id : -1;
  const kind = { food: 'Food', coffee: 'Coffee & treats', bus: 'Bus stop', study: 'Study' }[p.k] || 'Place';
  openCard(kind, p.name, p.hours ? `Hours: ${p.hours}` : 'Hours not listed in map data', []);
  flyTo(new THREE.Vector3(p.x, 0, p.z), 260);
}
let cardClose = null;
function openCard(kicker, title, meta, list, opts = {}) {
  if (cardClose && !opts.keepSelection) cardClose();
  cardClose = opts.onClose || null;
  if (!opts.onClose) unitrans?.stopFollow();
  document.getElementById('card-kicker').textContent = kicker;
  document.getElementById('card-title').textContent = title;
  document.getElementById('card-meta').textContent = meta;
  const ul = document.getElementById('card-list');
  ul.replaceChildren(...list.map((p) => {
    const li = document.createElement('li');
    const b = document.createElement('b');
    b.textContent = p.name;
    if (p.color) b.style.setProperty('--chip', p.color);
    li.append(b, document.createTextNode(p.sub ?? (p.hours ? `Hours: ${p.hours}` : 'Hours not listed')));
    return li;
  }));
  card.hidden = false;
  document.body.classList.add('card-open');
}
function closeCard() {
  card.hidden = true;
  document.body.classList.remove('card-open');
  buildingUniforms.uSel.value = -1;
  if (cardClose) { const f = cardClose; cardClose = null; f(); }
}
document.getElementById('card-close').addEventListener('click', closeCard);

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downAt = null;
renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5 || !buildingMesh) return;
  pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  if (unitrans?.pick(raycaster)) return;
  const hit = raycaster.intersectObject(buildingMesh, false)[0];
  if (hit) {
    const id = buildingMesh.geometry.attributes.bid.getX(hit.face.a);
    selectBuilding(byId.get(id), false);
  } else {
    closeCard();
  }
});

// ---------------------------------------------------------------- camera moves

let flight = null;
function flyTo(target, distance, offsetDir) {
  const dir = (offsetDir || camera.position.clone().sub(controls.target)).normalize();
  if (dir.y < 0.45) { dir.y = 0.45; dir.normalize(); }
  flight = {
    t: 0, dur: 1.4,
    fromT: controls.target.clone(), toT: target.clone(),
    fromP: camera.position.clone(), toP: target.clone().add(dir.multiplyScalar(distance)),
  };
}
function goHome(intro) {
  const toP = HOME.target.clone().add(HOME.offset);
  if (intro) {
    controls.target.copy(HOME.target).add(new THREE.Vector3(0, 0, -300));
    camera.position.set(HOME.target.x + 200, 2600, HOME.target.z + 1900);
  }
  flight = { t: 0, dur: intro ? 3.2 : 1.6, fromT: controls.target.clone(), toT: HOME.target.clone(), fromP: camera.position.clone(), toP };
  if (params.has('shot')) flight.dur = 0.01;
}
const ease = (t) => 1 - Math.pow(1 - t, 3);
function updateFlight(dt) {
  if (!flight) return;
  flight.t = Math.min(1, flight.t + dt / flight.dur);
  const k = ease(flight.t);
  controls.target.lerpVectors(flight.fromT, flight.toT, k);
  camera.position.lerpVectors(flight.fromP, flight.toP, k);
  if (flight.t >= 1) flight = null;
}
controls.addEventListener('start', () => { flight = null; });

document.getElementById('btn-home').addEventListener('click', () => goHome(false));
let topDown = false;
document.getElementById('btn-tilt').addEventListener('click', (e) => {
  topDown = !topDown;
  e.currentTarget.textContent = topDown ? '2D' : '3D';
  const dist = camera.position.distanceTo(controls.target);
  const dir = topDown ? new THREE.Vector3(0, 1, 0.02) : HOME.offset.clone();
  flyTo(controls.target.clone(), dist, dir);
});

// ---------------------------------------------------------------- day & night

let night = 0, nightGoal = 0;
document.getElementById('btn-night').addEventListener('click', (e) => {
  nightGoal = nightGoal ? 0 : 1;
  e.currentTarget.classList.toggle('on', nightGoal === 1);
  document.body.classList.toggle('night', nightGoal === 1);
});
function updateNight(dt) {
  if (Math.abs(night - nightGoal) < 0.001) return;
  night += Math.sign(nightGoal - night) * Math.min(Math.abs(nightGoal - night), dt / 1.4);
  buildingUniforms.uNight.value = night;
  scene.background.copy(DAY_SKY).lerp(NIGHT_SKY, night);
  scene.fog.color.copy(scene.background);
  hemi.intensity = THREE.MathUtils.lerp(1.25, 0.42, night);
  hemi.color.set('#f4f8ff').lerp(new THREE.Color('#7f95c8'), night);
  sun.intensity = THREE.MathUtils.lerp(3.1, 0.7, night);
  sun.color.set('#fff0d8').lerp(new THREE.Color('#9fb4ff'), night);
  renderer.toneMappingExposure = THREE.MathUtils.lerp(1.05, 1.15, night);
  streetLights.material.opacity = night;
  traffic.setNight(night);
  for (const m of signs.materials) m.emissiveIntensity = 0.12 + 0.9 * night;
  bloom.enabled = night > 0.02;
  bloom.strength = 0.85 * night;
}

// ---------------------------------------------------------------- layers, search, clock

const layersBox = document.getElementById('layers');
document.getElementById('btn-layers').addEventListener('click', () => { layersBox.hidden = !layersBox.hidden; });
layersBox.addEventListener('change', (e) => {
  const key = e.target.dataset.layer;
  const on = e.target.checked;
  if (key === 'labels' || key === 'food') { layerState[key] = on; frame = 5; }
  if (key === 'trees') trees.visible = on;
  if (key === 'bus') unitrans?.setVisible(on);
  if (key === 'people') traffic?.setVisible(on);
  if (key === 'tilt') tiltH.enabled = tiltV.enabled = on;
  if (key === 'bike') {
    bikeMat.color.set(on ? ROAD_COLORS.bikeHighlight : ROAD_COLORS.bike);
  }
});

function fillSearch() {
  const list = document.getElementById('building-names');
  const names = [...new Set(data.buildings.filter((b) => b.name).map((b) => b.name))].sort();
  list.replaceChildren(...names.map((n) => Object.assign(document.createElement('option'), { value: n })));
  const input = document.getElementById('search');
  const go = () => {
    const q = input.value.trim().toLowerCase();
    if (!q) return;
    const b = data.buildings.filter((x) => x.name).sort((a, c) => c.area - a.area)
      .find((x) => x.name.toLowerCase() === q) || data.buildings.filter((x) => x.name && x.name.toLowerCase().includes(q)).sort((a, c) => c.area - a.area)[0];
    if (b) { selectBuilding(b, true); input.blur(); }
  };
  input.addEventListener('change', go);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
}

// With ?at=2027-01-06T12:10 (or ?at=12:10) the app replays that moment, and the clock says so.
const replay = /^(?:(\d{4})-(\d{2})-(\d{2})T)?(\d{1,2}):(\d{2})$/.exec(params.get('at') || '');
function tick() {
  if (replay) {
    const day = replay[1] ? `${new Date(Date.UTC(+replay[1], +replay[2] - 1, +replay[3])).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })}, ` : '';
    document.getElementById('time').textContent = `Replay: ${day}${((+replay[4] + 11) % 12) + 1}:${replay[5]} ${+replay[4] < 12 ? 'AM' : 'PM'}`;
    for (const el of document.querySelectorAll('#wx-icon, #wx-temp, #clock .dot')) el.hidden = true; // today's weather would be wrong
    return;
  }
  const now = new Date();
  document.getElementById('time').textContent = now.toLocaleString('en-US', {
    weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles',
  });
}
tick();
setInterval(tick, 20_000);

async function loadWeather() {
  try {
    const pt = await (await fetch('https://api.weather.gov/points/38.5405,-121.753')).json();
    const hourly = await (await fetch(pt.properties.forecastHourly)).json();
    const p = hourly.properties.periods[0];
    document.getElementById('wx-temp').textContent = `${p.temperature}°${p.temperatureUnit}`;
    const f = p.shortForecast.toLowerCase();
    document.getElementById('wx-icon').textContent = f.includes('rain') || f.includes('shower') ? '🌧' : f.includes('cloud') ? '⛅' : f.includes('fog') ? '🌫' : p.isDaytime ? '☀' : '☾';
    document.getElementById('clock').title = `${p.shortForecast} (National Weather Service)`;
    weather.setForecast(p.shortForecast);
  } catch {
    document.getElementById('wx-temp').textContent = 'Davis';
    document.getElementById('wx-icon').textContent = '📍';
  }
}
if (!params.has('shot') && !replay) loadWeather();

// ---------------------------------------------------------------- loop

const timer = new THREE.Timer();
const snap = new THREE.Vector3();
function animate() {
  timer.update();
  const dt = Math.min(0.05, timer.getDelta());
  updateFlight(dt);
  controls.update();
  updateNight(dt);
  unitrans?.update(dt);
  traffic?.update(dt);
  planner?.update(dt);
  life?.update(dt);
  weather.update(dt);
  sky.update(camera, { night, grey: weather.grey, cover: weather.cover, dt, sunDir: SUN_DIR });
  // Keep the shadow area centred on what we are looking at, snapped to avoid shimmer.
  const texel = 1400 / sun.shadow.mapSize.x;
  snap.set(Math.round(controls.target.x / texel) * texel, 0, Math.round(controls.target.z / texel) * texel);
  sun.target.position.copy(snap);
  sun.position.copy(snap).addScaledVector(SUN_DIR, 1800);
  // Tilt-shift is strongest when the camera is low and close, like a miniature.
  const d = camera.position.distanceTo(controls.target);
  const amount = THREE.MathUtils.clamp(1 - (d - 300) / 2400, 0.25, 1);
  const markAlpha = THREE.MathUtils.clamp((950 - d) / 450, 0, 1);   // lane markings only up close
  for (const m of roadMarkings) { m.material.opacity = markAlpha; m.visible = markAlpha > 0.01; }
  tiltH.uniforms.h.value = (2.6 * amount) / window.innerWidth;
  tiltV.uniforms.v.value = (2.6 * amount) / window.innerHeight;
  if (data) updateLabels();
  composer.render();
  labelRenderer.render(scene, camera);
}
if (!params.has('shot')) renderer.setAnimationLoop(animate);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  labelRenderer.setSize(window.innerWidth, window.innerHeight);
  setTilt();
});

// Debug hooks for screenshots: ?shot&night&view=x,z,dist
window.__aggie = {
  get t() { return { renderer, scene, camera, sun, composer, controls, buildingMesh, trees, gtao, tiltH, tiltV, bloom, unitrans, traffic }; },
  night(on) { nightGoal = on ? 1 : 0; night = on ? 0.999 : 0.001; },
  view(x, z, dist, dx = -0.55, dy = 0.62, dz = 0.56) {
    flight = null;
    controls.target.set(x, 0, z);
    camera.position.set(x, 0, z).add(new THREE.Vector3(dx, dy, dz).normalize().multiplyScalar(dist));
  },
  debug() { return { enabled: renderer.shadowMap.enabled, map: !!sun.shadow.map, cam: [sun.shadow.camera.left, sun.shadow.camera.right, sun.shadow.camera.near, sun.shadow.camera.far], sunPos: sun.position.toArray().map(Math.round), tgt: sun.target.position.toArray().map(Math.round), cast: buildingMesh.castShadow, gl: renderer.getContext().getParameter(renderer.getContext().VERSION), proj: sun.shadow.camera.projectionMatrix.elements.slice(0,1) }; },
  frames(n = 1) { for (let i = 0; i < n; i++) { frame = 5; animate(); } },
  signView(name, dist = 40) {
    const b = data.buildings.find((x) => x.name === name && x.sign);
    if (!b) return false;
    const [x, z, a] = b.sign;
    this.view(x, z, dist, Math.sin(a) * 0.8 + 0.3, 0.35, Math.cos(a) * 0.8);
    return b.sign;
  },
  bus(i = 0, dist = 160) {
    unitrans.update(0);
    const list = [...unitrans.vehicles.values()].filter((s) => Math.abs(s.mesh.position.x) < 1200 && Math.abs(s.mesh.position.z) < 900);
    const s = list[i];
    if (!s) return null;
    unitrans.select(s.v.id, false);
    this.view(s.mesh.position.x, s.mesh.position.z, dist);
    return [s.v.route, s.v.headsign, Math.round(s.mesh.position.x), Math.round(s.mesh.position.z)];
  },
  tick(sec) { unitrans.update(sec); },
  async panel(name, arg) { await life.ready; life.openPanel(name, arg); },
  weather(mode) { weather.setMode(mode); for (let i = 0; i < 40; i++) weather.update(0.25); },
  select(name) { const b = data.buildings.find((x) => x.name === name); if (b) selectBuilding(b, false); },
};

init();
