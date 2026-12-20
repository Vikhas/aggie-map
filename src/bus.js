// Two Unitrans-style buses built in code: a single-deck electric bus and a double-decker.
// Solid shapes give the body; windows, doors and lettering are drawn on a canvas and laid over its flat sides.
// Units are metres, the long axis runs along z and the front is at +z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const RED = '#c9101f', GLASS = '#2a3742', FRAME = '#0c1115', WHITE = '#f1efea', AMBER = '#ffa02e';
const GLOW = 0.22;        // lifts the shaded side so the red still reads as red
const PX = 170;           // canvas pixels per metre
const ATLAS = 2048;
const WIDTH = 2.55, EDGE = 0.1, FLOOR = 0.38;

const SPECS = {
  single: { length: 12, top: 3.05, wheels: [3.75, -3.35], sign: { y: 2.62, w: 1.95, h: 0.34 } },
  double: { length: 12, top: 4.2, wheels: [3.75, -3.0, -4.35], sign: { y: 2.72, w: 1.9, h: 0.36 } },
};

// ---------------------------------------------------------------- solid parts

function paint(g, color) {
  const flat = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(color);
  const arr = new Float32Array(flat.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) { arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b; }
  flat.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return flat;
}
const box = (w, h, l, x, y, z, color) => paint(new THREE.BoxGeometry(w, h, l).translate(x, y, z), color);

// A rounded slab: the outline is the bus seen from the side, pushed out to the given width.
function slab(z0, z1, y0, y1, width, r, color) {
  const a = z0 + EDGE, b = z1 - EDGE, c = y0 + EDGE, d = y1 - EDGE;
  const s = new THREE.Shape();
  s.moveTo(a, c); s.lineTo(b, c);
  s.lineTo(b, d - r); s.quadraticCurveTo(b, d, b - r, d);
  s.lineTo(a + r, d); s.quadraticCurveTo(a, d, a, d - r);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: width - 2 * EDGE, bevelEnabled: true, bevelSize: EDGE, bevelThickness: EDGE, bevelSegments: 3, curveSegments: 6 });
  return paint(g.translate(0, 0, -(width - 2 * EDGE) / 2).rotateY(-Math.PI / 2), color);
}

function solid(type) {
  const { length, top, wheels } = SPECS[type];
  const half = length / 2;
  const parts = [slab(-half, half, FLOOR, top, WIDTH, 0.12, RED), box(WIDTH - 0.1, 0.3, 0.16, 0, 0.5, half + 0.06, '#15181b'), box(WIDTH - 0.1, 0.3, 0.12, 0, 0.5, -half - 0.04, '#15181b')];
  if (type === 'single') {
    parts.push(slab(-half + 0.25, half - 1.1, top - 0.12, top + 0.48, 2.25, 0.3, WHITE)); // battery fairing on the roof
    parts.push(slab(half - 1.5, half - 0.12, top - 0.12, top + 0.2, 2.1, 0.08, WHITE));
  }
  for (const side of [-1, 1]) {
    parts.push(box(0.16, 0.5, 0.14, side * 1.5, 2.0, half + 0.12, '#101316'), box(0.3, 0.05, 0.05, side * 1.35, 2.28, half + 0.08, '#101316')); // mirrors
    for (const z of wheels) {
      const disc = (r, w, x, color) => paint(new THREE.CylinderGeometry(r, r, w, 20).rotateZ(Math.PI / 2).translate(side * x, 0.5, z), color);
      parts.push(disc(0.5, 0.34, 1.15, '#17191b'), disc(0.29, 0.06, 1.31, '#b9bdc1'), disc(0.1, 0.06, 1.34, '#6f757a'));
    }
  }
  return mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p; }), false);
}

// ---------------------------------------------------------------- painted sides

// Draws in metres on one panel of the atlas. y is height above the road; z is distance back from the front.
function panel(ctx, px, py, w, y0, y1, frontAt) {
  const X = (z, size = 0) => px + (frontAt === 'left' ? z : w - z - size) * PX;
  const Y = (y) => py + (y1 - y) * PX;
  const rect = (z, y, size, h, color, r = 0) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(X(z, size), Y(y + h), size * PX, h * PX, r * PX);
    ctx.fill();
  };
  const words = (text, z, y, size, opts = {}) => {
    ctx.fillStyle = opts.color || '#ffffff';
    ctx.font = `${opts.style || 'bold'} ${size * PX}px ${opts.font || 'Georgia, "Times New Roman", serif'}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, X(z), Y(y));
  };
  rect(0, y0, w, y1 - y0, RED);
  return { rect, words, X, Y };
}

function wheelArches(p, type) {
  const half = SPECS[type].length / 2;
  for (const z of SPECS[type].wheels) p.rect(half - EDGE - z - 0.62, 0, 1.24, 1.14, '#0b0d0f', 0.55);
}
function logo(ctx, p, z, y, size) {
  p.words('UNITRANS', z, y, size);
  p.words('ASUCD  ·  CITY OF DAVIS', z, y + size * 0.82, size * 0.3, { font: 'Arial, sans-serif' });
  ctx.fillRect(p.X(z) - size * 2.5 * PX, p.Y(y - size * 0.55), size * 5 * PX, 0.025 * PX);
}
function door(p, z, y, h) {
  p.rect(z, y, 1.15, h, FRAME, 0.05);
  p.rect(z + 0.07, y + 0.1, 0.47, h - 0.2, '#26323b', 0.03);
  p.rect(z + 0.61, y + 0.1, 0.47, h - 0.2, '#26323b', 0.03);
}
function windows(p, from, to, y, h, n) {
  p.rect(from, y, to - from, h, FRAME, 0.08);
  const w = (to - from - 0.08) / n;
  for (let i = 0; i < n; i++) {
    p.rect(from + 0.08 + i * w, y + 0.08, w - 0.08, h - 0.16, GLASS, 0.05);
    p.rect(from + 0.08 + i * w, y + h - 0.36, w - 0.08, 0.03, '#3a444c');
  }
}

function drawSide(ctx, type, box_, frontAt) {
  const p = panel(ctx, box_.x, box_.y, box_.w, box_.y0, box_.y1, frontAt);
  const curb = frontAt === 'right'; // doors are on the right-hand side of the bus
  if (type === 'single') {
    if (curb) { windows(p, 1.75, 5.3, 1.45, 1.2, 3); windows(p, 6.75, 10.9, 1.45, 1.2, 3); door(p, 0.35, 0.5, 2.2); door(p, 5.45, 0.5, 2.2); }
    else { windows(p, 0.35, 1.5, 1.3, 1.4, 1); windows(p, 1.75, 10.9, 1.45, 1.2, 7); }
    wheelArches(p, type);
    logo(ctx, p, 4.2, 1.02, 0.36);
    p.words('ZERO Emissions', 9.9, 2.79, 0.2, { font: 'Arial, sans-serif', style: 'italic bold' });
  } else {
    windows(p, 0.15, 11.5, 3.02, 0.82, 8);
    p.rect(0, 2.56, box_.w, 0.2, WHITE);
    if (curb) { windows(p, 1.75, 5.3, 1.42, 0.98, 3); windows(p, 6.75, 10.6, 1.42, 0.98, 3); door(p, 0.35, 0.5, 1.95); door(p, 5.45, 0.5, 1.95); }
    else { windows(p, 0.35, 1.5, 1.25, 1.15, 1); windows(p, 1.75, 10.6, 1.42, 0.98, 5); }
    wheelArches(p, type);
    logo(ctx, p, 5.0, 1.0, 0.42);
    p.rect(7.4, 0.62, 0.9, 0.04, WHITE);
  }
}

function drawFront(ctx, type, b) {
  const p = panel(ctx, b.x, b.y, b.w, b.y0, b.y1, 'left');
  const mid = b.w / 2;
  if (type === 'single') {
    p.rect(0.02, 1.2, b.w - 0.04, 1.66, FRAME, 0.16);
    p.rect(0.1, 1.28, b.w - 0.2, 1.08, GLASS, 0.1);
  } else {
    p.rect(0.04, 3.0, b.w - 0.08, 0.92, FRAME, 0.12);
    p.rect(0.12, 3.07, b.w - 0.24, 0.78, GLASS, 0.08);
    p.rect(0.08, 2.5, b.w - 0.16, 0.45, FRAME, 0.06);
    p.rect(0, 2.39, b.w, 0.09, WHITE);
    p.rect(0.04, 1.2, b.w - 0.08, 1.14, FRAME, 0.12);
    p.rect(0.12, 1.27, b.w - 0.24, 1.0, GLASS, 0.08);
  }
  // Wipers, headlights, name and plate.
  ctx.strokeStyle = '#3c4349';
  ctx.lineWidth = 0.025 * PX;
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(p.X(mid + s * 0.35), p.Y(1.3)); ctx.lineTo(p.X(mid + s * 0.75), p.Y(2.0)); ctx.stroke(); }
  for (const x of [0.07, b.w - 0.49]) { p.rect(x, 0.74, 0.42, 0.24, '#2a2f34', 0.08); p.rect(x + 0.05, 0.78, 0.32, 0.16, '#fff6d8', 0.06); }
  p.words('UNITRANS', mid, 0.98, 0.21);
  p.rect(mid - 0.19, 0.68, 0.38, 0.17, '#f4f4f0', 0.02);
}

function drawBack(ctx, type, b) {
  const p = panel(ctx, b.x, b.y, b.w, b.y0, b.y1, 'left');
  if (type === 'double') { p.rect(0.2, 3.05, b.w - 0.4, 0.75, GLASS, 0.1); p.rect(0, 2.56, b.w, 0.2, WHITE); }
  else p.rect(0.2, 1.95, b.w - 0.4, 0.75, GLASS, 0.1);
  p.rect(0.4, 0.8, b.w - 0.8, 0.75, '#8d0b16', 0.04);
  for (let i = 0; i < 5; i++) p.rect(0.5, 0.88 + i * 0.13, b.w - 1, 0.05, '#4d060c');
  for (const x of [0.06, b.w - 0.28]) { p.rect(x, 1.0, 0.22, 0.4, '#ff3b30', 0.05); p.rect(x, 0.72, 0.22, 0.2, '#ffb02e', 0.05); }
  p.words('UNITRANS', b.w / 2, 1.75, 0.2);
}

function skin(type, anisotropy) {
  const { length, top } = SPECS[type];
  const y0 = FLOOR + EDGE, y1 = top - EDGE - 0.04;
  const long = length - 2 * EDGE, wide = WIDTH - 2 * EDGE, tall = y1 - y0;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = RED; // bleed colour, so distant mipmaps stay red
  ctx.fillRect(0, 0, ATLAS, ATLAS);
  const h = Math.ceil(tall * PX) + 8;
  const at = (x, y, w) => ({ x, y, w, y0, y1 });
  const boxes = { right: at(4, 4, long), left: at(4, 4 + h, long), front: at(4, 4 + 2 * h, wide), back: at(12 + Math.ceil(wide * PX), 4 + 2 * h, wide) };
  const clip = (b, draw) => { ctx.save(); ctx.beginPath(); ctx.rect(b.x, b.y, b.w * PX, tall * PX); ctx.clip(); draw(); ctx.restore(); };
  clip(boxes.right, () => drawSide(ctx, type, boxes.right, 'right'));
  clip(boxes.left, () => drawSide(ctx, type, boxes.left, 'left'));
  clip(boxes.front, () => drawFront(ctx, type, boxes.front));
  clip(boxes.back, () => drawBack(ctx, type, boxes.back));

  const face = (b, turn, x, z) => {
    const g = new THREE.PlaneGeometry(b.w, tall);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (b.x + uv.getX(i) * b.w * PX) / ATLAS, 1 - (b.y + (1 - uv.getY(i)) * tall * PX) / ATLAS);
    return g.rotateY(turn).translate(x, (y0 + y1) / 2, z);
  };
  const out = 0.015, half = length / 2;
  const geometry = mergeGeometries([
    face(boxes.right, -Math.PI / 2, -WIDTH / 2 - out, 0), face(boxes.left, Math.PI / 2, WIDTH / 2 + out, 0),
    face(boxes.front, 0, 0, half + out), face(boxes.back, Math.PI, 0, -half - out),
  ], false);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  return { geometry, material: new THREE.MeshStandardMaterial({ map, roughness: 0.42, metalness: 0.05, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: GLOW, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }) };
}

// ---------------------------------------------------------------- public

/** Returns make(id, route, name): a bus mesh with its route on the front sign. */
export function createBusFactory(scale, anisotropy = 8) {
  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.05 });
  // The same lift for the solid parts, in each part's own colour.
  bodyMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * ${GLOW.toFixed(2)};`);
  };
  const kinds = {};
  for (const type of Object.keys(SPECS)) {
    const body = solid(type).scale(scale, scale, scale);
    const paintwork = skin(type, anisotropy);
    paintwork.geometry.scale(scale, scale, scale);
    const { sign, length, top } = SPECS[type];
    const signGeo = new THREE.PlaneGeometry(sign.w, sign.h).translate(0, sign.y, length / 2 + 0.035).scale(scale, scale, scale);
    kinds[type] = { body, paintwork, signGeo, height: (top + 0.5) * scale };
  }
  const signs = new Map();
  function signMaterial(route, name) {
    const text = `${route}  ${(name || '').split('/')[0].trim()}`.toUpperCase();
    if (!signs.has(text)) {
      const canvas = document.createElement('canvas');
      canvas.width = 512; canvas.height = 92;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#0a0806';
      ctx.fillRect(0, 0, 512, 92);
      ctx.fillStyle = AMBER;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 66px "Courier New", monospace';
      ctx.fillText(text, 256, 49, 490);
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = anisotropy;
      signs.set(text, new THREE.MeshBasicMaterial({ map, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    }
    return signs.get(text);
  }
  return function make(id, route, name) {
    // The feed doesn't say which model runs a trip, so roughly one bus in three is drawn as a double-decker.
    const hash = [...String(id)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
    const type = hash % 3 === 0 ? 'double' : 'single';
    const k = kinds[type];
    const mesh = new THREE.Mesh(k.body, bodyMat);
    mesh.castShadow = mesh.receiveShadow = true;
    const sides = new THREE.Mesh(k.paintwork.geometry, k.paintwork.material);
    sides.receiveShadow = true;
    const sign = new THREE.Mesh(k.signGeo, signMaterial(route, name));
    mesh.add(sides, sign);
    mesh.userData = { type, height: k.height, setSign: (r, n) => { sign.material = signMaterial(r, n); } };
    return mesh;
  };
}
