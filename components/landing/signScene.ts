// The landing hero in WebGL, built the way haoqi.design builds theirs: a glass word that refracts
// what is behind it (a flat field, the grid hairlines and falling stickers), lit from the pointer.
// The glass shader and the sticker motion follow theirs; the numbers are theirs unless noted.
// Loaded with a dynamic import after first paint, so none of three.js is in the page's first load.
import * as THREE from "three";
import { Font, type FontData } from "three/addons/loaders/FontLoader.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { cellRect, drawStickers } from "./stickers";

export type SignOptions = {
  host: HTMLElement;
  canvas: HTMLCanvasElement;
  slot: HTMLElement;
  text: string;
  field: string;
  reduced: boolean;
  onReady: () => void;
};

const FOV = 35;
const CAM_Z = 22;
const STICKER_Z = -6;
const MAX_STICKERS = 400;

const glassVertex = /* glsl */ `
varying vec3 worldNormal;
varying vec3 eyeVector;
varying float modelLocalY;
void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
  worldNormal = normalize(modelMatrix * vec4(normal, 0.0)).xyz;
  eyeVector = normalize(worldPos.xyz - cameraPosition);
  modelLocalY = position.y;
}`;

// Their dark-theme path: RGB refraction (loop of 3), tone controls, hard-light tint from B (bottom)
// to A (top) that is stronger where the glass is seen edge-on, then specular and a side fresnel.
const glassFragment = /* glsl */ `
uniform sampler2D uTexture;
uniform vec2 uScreenResolutionPx;
uniform float uIorR;
uniform float uIorG;
uniform float uIorB;
uniform float uRefractPower;
uniform float uChromaticAberration;
uniform float uSaturation;
uniform float uBrightness;
uniform float uContrast;
uniform float uShininess;
uniform float uDiffuseness;
uniform float uFresnelPower;
uniform float uFresnelStrength;
uniform float uSpecularStrength;
uniform vec3 uFresnelSideDir;
uniform vec3 uLight;
uniform vec3 uTintA;
uniform vec3 uTintB;
uniform vec2 uTintLocalYRange;
uniform float uTintMinAlpha;
uniform float uTintMaxAlpha;
varying vec3 worldNormal;
varying vec3 eyeVector;
varying float modelLocalY;

float random(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 sat(vec3 rgb, float k) { return mix(vec3(dot(rgb, vec3(0.2125, 0.7154, 0.0721))), rgb, k); }

void main() {
  vec2 uv = gl_FragCoord.xy / uScreenResolutionPx;
  vec3 normal = normalize(worldNormal);
  vec3 eyeDir = normalize(eyeVector);

  vec3 color = vec3(0.0);
  float noise = random(uv) * 0.025;
  vec3 rR = refract(eyeDir, normal, 1.0 / uIorR);
  vec3 rG = refract(eyeDir, normal, 1.0 / uIorG);
  vec3 rB = refract(eyeDir, normal, 1.0 / uIorB);
  for (int i = 0; i < 3; i++) {
    float slide = float(i) / 3.0 * 0.1 + noise;
    float offset = (uRefractPower + slide) * uChromaticAberration;
    color.r += texture2D(uTexture, uv + rR.xy * offset).r;
    color.g += texture2D(uTexture, uv + rG.xy * offset).g;
    color.b += texture2D(uTexture, uv + rB.xy * offset).b;
  }
  color /= 3.0;
  color = sat(color, uSaturation);
  color *= uBrightness;
  color = (color - 0.5) * uContrast + 0.5;
  color = max(color, 0.0);

  float yk = clamp((modelLocalY - uTintLocalYRange.x) / max(uTintLocalYRange.y - uTintLocalYRange.x, 1e-5), 0.0, 1.0);
  vec3 tint = mix(uTintB, uTintA, yk);
  float edge = clamp(1.0 - abs(dot(normal, eyeDir)), 0.0, 1.0);
  float alpha = mix(uTintMaxAlpha, uTintMinAlpha, edge);
  vec3 base = clamp(color, 0.0, 1.0);
  vec3 hard = mix(2.0 * base * tint, 1.0 - 2.0 * (1.0 - tint) * (1.0 - base), step(vec3(0.5), tint));
  color = mix(color, hard, alpha);

  vec3 l = normalize(-uLight);
  vec3 h = normalize(eyeDir + l);
  float spec = pow(abs(dot(normal, h)), uShininess) + max(0.0, dot(normal, l)) * uDiffuseness;
  color += spec * uSpecularStrength;

  float f = pow(1.0 - abs(dot(eyeDir, normal)), uFresnelPower);
  color += f * smoothstep(-0.5, 0.5, dot(normal, normalize(uFresnelSideDir))) * uFresnelStrength;

  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;

// The flat field and its hairline grid, in CSS pixels from the top left. "+" marks where lines cross.
// uHalf is half a line's width in CSS pixels, wider in the half-resolution pass so lines don't drop out.
const fieldVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const fieldFragment = /* glsl */ `
uniform vec3 uField;
uniform vec2 uCss;
uniform float uHalf;
uniform float uXs[8];
uniform float uYs[6];
uniform int uNx;
uniform int uNy;
varying vec2 vUv;
void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y) * uCss;
  float line = 0.0;
  float dx = 1e4;
  float dy = 1e4;
  for (int i = 0; i < 8; i++) { if (i >= uNx) break; float d = abs(p.x - uXs[i]); dx = min(dx, d); }
  for (int i = 0; i < 6; i++) { if (i >= uNy) break; float d = abs(p.y - uYs[i]); dy = min(dy, d); }
  if (dx < uHalf || dy < uHalf) line = 0.13;
  bool plus = (dx < uHalf * 1.5 && dy < 6.0) || (dy < uHalf * 1.5 && dx < 6.0);
  if (plus && uNx > 0 && uNy > 0) line = 0.6;
  gl_FragColor = vec4(mix(uField, vec3(1.0), line), 1.0);
  #include <colorspace_fragment>
}`;

const stickerVertex = /* glsl */ `
attribute vec4 uvRect;
varying vec2 vAtlasUv;
void main() {
  vAtlasUv = uvRect.xy + uv * uvRect.zw;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;

const stickerFragment = /* glsl */ `
uniform sampler2D map;
varying vec2 vAtlasUv;
void main() {
  vec4 color = texture2D(map, vAtlasUv);
  if (color.a < 0.01) discard;
  gl_FragColor = color;
  #include <colorspace_fragment>
}`;

type Sticker = {
  pos: THREE.Vector3;
  startY: number;
  fall: number;
  rot: number;
  spin: number;
  scale: number;
  tex: number;
  windPhase: number;
  windAmp: number;
  emitAt: number;
  started: boolean;
  dead: boolean;
  oneShot: boolean;
  origin: THREE.Vector3;
};

const damp = THREE.MathUtils.damp;
const rand = Math.random;

export async function start(o: SignOptions): Promise<() => void> {
  const { host, canvas, slot, reduced } = o;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  const mobile = matchMedia("(max-width: 760px)").matches;
  const dpr = Math.min(devicePixelRatio || 1, mobile ? 1.5 : 2);
  renderer.setPixelRatio(dpr);
  renderer.autoClear = false;

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
  camera.position.set(0, 0, CAM_Z);
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // Field + grid
  const fieldUniforms = {
    uField: { value: new THREE.Color(o.field) },
    uCss: { value: new THREE.Vector2(1, 1) },
    uHalf: { value: 0.5 },
    uXs: { value: new Array(8).fill(0) },
    uYs: { value: new Array(6).fill(0) },
    uNx: { value: 0 },
    uNy: { value: 0 },
  };
  const fieldScene = new THREE.Scene();
  fieldScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: fieldUniforms, vertexShader: fieldVertex, fragmentShader: fieldFragment, depthTest: false, depthWrite: false })));

  // What the glass sees: the field and the stickers, at half resolution.
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true });

  // The word
  const fontData = (await (await fetch("/sign/font.json")).json()) as FontData;
  const font = new Font(fontData);
  const shapes = font.generateShapes(o.text, 1);
  const extruded = new THREE.ExtrudeGeometry(shapes, { depth: 0.05, curveSegments: 10, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.06, bevelOffset: -0.045, bevelSegments: 10 });
  extruded.deleteAttribute("uv");
  extruded.deleteAttribute("normal");
  const geometry = mergeVertices(extruded, 1e-4);
  extruded.dispose();
  geometry.computeVertexNormals();
  geometry.center();
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const gw = box.max.x - box.min.x;
  const gh = box.max.y - box.min.y;

  const res = new THREE.Vector2(1, 1);
  const glass = new THREE.ShaderMaterial({
    vertexShader: glassVertex,
    fragmentShader: glassFragment,
    uniforms: {
      uTexture: { value: rt.texture },
      uScreenResolutionPx: { value: res },
      uIorR: { value: 1.15 },
      uIorG: { value: 1.18 },
      uIorB: { value: 1.22 },
      uRefractPower: { value: 0.72 },
      uChromaticAberration: { value: 0.14 },
      uSaturation: { value: 1.2 },
      uBrightness: { value: 0.6 },
      uContrast: { value: 0.98 },
      uShininess: { value: 100 },
      uDiffuseness: { value: 0.05 },
      uFresnelPower: { value: 3 },
      uFresnelStrength: { value: 0.72 },
      uSpecularStrength: { value: 1.2 },
      uFresnelSideDir: { value: new THREE.Vector3(-1, 0.3, 1) },
      uLight: { value: new THREE.Vector3(4, 9, 0.5) },
      uTintA: { value: new THREE.Color("#ffffff") },
      uTintB: { value: new THREE.Color("#b9b9b4") },
      uTintLocalYRange: { value: new THREE.Vector2(box.min.y, box.max.y) },
      uTintMinAlpha: { value: 1 },
      uTintMaxAlpha: { value: 0.4 },
    },
  });
  const word = new THREE.Mesh(geometry, glass);
  const spinner = new THREE.Group();
  spinner.add(word);
  const signGroup = new THREE.Group();
  signGroup.add(spinner);
  const signScene = new THREE.Scene();
  signScene.add(signGroup);
  // Their intro: the model turns in from 240° to rest at 4°.
  const REST = THREE.MathUtils.degToRad(4);
  spinner.rotation.y = reduced ? REST : THREE.MathUtils.degToRad(240);

  // Stickers
  const atlas = await drawStickers();
  const tex = new THREE.CanvasTexture(atlas.canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const plane = new THREE.PlaneGeometry(2, 2);
  const uvRects = new THREE.InstancedBufferAttribute(new Float32Array(MAX_STICKERS * 4), 4);
  plane.setAttribute("uvRect", uvRects);
  const stickerMat = new THREE.ShaderMaterial({ uniforms: { map: { value: tex } }, vertexShader: stickerVertex, fragmentShader: stickerFragment, transparent: true, depthWrite: false });
  const stickers = new THREE.InstancedMesh(plane, stickerMat, MAX_STICKERS);
  stickers.frustumCulled = false;
  stickers.count = 0;
  const stickerScene = new THREE.Scene();
  stickerScene.add(stickers);
  const rects = Array.from({ length: atlas.count }, (_, i) => cellRect(i, atlas.count));

  // Sizes in world units, set by layout()
  const cfg = { width: 32, clickWidth: 10, height: 24, clickHeight: 8, top: 24, fall: 48, zDepth: 4, wind: 1.8, windFreq: 0.3, scale: 1.4, spin: 0.8, speed: 1.8 };
  let W = 1, H = 1, wpp = 0.01, signW = 1, signH = 1;
  const signHome = new THREE.Vector3();

  function layout() {
    const r = host.getBoundingClientRect();
    W = Math.max(1, r.width);
    H = Math.max(1, r.height);
    renderer.setSize(W, H, false);
    res.set(W * dpr, H * dpr);
    rt.setSize(Math.round(W * dpr * 0.5), Math.round(H * dpr * 0.5));
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    fieldUniforms.uCss.value.set(W, H);

    // World units per CSS pixel on the word's plane (z = 0) and on the stickers' plane.
    const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    wpp = (2 * CAM_Z * t) / H;
    const sh = 2 * (CAM_Z - STICKER_Z) * t;
    const sw = sh * (W / H);
    const size = Math.min(sh * 0.06, sw * 0.075);
    Object.assign(cfg, { width: sw * 0.95, clickWidth: sw * 0.18, height: sh * 0.9, clickHeight: sh * 0.12, top: sh / 2 + size * 1.5, fall: sh + size * 3, wind: sh * 0.04, scale: size, speed: sh / 15 });

    const s = slot.getBoundingClientRect();
    const cx = s.left - r.left + s.width / 2;
    const cy = s.top - r.top + s.height / 2;
    signHome.set((cx - W / 2) * wpp, -(cy - H / 2) * wpp, 0);
    // A margin inside the slot: at rest the word turns 4°, so the near end reads larger than it measures.
    const k = Math.min((s.width * 0.88 * wpp) / gw, (s.height * 0.86 * wpp) / gh);
    word.scale.setScalar(k);
    signW = gw * k;
    signH = gh * k;

    const shown = (sel: string) => [...host.querySelectorAll<HTMLElement>(sel)].filter((el) => el.getClientRects().length).map((el) => el.getBoundingClientRect());
    const xs = shown("[data-gx]").map((b) => b.left - r.left).slice(0, 8);
    const ys = shown("[data-gy]").map((b) => b.top - r.top).slice(0, 6);
    xs.forEach((v, i) => (fieldUniforms.uXs.value[i] = v));
    ys.forEach((v, i) => (fieldUniforms.uYs.value[i] = v));
    fieldUniforms.uNx.value = xs.length;
    fieldUniforms.uNy.value = ys.length;
  }

  // Sticker motion
  let clock = 0;
  let lastEmit = 0;
  let list: Sticker[] = [];
  const unused = (taken: Set<number>) => {
    const free = rects.map((_, i) => i).filter((i) => !taken.has(i));
    return free.length ? free[Math.floor(rand() * free.length)] : Math.floor(rand() * rects.length);
  };
  const make = (oneShot: boolean, tex: number): Sticker => ({ pos: new THREE.Vector3(), startY: 0, fall: 0, rot: 0, spin: 0, scale: 1, tex, windPhase: 0, windAmp: 0, emitAt: 0, started: true, dead: false, oneShot, origin: new THREE.Vector3() });
  function spawn(p: Sticker, click: boolean) {
    const h = click ? cfg.clickHeight : cfg.height;
    const g = Math.min(0.5 * h, 8);
    const v = click ? cfg.top + (2 * rand() - 1) * g : cfg.top + rand() * h;
    p.pos.set(p.origin.x + (rand() - 0.5) * (click ? cfg.clickWidth : cfg.width), p.origin.y + v, p.origin.z + (rand() - 0.5) * cfg.zDepth + STICKER_Z);
    p.startY = p.pos.y;
    p.fall = cfg.speed * (0.6 + 0.8 * rand());
    p.rot = rand() * Math.PI * 2;
    p.spin = (rand() - 0.5) * cfg.spin * 2;
    p.windPhase = rand() * Math.PI * 2;
    p.windAmp = 0.3 + rand() * cfg.wind;
    p.dead = false;
    p.started = true;
  }

  function seed() {
    const order = rects.map((_, i) => i).sort(() => rand() - 0.5);
    list = order.map((t) => make(false, t));
    if (reduced) {
      // No falling: a few stickers resting where they would be mid-fall.
      list.forEach((p) => { spawn(p, false); p.pos.y = (rand() - 0.5) * cfg.fall * 0.8; p.startY = p.pos.y + cfg.fall / 2; p.fall = 0; p.spin = 0; p.windAmp = 0; });
    } else {
      list.forEach((p) => spawn(p, false));
      // The first few start inside the frame so the field isn't empty while they arrive.
      list.slice(0, 4).forEach((p) => { p.pos.y -= cfg.top + rand() * cfg.fall * 0.3; p.startY = p.pos.y + cfg.fall * 0.15; });
    }
  }

  function burst(at: THREE.Vector3) {
    let t = clock + 0.05 * rand();
    const order = rects.map((_, i) => i).sort(() => rand() - 0.5);
    const shots = order.map((i) => {
      const p = make(true, i);
      p.started = false;
      p.emitAt = t;
      t += 0.04 + 0.04 * rand();
      p.origin.set(at.x, at.y - cfg.top, 0);
      return p;
    });
    list = list.filter((p) => !p.oneShot || !p.dead).concat(shots);
    const one = list.filter((p) => p.oneShot);
    if (one.length > MAX_STICKERS - rects.length) list = list.filter((p) => !p.oneShot).concat(one.slice(-(MAX_STICKERS - rects.length)));
  }

  const dummy = new THREE.Object3D();
  function stepStickers(dt: number) {
    clock += dt;
    const taken = new Set<number>();
    for (const p of list) if (!p.oneShot && !p.dead && p.started) taken.add(p.tex);
    const live: Sticker[] = [];
    for (const p of list) {
      if (!p.started) {
        if (clock < p.emitAt) continue;
        spawn(p, p.oneShot);
      }
      if (p.dead) continue;
      p.pos.y -= p.fall * dt;
      p.pos.x += Math.sin(clock * cfg.windFreq + p.windPhase) * p.windAmp * dt;
      p.rot += p.spin * dt;
      // Stickers from a click fall a set distance; the steady ones fall until they're past the bottom edge.
      const endY = p.oneShot ? p.startY - cfg.fall : -cfg.top;
      const n = THREE.MathUtils.clamp((p.startY - p.pos.y) / Math.max(p.startY - endY, 1e-3), 0, 1);
      p.scale = reduced ? 1 : THREE.MathUtils.clamp(n < 0.05 ? n / 0.05 : n > 0.9 ? (1 - n) / 0.1 : 1, 0, 1);
      if (p.pos.y < endY) {
        if (p.oneShot) { p.dead = true; continue; }
        taken.delete(p.tex);
        p.tex = unused(taken);
        p.emitAt = Math.max(lastEmit, clock) + 0.04 + 0.04 * rand();
        lastEmit = p.emitAt;
        p.origin.set(0, 0, 0);
        p.started = false;
        continue;
      }
      live.push(p);
    }
    live.sort((a, b) => a.pos.z - b.pos.z);
    const n = Math.min(live.length, MAX_STICKERS);
    for (let i = 0; i < n; i++) {
      const p = live[i];
      const s = cfg.scale * p.scale;
      dummy.position.copy(p.pos);
      dummy.rotation.set(0, 0, p.rot);
      dummy.scale.set(s, s, 1);
      dummy.updateMatrix();
      stickers.setMatrixAt(i, dummy.matrix);
      const [x, y, w, h] = rects[p.tex];
      uvRects.setXYZW(i, x, y, w, h);
    }
    stickers.count = n;
    stickers.instanceMatrix.needsUpdate = true;
    uvRects.needsUpdate = true;
  }

  // Pointer: the camera leans toward it and the light swings to face it.
  const pointer = new THREE.Vector2();
  let inside = false;
  let lightAngle = Math.atan2(9, 4);
  const LIGHT_R = Math.hypot(4, 9);
  const onMove = (e: PointerEvent) => {
    const r = host.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  };
  const onLeave = () => { inside = false; };

  // Click on the field (not on a link, button or field) drops a handful of stickers there.
  const ray = new THREE.Raycaster();
  const zPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -STICKER_Z);
  let down: { x: number; y: number; t: number } | null = null;
  const onDown = (e: PointerEvent) => { down = e.isPrimary ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; };
  const onUp = (e: PointerEvent) => {
    const d = down;
    down = null;
    if (!d || reduced || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || performance.now() - d.t > 600) return;
    if ((e.target as HTMLElement).closest("a, button, input, textarea, select, label")) return;
    if (String(getSelection() ?? "").trim()) return;
    const r = host.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1)), camera);
    const at = new THREE.Vector3();
    if (ray.ray.intersectPlane(zPlane, at)) burst(at);
  };

  host.addEventListener("pointermove", onMove, { passive: true });
  host.addEventListener("pointerleave", onLeave);
  host.addEventListener("pointerdown", onDown);
  host.addEventListener("pointerup", onUp);

  // Render only while the hero is on screen and the tab is visible.
  let visible = true;
  const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) kick(); });
  io.observe(host);
  const onVis = () => { if (!document.hidden) kick(); };
  document.addEventListener("visibilitychange", onVis);
  const ro = new ResizeObserver(() => { layout(); if (reduced) draw(0); });
  ro.observe(host);
  ro.observe(slot);

  function draw(dt: number) {
    const t = clock;
    // Camera: lean toward the pointer (their strength 1.4 on a 43-unit frame is about 3% of the view).
    const lean = H * wpp * 0.03;
    const tx = inside && !reduced ? pointer.x * lean : 0;
    const ty = inside && !reduced ? pointer.y * lean : 0;
    camera.position.x = damp(camera.position.x, tx, inside ? 5 : 1.5, dt);
    camera.position.y = damp(camera.position.y, ty, inside ? 5 : 1.5, dt);
    camera.lookAt(0, 0, 0);

    // Float and intro spin
    signGroup.position.copy(signHome);
    if (!reduced) signGroup.position.y += (0.18 * Math.sin(1.2 * t) + 0.06 * Math.sin(0.6 * t)) * signH * 0.2;
    spinner.rotation.y = damp(spinner.rotation.y, REST, 4, dt);

    // Light faces the pointer, measured from the word's centre.
    if (inside) {
      const px = (pointer.x * W) / 2 * wpp - signHome.x;
      const py = (pointer.y * H) / 2 * wpp - signHome.y;
      if (px * px + py * py > 1e-6) {
        const target = Math.atan2(-py, -px);
        const d = Math.atan2(Math.sin(target - lightAngle), Math.cos(target - lightAngle));
        lightAngle += d * (1 - Math.exp(-6 * dt));
      }
    }
    glass.uniforms.uLight.value.set(LIGHT_R * Math.cos(lightAngle), LIGHT_R * Math.sin(lightAngle), 0.5);

    renderer.setRenderTarget(rt);
    renderer.clear();
    fieldUniforms.uHalf.value = Math.max(0.5, 1 / dpr);
    renderer.render(fieldScene, ortho);
    renderer.render(stickerScene, camera);
    renderer.setRenderTarget(null);
    renderer.clear();
    fieldUniforms.uHalf.value = 0.5;
    renderer.render(fieldScene, ortho);
    renderer.render(stickerScene, camera);
    renderer.render(signScene, camera);
  }

  let raf = 0;
  let last = performance.now();
  let stopped = false;
  function frame(now: number) {
    raf = 0;
    if (stopped || !visible || document.hidden) return;
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    stepStickers(reduced ? 0 : dt);
    draw(dt);
    if (!reduced || Math.abs(spinner.rotation.y - REST) > 1e-3) raf = requestAnimationFrame(frame);
  }
  function kick() {
    if (stopped || raf || reduced) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  layout();
  seed();
  stepStickers(0);
  draw(0);
  o.onReady();
  if (reduced) { draw(1); } else kick();

  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    io.disconnect();
    ro.disconnect();
    host.removeEventListener("pointermove", onMove);
    host.removeEventListener("pointerleave", onLeave);
    document.removeEventListener("visibilitychange", onVis);
    host.removeEventListener("pointerdown", onDown);
    host.removeEventListener("pointerup", onUp);
    geometry.dispose();
    glass.dispose();
    plane.dispose();
    stickerMat.dispose();
    tex.dispose();
    rt.dispose();
    renderer.dispose();
  };
}
