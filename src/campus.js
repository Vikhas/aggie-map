// Builds the 3D campus meshes from public/campus.json.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const FLOOR = 3.6;

// ---------------------------------------------------------------- helpers

function shapeFrom(outer, holes = []) {
  // Shape lives in XY; y = -z so that rotating -90deg about X puts it back on z.
  const shape = new THREE.Shape(outer.map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
  return shape;
}

function fillAttr(geom, name, itemSize, values) {
  const n = geom.attributes.position.count;
  const arr = new Float32Array(n * itemSize);
  for (let i = 0; i < n; i++) for (let k = 0; k < itemSize; k++) arr[i * itemSize + k] = values[k];
  geom.setAttribute(name, new THREE.BufferAttribute(arr, itemSize));
}

const tmpColor = new THREE.Color();

// ---------------------------------------------------------------- buildings

function hipRoof(p, eave, overhang = 0.45) {
  const L = p.len + overhang * 2;
  const W = p.wid + overhang * 2;
  const rise = Math.min(4.2, Math.max(1.6, Math.min(L, W) * 0.38));
  const along = L >= W;
  const a = along ? L / 2 : W / 2; // half length of long axis
  const b = along ? W / 2 : L / 2; // half length of short axis
  const r = Math.max(0, a - b);    // half ridge length
  // Local frame: u along long axis, v along short axis.
  const base = [[-a, -b], [a, -b], [a, b], [-a, b]];
  const ridge = [[-r, 0], [r, 0]];
  const tris = [
    [base[0], base[1], ridge[1], 0], [base[0], ridge[1], ridge[0], 0],
    [base[2], base[3], ridge[0], 0], [base[2], ridge[0], ridge[1], 0],
    [base[1], base[2], ridge[1], 0],
    [base[3], base[0], ridge[0], 0],
  ];
  const ang = p.ang + (along ? 0 : Math.PI / 2);
  const c = Math.cos(ang), s = Math.sin(ang);
  const pos = [];
  const put = ([u, v], y) => pos.push(p.cx + u * c - v * s, y, p.cz + u * s + v * c);
  for (const [p1, p2, p3] of tris) {
    for (const q of [p1, p2, p3]) put(q, (q === ridge[0] || q === ridge[1]) ? eave + rise : eave);
  }
  // Fix winding so normals point up/out.
  for (let i = 0; i < pos.length; i += 9) {
    const ax = pos[i], ay = pos[i + 1], az = pos[i + 2];
    const e1 = new THREE.Vector3(pos[i + 3] - ax, pos[i + 4] - ay, pos[i + 5] - az);
    const e2 = new THREE.Vector3(pos[i + 6] - ax, pos[i + 7] - ay, pos[i + 8] - az);
    if (e1.cross(e2).y < 0) {
      for (let k = 0; k < 3; k++) { const t = pos[i + 3 + k]; pos[i + 3 + k] = pos[i + 6 + k]; pos[i + 6 + k] = t; }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return g;
}

function windowStyle(b) {
  if (b.kind === 'greenhouse' || b.kind === 'roof' || b.kind === 'carport' || b.kind === 'garage' || b.kind === 'shed') return 1;
  if (b.name && /Parking Structure/i.test(b.name)) return 2;
  return 0;
}

export function buildBuildings(buildings) {
  const parts = [];
  const wall = new THREE.Color();
  const roof = new THREE.Color();
  for (const b of buildings) {
    const pitched = Boolean(b.pitch);
    const wallH = pitched ? Math.max(3, b.h - 2.2) : b.h;
    let g;
    try {
      g = new THREE.ExtrudeGeometry(shapeFrom(b.outer, b.holes), { depth: wallH, bevelEnabled: false });
    } catch {
      continue;
    }
    g.rotateX(-Math.PI / 2);
    wall.set(b.wall);
    roof.set(b.roof);
    const n = g.attributes.position.count;
    const nor = g.attributes.normal.array;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const c = Math.abs(nor[i * 3 + 1]) > 0.5 ? roof : wall;
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    fillAttr(g, 'bid', 1, [b.id]);
    fillAttr(g, 'binfo', 2, [wallH, windowStyle(b)]);
    parts.push(g);

    if (pitched) {
      const r = hipRoof(b.pitch, wallH);
      fillAttr(r, 'color', 3, [roof.r, roof.g, roof.b]);
      fillAttr(r, 'bid', 1, [b.id]);
      fillAttr(r, 'binfo', 2, [0, 1]);
      parts.push(r);
    }
    if (b.units) {
      for (const [x, z, w, d] of b.units) {
        const u = new THREE.BoxGeometry(w, 1.6, d).toNonIndexed();
        u.translate(x, wallH + 0.8, z);
        fillAttr(u, 'color', 3, [0.78, 0.78, 0.76]);
        fillAttr(u, 'bid', 1, [b.id]);
        fillAttr(u, 'binfo', 2, [0, 1]);
        parts.push(u);
      }
    }
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  merged.computeBoundingSphere();
  return merged;
}

export function makeBuildingMaterial(uniforms) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.0 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float bid;
        attribute vec2 binfo;
        varying float vBid;
        varying vec2 vInfo;
        varying vec3 vWPos;
        varying vec3 vWNorm;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vBid = bid;
        vInfo = binfo;
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWNorm = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight;
        uniform float uSel;
        varying float vBid;
        varying vec2 vInfo;
        varying vec3 vWPos;
        varying vec3 vWNorm;
        float bandAA(float x, float a, float b) {
          float w = fwidth(x) * 0.75 + 1e-4;
          float f = fract(x);
          return smoothstep(a - w, a + w, f) - smoothstep(b - w, b + w, f);
        }
        float hash3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        float gWin = 0.0;
        float gLit = 0.0;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float side = 1.0 - smoothstep(0.35, 0.6, abs(vWNorm.y));
          float along = abs(vWNorm.x) > abs(vWNorm.z) ? vWPos.z : vWPos.x;
          float fl = vWPos.y / ${FLOOR.toFixed(1)};
          float h = vInfo.x;
          float style = vInfo.y;
          float inRange = step(1.1, vWPos.y) * step(vWPos.y, h - 0.8);
          float win = 0.0;
          if (style < 0.5) {
            win = bandAA(fl, 0.34, 0.80) * bandAA(along / 3.1, 0.16, 0.84);
          } else if (style > 1.5) {
            win = bandAA(fl, 0.42, 0.88);
          }
          win *= side * inRange;
          gWin = win;
          gLit = step(0.6, hash3(vec3(floor(along / 3.1), floor(fl), vBid)));
          vec3 glass = style > 1.5 ? vec3(0.22, 0.22, 0.24) : vec3(0.30, 0.40, 0.50);
          diffuseColor.rgb = mix(diffuseColor.rgb, glass, win * 0.82);
          // Darker toward the ground and a thin cornice line near the top.
          diffuseColor.rgb *= mix(1.0, mix(0.72, 1.0, smoothstep(0.0, 4.0, vWPos.y)), side);
          diffuseColor.rgb *= 1.0 - 0.18 * side * step(h - 0.55, vWPos.y) * step(vWPos.y, h - 0.15) * step(1.0, h);
          if (abs(vBid - uSel) < 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.78, 0.30), 0.42);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.72, 0.40) * gWin * gLit * uNight * 2.6;
        if (abs(vBid - uSel) < 0.5) totalEmissiveRadiance += vec3(0.25, 0.16, 0.04) * (0.3 + uNight);`);
  };
  mat.customProgramCacheKey = () => 'campus-buildings-v1';
  return mat;
}

// ---------------------------------------------------------------- ground

export const GROUND_COLORS = {
  farmland: '#cdbf8f', meadow: '#b7c487', orchard: '#a9be7e', wood: '#8fb06a', grass: '#93c465',
  garden: '#8cbf5f', dirt: '#cdb89a', parking: '#bdbab4', plaza: '#ddd3c2', water: '#78b4cf',
  pitch: '#74c255', track: '#c86a50', pool: '#5ec4dc',
};

export function buildAreas(areas) {
  const groups = new Map();
  for (const a of areas) {
    let g;
    try {
      g = new THREE.ShapeGeometry(shapeFrom(a.outer, a.holes));
    } catch {
      continue;
    }
    g.rotateX(-Math.PI / 2);
    if (!groups.has(a.t)) groups.set(a.t, []);
    groups.get(a.t).push(g);
  }
  const out = [];
  for (const [t, list] of groups) out.push({ type: t, geometry: mergeGeometries(list, false) });
  return out;
}

// Flat ribbons for roads and paths, with mitred joins. Width = real width * widthScale + extra (metres),
// so an outline can be a fixed margin wider than the road it frames.
export function buildRibbons(lines, filter, widthScale = 1, extra = 0) {
  const pos = [];
  const idx = [];
  for (const ln of lines) {
    if (!filter(ln)) continue;
    const pts = ln.p;
    const hw = (ln.w * widthScale + extra) / 2;
    const base = pos.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      let dx = next[0] - prev[0];
      let dz = next[1] - prev[1];
      const L = Math.hypot(dx, dz) || 1;
      dx /= L; dz /= L;
      let nx = -dz, nz = dx;
      let scale = 1;
      if (i > 0 && i < pts.length - 1) {
        const ax = pts[i][0] - prev[0], az = pts[i][1] - prev[1];
        const al = Math.hypot(ax, az) || 1;
        const anx = -az / al, anz = ax / al;
        const dot = anx * nx + anz * nz;
        scale = Math.min(2.2, 1 / Math.max(0.3, dot));
      }
      nx *= hw * scale; nz *= hw * scale;
      pos.push(pts[i][0] + nx, 0, pts[i][1] + nz, pts[i][0] - nx, 0, pts[i][1] - nz);
      if (i > 0) {
        const a = base + (i - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  // Make every triangle face up so lighting is the same on all pieces.
  for (let t = 0; t < idx.length; t += 3) {
    const [i0, i1, i2] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    const ux = pos[i1] - pos[i0], uz = pos[i1 + 2] - pos[i0 + 2];
    const vx = pos[i2] - pos[i0], vz = pos[i2 + 2] - pos[i0 + 2];
    if (uz * vx - ux * vz < 0) { const k = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = k; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Normals of a flat ribbon all point up; enforce it in case of flipped quads.
  const n = g.attributes.normal.array;
  for (let i = 0; i < n.length; i += 3) { n[i] = 0; n[i + 1] = 1; n[i + 2] = 0; }
  return g;
}

// Dashed centre lines: cut each polyline into short pieces (on metres drawn, off metres skipped).
// Returns line records ({ w, p }) that buildRibbons can draw.
export function dashLines(lines, filter, { on = 3, off = 5, width = 0.3 } = {}) {
  const out = [];
  for (const ln of lines) {
    if (!filter(ln)) continue;
    let drawing = true, left = on, cur = [ln.p[0]];
    for (let i = 1; i < ln.p.length; i++) {
      let [ax, az] = ln.p[i - 1];
      const [bx, bz] = ln.p[i];
      let seg = Math.hypot(bx - ax, bz - az);
      while (seg > 1e-6) {
        const step = Math.min(left, seg), k = step / seg;
        const nx = ax + (bx - ax) * k, nz = az + (bz - az) * k;
        if (drawing) cur.push([nx, nz]);
        ax = nx; az = nz; seg -= step; left -= step;
        if (left <= 1e-6) {
          if (drawing && cur.length > 1) out.push({ w: width, p: cur });
          drawing = !drawing; left = drawing ? on : off; cur = [[ax, az]];
        }
      }
    }
    if (drawing && cur.length > 1) out.push({ w: width, p: cur });
  }
  return out;
}

// Small round "dots" at path joints hide gaps between ribbon pieces.
export function buildJoints(lines, filter, widthScale = 1, extra = 0) {
  const parts = [];
  const seen = new Set();
  for (const ln of lines) {
    if (!filter(ln)) continue;
    for (const i of [0, ln.p.length - 1]) {
      const [x, z] = ln.p[i];
      const key = `${Math.round(x)},${Math.round(z)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const c = new THREE.CircleGeometry((ln.w * widthScale + extra) / 2, 10);
      c.rotateX(-Math.PI / 2);
      c.translate(x, 0, z);
      parts.push(c.toNonIndexed());
    }
  }
  return parts.length ? mergeGeometries(parts, false) : null;
}

// ---------------------------------------------------------------- trees

// Tree record from build_campus.py: [x, z, height, crownRadius, shape, colour]
// shape 0 broadleaf, 1 conifer, 2 small ornamental, 3 palm; colour 0 green, 1 evergreen, 2 autumn red, 3 autumn yellow
const TREE_PALETTES = [
  ['#5a8f3a', '#649a40', '#4d8133', '#6fa347', '#557f37'],
  ['#3d6f36', '#46783b', '#355f31', '#4b7a40'],
  ['#a8673f', '#98603f', '#8e6a3c', '#7d8a3e'],
  ['#b49a45', '#a39042', '#8f963f', '#9aa045', '#7f9a3e'],
];
function jittered(geo, amount) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const h = Math.sin(p.getX(i) * 12.9898 + p.getY(i) * 78.233 + p.getZ(i) * 37.719) * 43758.5453;
    const j = 1 + ((h - Math.floor(h)) - 0.5) * amount;
    p.setXYZ(i, p.getX(i) * j, p.getY(i) * j, p.getZ(i) * j);
  }
  geo.computeVertexNormals();
  return geo;
}

export function buildTrees(trees) {
  const blobGeo = jittered(new THREE.IcosahedronGeometry(1, 1), 0.22);
  const coneGeo = jittered(new THREE.ConeGeometry(1, 1, 7, 2), 0.12);
  coneGeo.translate(0, 0.5, 0);
  const palmGeo = jittered(new THREE.IcosahedronGeometry(1, 0), 0.3);
  const trunkGeo = new THREE.CylinderGeometry(0.6, 1, 1, 6);
  trunkGeo.translate(0, 0.5, 0);

  const canopyMat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true });
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#7a5a42', roughness: 1 });
  const counts = { blob: 0, cone: 0, palm: 0 };
  for (const t of trees) {
    if (t[4] === 1) counts.cone++;
    else if (t[4] === 3) counts.palm++;
    else counts.blob += t[3] > 4.5 ? 2 : 1;
  }
  const blobs = new THREE.InstancedMesh(blobGeo, canopyMat, Math.max(1, counts.blob));
  const cones = new THREE.InstancedMesh(coneGeo, canopyMat, Math.max(1, counts.cone));
  const palms = new THREE.InstancedMesh(palmGeo, canopyMat, Math.max(1, counts.palm));
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const sc = new THREE.Vector3();
  const v = new THREE.Vector3();
  const n = { blob: 0, cone: 0, palm: 0 };
  const put = (mesh, key, pos, scale, colour, salt) => {
    m.compose(pos, q, scale);
    mesh.setMatrixAt(n[key], m);
    const pal = TREE_PALETTES[colour] || TREE_PALETTES[0];
    mesh.setColorAt(n[key], tmpColor.set(pal[Math.abs(Math.floor(pos.x * 7 + pos.z * 13 + salt)) % pal.length]));
    n[key]++;
  };
  trees.forEach(([x, z, h, r, shape, colour], i) => {
    q.setFromEuler(e.set(0, (x * 0.37 + z * 0.11) % 6.28, 0));
    let trunkH, trunkR;
    if (shape === 1) {
      trunkH = h * 0.14; trunkR = Math.max(0.2, r * 0.09);
      put(cones, 'cone', v.set(x, trunkH, z), sc.set(r, h - trunkH, r), colour, 0);
    } else if (shape === 3) {
      trunkH = h - 1.2; trunkR = 0.28;
      put(palms, 'palm', v.set(x, trunkH + 0.4, z), sc.set(r, 1.1, r), colour, 0);
    } else {
      // Crown sits on a trunk about a third of the tree's height; flatten wide, short trees.
      const ry = Math.min(r * 0.92, (h * 0.68) / 2);
      trunkH = Math.max(1.2, h - ry * 2);
      trunkR = Math.max(0.15, Math.min(0.7, r * 0.08));
      put(blobs, 'blob', v.set(x, trunkH + ry, z), sc.set(r, ry, r), colour, 0);
      if (r > 4.5) {
        put(blobs, 'blob', v.set(x + r * 0.4, trunkH + ry * 1.55, z - r * 0.28), sc.set(r * 0.6, ry * 0.6, r * 0.6), colour, 2);
      }
    }
    m.compose(v.set(x, 0, z), q.identity(), sc.set(trunkR, trunkH + 0.5, trunkR));
    trunks.setMatrixAt(i, m);
  });
  const group = new THREE.Group();
  for (const [mesh, key] of [[blobs, 'blob'], [cones, 'cone'], [palms, 'palm'], [trunks, null]]) {
    if (key) { mesh.count = n[key]; mesh.instanceColor.needsUpdate = true; }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

// ---------------------------------------------------------------- street lights

export function buildStreetLights(lines) {
  const pos = [];
  for (const ln of lines) {
    if (ln.c === 'water' || ln.hi) continue;
    const spacing = ln.c === 'road' ? 34 : 42;
    const off = ln.w / 2 + 1.2;
    let carry = spacing * 0.5;
    for (let i = 0; i < ln.p.length - 1; i++) {
      const [ax, az] = ln.p[i];
      const [bx, bz] = ln.p[i + 1];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.01) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      let t = carry;
      while (t < L) {
        const f = t / L;
        const side = (Math.floor(t) % 2) ? 1 : -1;
        pos.push(ax + (bx - ax) * f + nx * off * side, 4.2, az + (bz - az) * f + nz * off * side);
        t += spacing;
      }
      carry = t - L;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,236,190,1)');
  grad.addColorStop(0.25, 'rgba(255,200,120,0.55)');
  grad.addColorStop(1, 'rgba(255,170,80,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const mat = new THREE.PointsMaterial({
    size: 9, map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, color: new THREE.Color(1.6, 1.3, 1.0), opacity: 0,
  });
  const pts = new THREE.Points(g, mat);
  pts.renderOrder = 50;
  return pts;
}

// ---------------------------------------------------------------- building signs

// Monument signs in UC Davis colours: navy face, gold rule, white name. Text comes from canvas atlases.
const SIGN_W = 8, SIGN_H = 2, CELL_W = 512, CELL_H = 128, COLS = 4, ROWS = 32;

function drawSign(ctx, x, y, name) {
  ctx.fillStyle = '#022851';
  ctx.fillRect(x, y, CELL_W, CELL_H);
  ctx.fillStyle = '#ffbf00';
  ctx.fillRect(x, y, CELL_W, 9);
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('UC DAVIS', x + 22, y + 38);
  ctx.fillStyle = '#ffffff';
  let size = 44;
  const fit = (s) => { ctx.font = `700 ${s}px system-ui, sans-serif`; return ctx.measureText(name).width; };
  while (size > 28 && fit(size) > CELL_W - 44) size -= 2;
  if (fit(size) <= CELL_W - 44) {
    ctx.fillText(name, x + 22, y + 92);
    return;
  }
  // Two lines for long names.
  size = 30;
  ctx.font = `700 ${size}px system-ui, sans-serif`;
  const words = name.split(' ');
  let line1 = '';
  while (words.length && ctx.measureText(`${line1} ${words[0]}`.trim()).width < CELL_W - 44) line1 = `${line1} ${words.shift()}`.trim();
  let line2 = words.join(' ');
  while (line2 && ctx.measureText(line2).width > CELL_W - 44) line2 = `${line2.slice(0, -2)}…`.replace(/\s…$/, '…');
  ctx.fillText(line1, x + 22, y + 72);
  ctx.fillText(line2, x + 22, y + 108);
}

export function buildSigns(buildings, shortNames = {}) {
  const list = buildings.filter((b) => b.sign && b.name);
  const group = new THREE.Group();
  const materials = [];
  if (!list.length) return { group, materials };

  // Body and plinth, one instanced box each.
  const box = new THREE.BoxGeometry(1, 1, 1);
  box.translate(0, 0.5, 0);
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#1f2a36', roughness: 0.6 });
  const baseMat = new THREE.MeshStandardMaterial({ color: '#c9bfae', roughness: 0.9 });
  const bodies = new THREE.InstancedMesh(box, bodyMat, list.length);
  const bases = new THREE.InstancedMesh(box, baseMat, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  list.forEach((b, i) => {
    const [x, z, ang] = b.sign;
    q.setFromAxisAngle(up, ang);
    bases.setMatrixAt(i, m.compose(v.set(x, 0, z), q, sc.set(SIGN_W + 0.6, 0.45, 0.9)));
    bodies.setMatrixAt(i, m.compose(v.set(x, 0.45, z), q, sc.set(SIGN_W + 0.2, SIGN_H + 0.2, 0.4)));
  });
  for (const mesh of [bodies, bases]) { mesh.castShadow = true; mesh.receiveShadow = true; mesh.computeBoundingSphere(); group.add(mesh); }

  // Faces, both sides, grouped by atlas.
  const perAtlas = COLS * ROWS;
  for (let a = 0; a * perAtlas < list.length; a++) {
    const chunk = list.slice(a * perAtlas, (a + 1) * perAtlas);
    const canvas = document.createElement('canvas');
    canvas.width = CELL_W * COLS;
    canvas.height = CELL_H * Math.ceil(chunk.length / COLS);
    const ctx = canvas.getContext('2d');
    const rows = canvas.height / CELL_H;
    const faces = [];
    chunk.forEach((b, i) => {
      const col = i % COLS, row = Math.floor(i / COLS);
      drawSign(ctx, col * CELL_W, row * CELL_H, shortNames[b.name] || b.name);
      const u0 = col / COLS, u1 = (col + 1) / COLS, v1 = 1 - row / rows, v0 = 1 - (row + 1) / rows;
      const [x, z, ang] = b.sign;
      for (const side of [1, -1]) {
        const g = new THREE.PlaneGeometry(SIGN_W, SIGN_H);
        const uv = g.attributes.uv;
        for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) ? u1 : u0, uv.getY(k) ? v1 : v0);
        g.translate(0, 0.45 + 0.1 + SIGN_H / 2, 0.21);
        g.rotateY(ang + (side < 0 ? Math.PI : 0));
        g.translate(x, 0, z);
        faces.push(g);
      }
    });
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.12 });
    materials.push(mat);
    const mesh = new THREE.Mesh(mergeGeometries(faces), mat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return { group, materials };
}
