// Sky dome: a soft gradient from a hazy horizon (the fog colour, so the ground melts into it)
// up to a deeper blue, a glow around the sun, and stars at night. Weather greys it out.
import * as THREE from 'three';

const vert = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
    vec4 p = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // always at the far plane
  }`;

const frag = /* glsl */`
  uniform vec3 uHorizon, uZenith, uSunDir, uSunColor;
  uniform float uNight, uGrey, uCover, uTime;
  varying vec3 vDir;
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(h2(i), h2(i + vec2(1, 0)), u.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return v;
  }
  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);
    // Wide haze band near the horizon, deeper colour overhead.
    vec3 col = mix(uHorizon, uZenith, pow(smoothstep(-0.01, 0.22, h), 0.8));
    // Warm glow around the sun, softer in grey weather and gone at night.
    float s = max(dot(d, normalize(uSunDir)), 0.0);
    float glow = (pow(s, 12.0) * 0.35 + pow(s, 400.0) * 0.9) * (1.0 - uNight) * (1.0 - uGrey * 0.85);
    col += uSunColor * glow;
    // Soft clouds on a virtual cloud deck: fbm projected onto a plane above, drifting with time.
    if (uCover > 0.01) {
      vec2 uv = d.xz / (d.y + 0.12) * 1.6 + vec2(uTime * 0.004, uTime * 0.0015);
      float n = fbm(uv);
      float t = 0.68 - uCover * 0.3;
      float c = smoothstep(t - 0.06, t + 0.12, n);
      c *= smoothstep(0.0, 0.035, h);                            // thin out into the haze
      float shade = 0.86 + 0.14 * smoothstep(t, t + 0.25, n);
      vec3 cloudDay = mix(vec3(1.0), vec3(0.78, 0.81, 0.85), uGrey) * shade;
      vec3 cloudNight = vec3(0.10, 0.13, 0.19);
      col = mix(col, mix(cloudDay, cloudNight, uNight), c * 0.96);
    }
    // Stars at night (fewer near the horizon haze and in cloudy weather).
    if (uNight > 0.01) {
      vec3 cell = floor(d * 320.0);
      float r = hash(cell);
      float star = step(0.9965, r) * smoothstep(0.05, 0.35, h) * (1.0 - uGrey);
      col += vec3(0.85, 0.9, 1.0) * star * uNight * (0.4 + 0.6 * hash(cell + 7.0));
    }
    // Below the horizon, fade to the fog colour so there is never a seam.
    col = mix(uHorizon, col, smoothstep(-0.02, 0.02, d.y));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const DAY_ZENITH = new THREE.Color('#1f63c4');
const NIGHT_ZENITH = new THREE.Color('#03070f');

export function createSky(scene) {
  const uniforms = {
    uHorizon: { value: new THREE.Color() },
    uZenith: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.3) },
    uSunColor: { value: new THREE.Color('#fff1d6') },
    uNight: { value: 0 },
    uGrey: { value: 0 },
    uCover: { value: 0 },
    uTime: { value: 0 },
  };
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 48, 24),
    new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false }),
  );
  mesh.scale.setScalar(5000);
  mesh.renderOrder = -1000;
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = false;
  scene.add(mesh);
  const tmp = new THREE.Color();

  // horizon: current fog colour (day/night and weather already drive it)
  function update(camera, { night = 0, grey = 0, cover = 0, dt = 0, sunDir } = {}) {
    uniforms.uCover.value = cover;
    uniforms.uTime.value += dt;
    mesh.position.copy(camera.position);
    uniforms.uHorizon.value.copy(scene.fog ? scene.fog.color : scene.background);
    tmp.copy(DAY_ZENITH).lerp(NIGHT_ZENITH, night);
    uniforms.uZenith.value.copy(tmp).lerp(uniforms.uHorizon.value, Math.min(1, grey * 1.2));
    uniforms.uNight.value = night;
    uniforms.uGrey.value = grey;
    if (sunDir) uniforms.uSunDir.value.copy(sunDir).normalize();
  }
  return { mesh, update };
}
