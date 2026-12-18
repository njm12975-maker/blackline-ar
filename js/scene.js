// 3D 렌더링: 현실 카메라 위에 투명하게 합성되는 월드 + 1인칭 무기 레이어 + 이펙트
import * as THREE from 'three';
import { AR, fovs } from './ar.js';
import { TEX, MAT, initMaterials, buildGrenade } from './models.js';

export const FLOOR = -1.45; // 폰 높이 기준 바닥(약 1.45m 아래)
export const W = {};

export function initScene(canvas) {
  initMaterials();
  const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  r.setPixelRatio(Math.min(devicePixelRatio, 2));
  r.setClearColor(0x000000, 0);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
  r.autoClear = false;
  W.r = r;
  W.scene = new THREE.Scene();
  W.cam = new THREE.PerspectiveCamera(50, 1, 0.05, 400);
  W.scene.add(W.cam);
  W.hemi = new THREE.HemisphereLight(0xdde8ff, 0x3a3226, 1.2); W.scene.add(W.hemi);
  W.sun = new THREE.DirectionalLight(0xfff1dd, 2.2); W.sun.position.set(3, 8, 2); W.scene.add(W.sun);
  W.flash = new THREE.PointLight(0xffa040, 0, 6, 2); W.scene.add(W.flash);

  // 1인칭 무기 레이어
  W.vScene = new THREE.Scene();
  W.vCam = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
  W.vScene.add(W.vCam);
  W.vHemi = new THREE.HemisphereLight(0xe8eeff, 0x2a2620, 1.3); W.vScene.add(W.vHemi);
  W.vKey = new THREE.DirectionalLight(0xffffff, 2.4); W.vKey.position.set(-1, 2, 1.5); W.vScene.add(W.vKey);
  W.vRim = new THREE.DirectionalLight(0x9fc4ff, 1.2); W.vRim.position.set(2, 1, -2); W.vScene.add(W.vRim);
  W.vFlash = new THREE.PointLight(0xffb050, 0, 3, 2); W.vCam.add(W.vFlash); W.vFlash.position.set(0.1, -0.05, -0.7);

  W.pmrem = new THREE.PMREMGenerator(r);
  W.envCanvas = document.createElement('canvas'); W.envCanvas.width = 128; W.envCanvas.height = 64;
  W.envCtx = W.envCanvas.getContext('2d', { willReadFrequently: true });
  W.envT = 0;
  initFx();
  resize();
  addEventListener('resize', resize);
  return W;
}

export function resize() {
  if (!W.r) return;
  W.r.setSize(innerWidth, innerHeight, false);
  W.cam.aspect = W.vCam.aspect = innerWidth / innerHeight;
  updateFov();
  W.vCam.updateProjectionMatrix();
}
export function updateFov() {
  const { v } = fovs();
  W.cam.fov = v * 180 / Math.PI; W.cam.updateProjectionMatrix();
}

// 카메라 영상으로 조명/반사 추정 → 가상 물체가 현실 밝기에 맞춰짐
function updateLighting(t) {
  if (t - W.envT < 1.5 || !AR.video || AR.video.readyState < 2) return;
  W.envT = t;
  const g = W.envCtx;
  g.save(); g.filter = 'blur(3px)';
  g.drawImage(AR.video, 0, 0, 128, 64);
  g.restore();
  const d = g.getImageData(0, 0, 128, 64).data;
  let rr = 0, gg = 0, bb = 0;
  for (let i = 0; i < d.length; i += 16) { rr += d[i]; gg += d[i + 1]; bb += d[i + 2]; }
  const n = d.length / 16; rr /= n; gg /= n; bb /= n;
  const lum = (0.2126 * rr + 0.7152 * gg + 0.0722 * bb) / 255;
  const k = 0.9 + lum * 1.3;
  const col = new THREE.Color(rr / 255, gg / 255, bb / 255).lerp(new THREE.Color(1, 1, 1), 0.6);
  W.hemi.intensity = W.vHemi.intensity = 0.7 * k;
  W.sun.intensity = 1.4 * k; W.vKey.intensity = 1.6 * k;
  W.hemi.color.copy(col); W.sun.color.copy(col);
  try {
    const tex = new THREE.CanvasTexture(W.envCanvas);
    tex.mapping = THREE.EquirectangularReflectionMapping; tex.colorSpace = THREE.SRGBColorSpace;
    const rt = W.pmrem.fromEquirectangular(tex);
    if (W.envRT) W.envRT.dispose();
    W.envRT = rt; W.scene.environment = W.vScene.environment = rt.texture;
    W.scene.environmentIntensity = W.vScene.environmentIntensity = 0.6;
    tex.dispose();
  } catch (e) {}
}

export function render(t) {
  updateLighting(t);
  W.r.clear();
  W.r.render(W.scene, W.cam);
  W.r.clearDepth();
  W.r.render(W.vScene, W.vCam);
}

// ── 레이캐스트 ──
const ray = new THREE.Raycaster();
export function rayFromCam(spreadDeg = 0) {
  const dir = new THREE.Vector3(0, 0, -1);
  if (spreadDeg > 0) {
    const s = spreadDeg * Math.PI / 180;
    const a = Math.random() * Math.PI * 2, m = Math.sqrt(Math.random()) * Math.tan(s / 2);
    dir.x = Math.cos(a) * m; dir.y = Math.sin(a) * m; dir.normalize();
  }
  dir.applyQuaternion(W.cam.quaternion);
  return { origin: W.cam.position.clone(), dir };
}
export function raycast(objects, origin, dir, far = 300) {
  ray.set(origin, dir); ray.far = far;
  const hits = ray.intersectObjects(objects, true);
  for (const h of hits) {
    let o = h.object, zone = o.userData.zone, ent = null;
    while (o) { if (!zone && o.userData.zone) zone = o.userData.zone; if (o.userData.ent) { ent = o.userData.ent; break; } o = o.parent; }
    if (ent && zone && !ent.dead) return { ent, zone, point: h.point, dist: h.distance };
  }
  return null;
}
export function floorHit(origin, dir) {
  if (dir.y >= -0.01) return null;
  const t = (FLOOR - origin.y) / dir.y;
  return t < 120 ? origin.clone().addScaledVector(dir, t) : null;
}

// ── 이펙트 ──
const P = [], T = [], N = [];
function initFx() {
  for (let i = 0; i < 160; i++) {
    const m = new THREE.SpriteMaterial({ map: TEX.smoke, transparent: true, depthWrite: false });
    const s = new THREE.Sprite(m); s.visible = false; W.scene.add(s);
    P.push({ s, life: 0 });
  }
  const tg = new THREE.CylinderGeometry(0.012, 0.012, 1, 4, 1, true); tg.rotateX(Math.PI / 2); tg.translate(0, 0, -0.5);
  for (let i = 0; i < 24; i++) {
    const m = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.visible = false; W.scene.add(m); T.push({ m, life: 0 });
  }
  W.eFlash = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flash, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  W.eFlash.visible = false; W.scene.add(W.eFlash);
}
function particle(o) {
  const p = P.find(p => p.life <= 0) || P[0];
  const m = p.s.material;
  m.map = o.tex || TEX.smoke; m.blending = o.add ? THREE.AdditiveBlending : THREE.NormalBlending;
  m.color.set(o.color ?? 0xffffff); m.opacity = o.op ?? 1; m.rotation = Math.random() * 6.28;
  p.s.position.copy(o.pos); p.s.scale.setScalar(o.size ?? 0.2); p.s.visible = true;
  p.v = o.vel || new THREE.Vector3(); p.g = o.g ?? 0; p.life = p.max = o.life ?? 1; p.grow = o.grow ?? 0; p.op = m.opacity; p.drag = o.drag ?? 0.5;
  p.floor = o.floor;
}
const rv = (s) => new THREE.Vector3((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s);

export function fxImpact(point, kind = 'flesh', normal) {
  if (kind === 'flesh') {
    for (let i = 0; i < 6; i++) particle({ tex: TEX.blood, pos: point, vel: rv(2.2).add(new THREE.Vector3(0, 0.8, 0)), g: -6, life: 0.45, size: 0.1 + Math.random() * 0.12, grow: 0.3, op: 0.95 });
    particle({ tex: TEX.blood, pos: point, life: 0.3, size: 0.25, grow: 1.2, op: 0.7 });
  } else if (kind === 'metal') {
    for (let i = 0; i < 9; i++) particle({ tex: TEX.spark, add: true, pos: point, vel: rv(7), g: -9, life: 0.35, size: 0.06, op: 1 });
    particle({ tex: TEX.smoke, pos: point, life: 0.5, size: 0.15, grow: 0.8, op: 0.5, color: 0xaaaaaa });
  } else if (kind === 'dust') {
    for (let i = 0; i < 5; i++) particle({ tex: TEX.smoke, pos: point, vel: rv(1.2).add(new THREE.Vector3(0, 1.2, 0)), g: -2, life: 0.8, size: 0.12, grow: 0.9, op: 0.55, color: 0xb8a48a });
    for (let i = 0; i < 4; i++) particle({ tex: TEX.spark, add: true, pos: point, vel: rv(4).add(new THREE.Vector3(0, 2, 0)), g: -9, life: 0.2, size: 0.04 });
  } else if (kind === 'paper') {
    for (let i = 0; i < 6; i++) particle({ tex: TEX.smoke, pos: point, vel: rv(1.5), g: -1, life: 0.6, size: 0.06, grow: 0.3, op: 0.9, color: 0xe8e0c8 });
  }
}
export function fxExplosion(pos) {
  for (let i = 0; i < 24; i++) particle({ tex: TEX.flash, add: true, pos: pos.clone().add(rv(0.6)), vel: rv(6).add(new THREE.Vector3(0, 3, 0)), g: -3, life: 0.35 + Math.random() * 0.3, size: 0.6 + Math.random() * 0.8, grow: 2, op: 1 });
  for (let i = 0; i < 26; i++) particle({ tex: TEX.smoke, pos: pos.clone().add(rv(1)), vel: rv(3).add(new THREE.Vector3(0, 2.2, 0)), g: 0.3, life: 2 + Math.random() * 1.5, size: 0.8, grow: 1.8, op: 0.75, color: 0x2a2622, drag: 1.2 });
  for (let i = 0; i < 30; i++) particle({ tex: TEX.spark, add: true, pos, vel: rv(16).add(new THREE.Vector3(0, 6, 0)), g: -12, life: 0.8, size: 0.05 });
  W.flash.position.copy(pos); W.flash.intensity = 60; W.flash.distance = 25;
  W.flashT = 0.25;
}
export function fxSmokePuff(pos, n = 2) { for (let i = 0; i < n; i++) particle({ tex: TEX.smoke, pos, vel: rv(0.4).add(new THREE.Vector3(0, 0.5, 0)), life: 1.2, size: 0.12, grow: 0.9, op: 0.35, color: 0xcccccc }); }
export function fxSparks(pos, n = 10) { for (let i = 0; i < n; i++) particle({ tex: TEX.spark, add: true, pos, vel: rv(6), g: -9, life: 0.5, size: 0.06 }); }

export function fxTracer(from, to, color = 0xffd27a) {
  const t = T.find(t => t.life <= 0) || T[0];
  t.m.material.color.set(color);
  t.from = from.clone(); t.to = to.clone(); t.len = from.distanceTo(to);
  t.m.position.copy(from); t.m.lookAt(to); t.m.scale.set(1, 1, Math.min(3, t.len));
  t.m.visible = true; t.life = t.max = Math.max(0.05, t.len / 300); t.d = 0;
}
export function fxEnemyFlash(pos) {
  W.eFlash.position.copy(pos); W.eFlash.scale.setScalar(0.45 + Math.random() * 0.25);
  W.eFlash.material.rotation = Math.random() * 6; W.eFlash.visible = true; W.eFlashT = 0.04;
  W.flash.position.copy(pos); W.flash.intensity = 8; W.flash.distance = 6; W.flashT = 0.05;
}

// 수류탄
export function throwGrenade(onBoom) {
  const g = buildGrenade();
  const dir = new THREE.Vector3(0, 0.25, -1).normalize().applyQuaternion(W.cam.quaternion);
  g.position.copy(W.cam.position).add(new THREE.Vector3(0.15, -0.15, -0.3).applyQuaternion(W.cam.quaternion));
  W.scene.add(g);
  N.push({ g, v: dir.multiplyScalar(9).add(new THREE.Vector3(0, 1.5, 0)), t: 2.4, onBoom, bounced: 0 });
}

export function updateFx(dt) {
  for (const p of P) {
    if (p.life <= 0) continue;
    p.life -= dt;
    if (p.life <= 0) { p.s.visible = false; continue; }
    p.v.y += p.g * dt; p.v.multiplyScalar(1 - p.drag * dt);
    p.s.position.addScaledVector(p.v, dt);
    if (p.s.position.y < FLOOR) { p.s.position.y = FLOOR; p.v.y *= -0.3; }
    const k = p.life / p.max;
    p.s.material.opacity = p.op * Math.min(1, k * 1.6);
    p.s.scale.multiplyScalar(1 + p.grow * dt);
  }
  for (const t of T) {
    if (t.life <= 0) continue;
    t.life -= dt; t.d += dt;
    const k = Math.min(1, t.d / t.max);
    t.m.position.lerpVectors(t.from, t.to, k);
    t.m.material.opacity = 0.9 * (1 - k * 0.5);
    if (t.life <= 0) t.m.visible = false;
  }
  if (W.eFlashT > 0) { W.eFlashT -= dt; if (W.eFlashT <= 0) W.eFlash.visible = false; }
  if (W.flashT > 0) { W.flashT -= dt; if (W.flashT <= 0) W.flash.intensity = 0; else W.flash.intensity *= 0.8; }
  for (let i = N.length - 1; i >= 0; i--) {
    const n = N[i];
    n.v.y -= 9.8 * dt; n.g.position.addScaledVector(n.v, dt); n.g.rotation.x += dt * 8; n.g.rotation.z += dt * 5;
    if (n.g.position.y < FLOOR + 0.04) {
      n.g.position.y = FLOOR + 0.04;
      if (n.v.y < -1 && n.bounced < 3) { n.bounced++; import('./audio.js').then(a => a.nadeBounce()); }
      n.v.y *= -0.35; n.v.x *= 0.6; n.v.z *= 0.6;
      n.v.x *= 1 - Math.min(1, dt * 4); n.v.z *= 1 - Math.min(1, dt * 4); // 지면 마찰
    }
    n.t -= dt;
    if (n.t <= 0) { W.scene.remove(n.g); N.splice(i, 1); fxExplosion(n.g.position); n.onBoom?.(n.g.position.clone()); }
  }
}
export function clearFx() {
  for (const p of P) { p.life = 0; p.s.visible = false; }
  for (const t of T) { t.life = 0; t.m.visible = false; }
  for (const n of N) W.scene.remove(n.g); N.length = 0;
}
