// Weather in the world, driven by the National Weather Service forecast for Davis:
// drifting clouds that cast shadows, rain streaks around the camera, fog, and a greyer, dimmer sky.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const LOOKS = {
  //        clouds  rain  fogNear fogFar  light  grey
  clear:  { clouds: 0, rain: 0, fog: [1900, 5600], light: 1.0, grey: 0.0 },
  partly: { clouds: 7, rain: 0, fog: [1800, 5400], light: 0.95, grey: 0.05 },
  cloudy: { clouds: 16, rain: 0, fog: [1300, 4400], light: 0.72, grey: 0.25 },
  rain:   { clouds: 18, rain: 1, fog: [700, 2600], light: 0.55, grey: 0.45 },
  storm:  { clouds: 22, rain: 1.6, fog: [500, 2000], light: 0.42, grey: 0.6 },
  fog:    { clouds: 4, rain: 0, fog: [120, 1100], light: 0.7, grey: 0.6 },
};
const GREY = new THREE.Color('#a9b2ba');

export function lookFromForecast(text = '') {
  const t = text.toLowerCase();
  if (/thunder/.test(t)) return 'storm';
  if (/rain|shower|drizzle/.test(t)) return 'rain';
  if (/fog|haze|mist|smoke/.test(t)) return 'fog';
  if (/mostly cloudy|overcast|^cloudy/.test(t)) return 'cloudy';
  if (/partly|mostly sunny|few clouds/.test(t)) return 'partly';
  return 'clear';
}

export function createWeather({ scene, controls, sun, hemi }) {
  const group = new THREE.Group();
  scene.add(group);

  // ---- clouds: soft low-poly puffs high above campus
  const puffs = [];
  for (let i = 0; i < 5; i++) {
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.scale(1, 0.55, 1).translate((i - 2) * 0.9, Math.sin(i * 2.1) * 0.25, Math.cos(i * 1.7) * 0.5);
    puffs.push(g);
  }
  const cloudGeo = mergeGeometries(puffs, false);
  // The visible clouds are drawn by the sky dome (sky.js); these puffs are invisible and only cast moving shadows.
  const cloudMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const clouds = [];
  const ring = new THREE.Group(); // follows the view so clouds sit on the horizon wherever you look
  group.add(ring);
  for (let i = 0; i < 22; i++) {
    const m = new THREE.Mesh(cloudGeo, cloudMat);
    const s = 40 + ((i * 37) % 50);
    m.scale.set(s, s * 0.8, s * 0.9);
    const ang = i * 2.399, rad = i < 4 ? 120 + i * 90 : 450 + ((i * 137) % 1100);
    m.position.set(Math.cos(ang) * rad, (i < 4 ? 230 : 120) + ((i * 47) % 90), Math.sin(ang) * rad);
    m.rotation.y = i;
    m.castShadow = true;
    m.visible = false;
    ring.add(m);
    clouds.push(m);
  }

  // ---- rain: streaks wrapped in a box around the camera target, animated in the shader
  const N = 9000, BOX = new THREE.Vector3(900, 420, 900);
  const pos = new Float32Array(N * 6);
  for (let i = 0; i < N; i++) {
    const x = Math.random() * BOX.x, y = Math.random() * BOX.y, z = Math.random() * BOX.z;
    pos.set([x, y, z, x - 0.6, y + 7, z - 0.3], i * 6);
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const rainMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uBox: { value: BOX }, uAlpha: { value: 0 } },
    vertexShader: `
      uniform float uTime; uniform vec3 uCenter; uniform vec3 uBox;
      varying float vFade;
      void main() {
        vec3 p = position;
        p.y = mod(p.y - uTime * 70.0, uBox.y);
        p.x = mod(p.x - uCenter.x, uBox.x) + uCenter.x - uBox.x * 0.5;
        p.z = mod(p.z - uCenter.z, uBox.z) + uCenter.z - uBox.z * 0.5;
        vFade = smoothstep(0.0, 40.0, p.y) * (1.0 - smoothstep(uBox.y - 60.0, uBox.y, p.y));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform float uAlpha; varying float vFade;
      void main() { gl_FragColor = vec4(0.82, 0.88, 0.95, uAlpha * vFade); }`,
  });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  rain.visible = false;
  rain.renderOrder = 200;
  group.add(rain);

  // ---- state; lighting is scaled on top of whatever day/night set, never compounded
  let look = 'clear', mode = 'live', forecast = '';
  let k = { light: 1, grey: 0, fogNear: 1900, fogFar: 5600, rain: 0, clouds: 0 };
  const goal = { ...k };
  const written = { sun: null, hemi: null, bg: null, near: null, far: null };
  let seeFar = null; // { near, far } asked for by other code (the planner widens the fog to show a long route)
  const base = { sun: sun.intensity, hemi: hemi.intensity, bg: scene.background.clone() };
  let t = 0;

  function set(name) {
    look = LOOKS[name] ? name : 'clear';
    const L = LOOKS[look];
    Object.assign(goal, { light: L.light, grey: L.grey, fogNear: L.fog[0], fogFar: L.fog[1], rain: L.rain, clouds: L.clouds });
  }

  function update(dt) {
    t += dt;
    const a = Math.min(1, dt * 0.8);
    for (const key of Object.keys(goal)) k[key] += (goal[key] - k[key]) * a;
    // Pick up new base values if day/night changed them since we last wrote.
    if (written.sun === null || Math.abs(sun.intensity - written.sun) > 1e-6) base.sun = sun.intensity;
    if (written.hemi === null || Math.abs(hemi.intensity - written.hemi) > 1e-6) base.hemi = hemi.intensity;
    if (written.bg === null || scene.background.getHex() !== written.bg) base.bg.copy(scene.background);
    sun.intensity = written.sun = base.sun * k.light;
    hemi.intensity = written.hemi = base.hemi * (0.75 + 0.25 * k.light);
    scene.background.copy(base.bg).lerp(GREY.clone().multiply(base.bg).multiplyScalar(1.25), k.grey);
    written.bg = scene.background.getHex();
    if (scene.fog) {
      scene.fog.color.copy(scene.background);
      // Someone else changed the fog since we last wrote it: values beyond the clear-day default are a request
      // to see farther, and anything at or below it (the planner's reset) clears that request.
      if (written.near !== null && (scene.fog.near !== written.near || scene.fog.far !== written.far)) {
        seeFar = scene.fog.near > LOOKS.clear.fog[0] ? { near: scene.fog.near, far: scene.fog.far } : null;
      }
      scene.fog.near = written.near = Math.max(k.fogNear, seeFar?.near ?? 0);
      scene.fog.far = written.far = Math.max(k.fogFar, seeFar?.far ?? 0);
    }
    // Clouds drift east with the prevailing wind and wrap around.
    const shown = Math.round(k.clouds);
    ring.position.lerp(new THREE.Vector3(controls.target.x, 0, controls.target.z), Math.min(1, dt * 0.5));
    ring.rotation.y += dt * 0.004; // slow drift
    clouds.forEach((c, i) => { c.visible = i < shown; });
    rain.visible = k.rain > 0.02;
    rainMat.uniforms.uAlpha.value = Math.min(0.55, 0.38 * k.rain);
    rainMat.uniforms.uTime.value = t;
    rainMat.uniforms.uCenter.value.copy(controls.target);
  }

  return {
    update,
    setForecast(text) { forecast = text; if (mode === 'live') set(lookFromForecast(text)); },
    setMode(m) { mode = m; set(m === 'live' ? lookFromForecast(forecast) : m); },
    get look() { return look; },
    get grey() { return k.grey; },
    get cover() { return Math.min(1, k.clouds / 18); },
    get mode() { return mode; },
  };
}
