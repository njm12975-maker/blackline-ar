// 절차적 3D 모델: 총기, 손, 적 병사, 드론, 중장갑, 표적, 폭탄, 이펙트 텍스처
import * as THREE from 'three';
import { RoundedBoxGeometry } from '../lib/RoundedBoxGeometry.js';

// ── 텍스처 ──
function canvasTex(w, h, draw, repeat = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  return t;
}
function camo(cols) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = cols[0]; g.fillRect(0, 0, w, h);
    for (let k = 1; k < cols.length; k++) {
      g.fillStyle = cols[k];
      for (let i = 0; i < 22; i++) {
        const x = Math.random() * w, y = Math.random() * h, r = 10 + Math.random() * 26;
        g.beginPath();
        for (let a = 0; a < 7; a++) {
          const ang = a / 7 * Math.PI * 2, rr = r * (0.6 + Math.random() * 0.7);
          g[a ? 'lineTo' : 'moveTo'](x + Math.cos(ang) * rr, y + Math.sin(ang) * rr * 0.7);
        }
        g.fill();
        // 타일 이음새 보정
        g.save(); g.translate(x > w / 2 ? -w : w, 0); g.fill(); g.restore();
      }
    }
    const id = g.getImageData(0, 0, w, h), d = id.data;
    for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 18; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    g.putImageData(id, 0, 0);
  }, 2);
}
function grain(base, amt = 16, rep = 2) {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    const id = g.getImageData(0, 0, w, h), d = id.data;
    for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    g.putImageData(id, 0, 0);
  }, rep);
}
function woodTex() {
  return canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = '#6b3a1c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      g.strokeStyle = `rgba(${30 + Math.random() * 40},${12 + Math.random() * 15},5,${0.25 + Math.random() * 0.3})`;
      g.lineWidth = 1 + Math.random() * 2; g.beginPath();
      const y = Math.random() * h; g.moveTo(0, y);
      for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x * 0.03 + i) * 3);
      g.stroke();
    }
  }, 1);
}

export const TEX = {};
// 높이맵 → 노멀맵 (천 직조, 플라스틱 결)
function normalTex(size, height, rep = 4, strength = 2.5) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) H[y * size + x] = height(x, y);
  const id = g.createImageData(size, size), d = id.data;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const h = (xx, yy) => H[((yy + size) % size) * size + ((xx + size) % size)];
    const dx = (h(x + 1, y) - h(x - 1, y)) * strength, dy = (h(x, y + 1) - h(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
    d[i] = (-dx / l * 0.5 + 0.5) * 255; d[i + 1] = (-dy / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); return t;
}
const weave = (x, y) => (Math.sin(x * 0.785) * 0.5 + 0.5) * ((Math.floor(y / 4) % 2) ? 1 : 0.3) + (Math.sin(y * 0.785) * 0.5 + 0.5) * ((Math.floor(x / 4) % 2) ? 0.3 : 1) + Math.random() * 0.25;
const speck = () => Math.random() * 0.6;
export const MAT = {};
export function initMaterials() {
  TEX.nWeave = normalTex(64, weave, 10, 1.6);
  TEX.nSpeck = normalTex(64, speck, 6, 1.2);
  TEX.camo = camo(['#5d6347', '#3f4430', '#7a7458', '#2a2c22']);
  TEX.camoDark = camo(['#6d7072', '#4b4e52', '#8a8c8e', '#35383c']);
  TEX.vest = grain('#5a5e45', 22, 3);
  TEX.poly = grain('#1c1d1f', 10, 3);
  TEX.wood = woodTex();
  MAT.metal = new THREE.MeshStandardMaterial({ color: 0x2a2c30, metalness: 0.85, roughness: 0.38 });
  MAT.metalLight = new THREE.MeshStandardMaterial({ color: 0x8c9096, metalness: 0.95, roughness: 0.22 });
  MAT.poly = new THREE.MeshStandardMaterial({ color: 0x232426, map: TEX.poly, normalMap: TEX.nSpeck, normalScale: new THREE.Vector2(0.35, 0.35), metalness: 0.1, roughness: 0.7 });
  MAT.tan = new THREE.MeshStandardMaterial({ color: 0x8a7a5a, map: TEX.poly, metalness: 0.1, roughness: 0.8 });
  MAT.wood = new THREE.MeshStandardMaterial({ map: TEX.wood, metalness: 0, roughness: 0.55 });
  MAT.glove = new THREE.MeshStandardMaterial({ color: 0x2b2a26, map: TEX.poly, normalMap: TEX.nWeave, roughness: 0.85 });
  MAT.sleeve = new THREE.MeshStandardMaterial({ map: TEX.camo, normalMap: TEX.nWeave, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.95 });
  MAT.glass = new THREE.MeshStandardMaterial({ color: 0x6fa9ff, metalness: 0.9, roughness: 0.05, transparent: true, opacity: 0.35 });
  MAT.red = new THREE.MeshBasicMaterial({ color: 0xff2020 });
  MAT.brass = new THREE.MeshStandardMaterial({ color: 0xc8a04a, metalness: 1, roughness: 0.3 });
  MAT.uniform = new THREE.MeshStandardMaterial({ map: TEX.camoDark, normalMap: TEX.nWeave, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.95 });
  MAT.vest = new THREE.MeshStandardMaterial({ map: TEX.vest, normalMap: TEX.nWeave, normalScale: new THREE.Vector2(1, 1), roughness: 0.9 });
  MAT.strap = new THREE.MeshStandardMaterial({ color: 0x2a2b22, normalMap: TEX.nWeave, roughness: 0.9 });
  MAT.pad = new THREE.MeshStandardMaterial({ color: 0x1e1f1d, roughness: 0.6, metalness: 0.1 });
  MAT.patch = new THREE.MeshStandardMaterial({ color: 0x8a1010, emissive: 0xff2200, emissiveIntensity: 0.25, roughness: 0.8 });
  MAT.skin = new THREE.MeshStandardMaterial({ color: 0x2e2e30, roughness: 0.95 }); // 발라클라바
  MAT.boot = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.7 });
  MAT.helmet = new THREE.MeshStandardMaterial({ map: TEX.camoDark, normalMap: TEX.nSpeck, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.75 });
  MAT.visor = new THREE.MeshStandardMaterial({ color: 0x110000, emissive: 0xff2a00, emissiveIntensity: 1.6, roughness: 0.2, metalness: 0.5 });
  MAT.armor = new THREE.MeshStandardMaterial({ color: 0x2b2e33, metalness: 0.8, roughness: 0.35 });
  MAT.led = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  MAT.ledG = new THREE.MeshBasicMaterial({ color: 0x40ff80 });
  MAT.paper = new THREE.MeshStandardMaterial({ map: targetTex(), roughness: 1 });
  MAT.shadow = new THREE.MeshBasicMaterial({ map: shadowTex(), transparent: true, depthWrite: false, opacity: 0.4 });
  TEX.flash = flashTex(); TEX.smoke = smokeTex(); TEX.spark = sparkTex(); TEX.blood = bloodTex();
}

function targetTex() {
  return canvasTex(256, 384, (g, w, h) => {
    g.fillStyle = '#e9e2cf'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#20232a';
    g.beginPath(); g.arc(w / 2, 70, 42, 0, 7); g.fill();                         // 머리
    g.beginPath(); g.moveTo(w / 2 - 40, 112); g.lineTo(w / 2 + 40, 112);
    g.quadraticCurveTo(w - 10, 140, w - 18, h); g.lineTo(18, h); g.quadraticCurveTo(10, 140, w / 2 - 40, 112); g.fill();
    g.strokeStyle = '#e9e2cf'; g.lineWidth = 3;
    for (const r of [24, 50, 76, 102]) { g.beginPath(); g.arc(w / 2, 240, r, 0, 7); g.stroke(); }
    g.beginPath(); g.arc(w / 2, 70, 20, 0, 7); g.stroke();
    g.fillStyle = '#ff5a1f'; g.beginPath(); g.arc(w / 2, 240, 10, 0, 7); g.fill();
  }, 1);
}
function shadowTex() {
  const t = canvasTex(64, 64, (g, w) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(0,0,0,.9)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.repeat.set(1, 1); return t;
}
function flashTex() {
  const t = canvasTex(128, 128, (g, w) => {
    g.translate(64, 64);
    const r = g.createRadialGradient(0, 0, 0, 0, 0, 60);
    r.addColorStop(0, 'rgba(255,255,240,1)'); r.addColorStop(0.15, 'rgba(255,220,120,1)'); r.addColorStop(0.45, 'rgba(255,120,20,.6)'); r.addColorStop(1, 'rgba(255,60,0,0)');
    g.fillStyle = r;
    for (let i = 0; i < 7; i++) {
      g.rotate(Math.PI * 2 / 7 + Math.random() * 0.3);
      g.beginPath(); g.moveTo(-6, 0); g.lineTo(0, -58 * (0.6 + Math.random() * 0.4)); g.lineTo(6, 0); g.fill();
    }
    g.beginPath(); g.arc(0, 0, 26, 0, 7); g.fill();
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.repeat.set(1, 1); return t;
}
function smokeTex() {
  const t = canvasTex(64, 64, (g, w) => {
    for (let i = 0; i < 12; i++) {
      const x = 20 + Math.random() * 24, y = 20 + Math.random() * 24, r = 10 + Math.random() * 14;
      const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(200,200,200,.35)'); gr.addColorStop(1, 'rgba(200,200,200,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    }
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.repeat.set(1, 1); return t;
}
function sparkTex() {
  const t = canvasTex(32, 32, (g, w) => { const r = g.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, '#fff'); r.addColorStop(0.3, 'rgba(255,200,80,.9)'); r.addColorStop(1, 'rgba(255,120,0,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.repeat.set(1, 1); return t;
}
function bloodTex() {
  const t = canvasTex(64, 64, (g, w) => {
    for (let i = 0; i < 9; i++) { const x = 32 + (Math.random() - 0.5) * 30, y = 32 + (Math.random() - 0.5) * 30, r = 4 + Math.random() * 10;
      const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(120,0,0,.95)'); gr.addColorStop(1, 'rgba(80,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w); }
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.repeat.set(1, 1); return t;
}

// ── 기본 도형 헬퍼 ──
const geoCache = new Map();
function box(p, w, h, d, m, x = 0, y = 0, z = 0, bevel = true) {
  const r = bevel ? Math.min(w, h, d) * 0.22 : 0;
  const key = [w, h, d, r].map(v => v.toFixed(4)).join();
  let geo = geoCache.get(key);
  if (!geo) { geo = r > 0.0008 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d); geoCache.set(key, geo); }
  const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); p.add(me); return me;
}
function cyl(p, r, len, m, x = 0, y = 0, z = 0, axis = 'z', seg = 16, r2) {
  const me = new THREE.Mesh(new THREE.CylinderGeometry(r2 ?? r, r, len, seg), m);
  if (axis === 'z') me.rotation.x = Math.PI / 2; else if (axis === 'x') me.rotation.z = Math.PI / 2;
  me.position.set(x, y, z); p.add(me); return me;
}
function cap(p, r, len, m, x, y, z) {
  const me = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), m); me.position.set(x, y, z); p.add(me); return me;
}
function rail(p, len, x, y, z) {
  box(p, 0.022, 0.006, len, MAT.metal, x, y, z);
  for (let i = 0; i < len / 0.012; i++) box(p, 0.024, 0.005, 0.005, MAT.metal, x, y + 0.004, z - len / 2 + i * 0.012 + 0.006);
}
function redDot(p, y, z) {
  const g = new THREE.Group(); g.position.set(0, y, z); p.add(g);
  box(g, 0.03, 0.012, 0.05, MAT.metal, 0, 0, 0);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.004, 8, 24), MAT.metal); ring.position.set(0, 0.024, -0.012); g.add(ring);
  const ring2 = ring.clone(); ring2.position.z = 0.014; g.add(ring2);
  cyl(g, 0.017, 0.026, MAT.metal, 0, 0.024, 0, 'z', 24).material = MAT.metal;
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.014, 24), MAT.glass); glass.position.set(0, 0.024, 0.0141); g.add(glass);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0016, 12), MAT.red); dot.position.set(0, 0.024, 0.0145); g.add(dot);
  return 0.024 + y;
}
function mount(g, name, x, y, z) { const o = new THREE.Object3D(); o.name = name; o.position.set(x, y, z); g.add(o); return o; }

// ── 총기 (원점 = 손잡이 근처, 총구 -Z) ──
export function buildGun(kind) {
  const g = new THREE.Group(); let sightY = 0.07, muzzleZ = -0.6;
  const mag = new THREE.Group(); mag.name = 'mag'; g.add(mag);
  if (kind === 'rifle' || kind === 'smg' || kind === 'ak' || kind === 'lmg') {
    const ak = kind === 'ak', smg = kind === 'smg', lmg = kind === 'lmg';
    const bodyM = ak ? MAT.metal : MAT.poly;
    box(g, 0.05, 0.065, smg ? 0.22 : 0.27, MAT.metal, 0, 0.02, -0.05);                 // 상부 리시버
    box(g, 0.046, 0.045, smg ? 0.16 : 0.2, bodyM, 0, -0.025, -0.03);                   // 하부 리시버
    box(g, 0.006, 0.02, 0.03, MAT.metal, 0.028, 0.02, -0.02).name = 'bolt';            // 배출구 덮개
    const hgL = smg ? 0.12 : lmg ? 0.26 : 0.22;
    box(g, 0.056, 0.058, hgL, ak ? MAT.wood : MAT.poly, 0, 0.012, -0.18 - hgL / 2);     // 총열덮개
    if (!ak) { rail(g, hgL, 0, 0.045, -0.18 - hgL / 2); }
    const bl = smg ? 0.08 : lmg ? 0.3 : 0.2;
    cyl(g, lmg ? 0.013 : 0.009, bl, MAT.metal, 0, 0.015, -0.18 - hgL - bl / 2);         // 총열
    muzzleZ = -0.18 - hgL - bl;
    cyl(g, 0.015, 0.05, MAT.metal, 0, 0.015, muzzleZ - 0.02, 'z', 6);                  // 소염기
    muzzleZ -= 0.045;
    if (ak) { box(g, 0.006, 0.04, 0.008, MAT.metal, 0, 0.045, muzzleZ + 0.06); cyl(g, 0.01, 0.2, MAT.metal, 0, 0.042, -0.32); }
    // 손잡이
    const grip = box(g, 0.036, 0.1, 0.045, MAT.poly, 0, -0.08, 0.03); grip.rotation.x = -0.32;
    box(g, 0.006, 0.03, 0.06, MAT.metal, 0, -0.06, -0.02); // 방아쇠울
    // 개머리판
    if (smg) { cyl(g, 0.008, 0.22, MAT.metal, 0.016, 0.01, 0.16); cyl(g, 0.008, 0.22, MAT.metal, -0.016, 0.01, 0.16); box(g, 0.05, 0.11, 0.02, MAT.poly, 0, -0.01, 0.27); }
    else if (ak) { const s = box(g, 0.045, 0.08, 0.26, MAT.wood, 0, -0.01, 0.2); s.rotation.x = 0.12; }
    else { cyl(g, 0.016, 0.2, MAT.metal, 0, 0.02, 0.15); box(g, 0.045, 0.1, 0.17, MAT.poly, 0, -0.005, 0.22); box(g, 0.048, 0.12, 0.02, MAT.poly, 0, -0.01, 0.31); }
    // 탄창
    if (lmg) { box(mag, 0.1, 0.12, 0.12, MAT.tan, -0.05, -0.08, -0.06); box(g, 0.006, 0.03, 0.12, MAT.metal, 0, 0.06, -0.3); }
    else {
      for (let i = 0; i < 3; i++) { const s = box(mag, 0.028, 0.065, 0.06, ak ? MAT.tan : MAT.metal, 0, -0.07 - i * 0.055, -0.08 - i * (ak ? 0.022 : 0.012)); s.rotation.x = (ak ? 0.32 : 0.14) * (i + 0.5); }
    }
    if (!ak) sightY = redDot(g, 0.06, -0.06); else sightY = 0.05;
    if (lmg) { cyl(g, 0.006, 0.18, MAT.metal, 0.02, -0.01, -0.5).rotation.x = 1.9; cyl(g, 0.006, 0.18, MAT.metal, -0.02, -0.01, -0.5).rotation.x = 1.9; }
  } else if (kind === 'shotgun') {
    box(g, 0.05, 0.07, 0.24, MAT.metal, 0, 0.01, -0.04);
    cyl(g, 0.012, 0.56, MAT.metal, 0, 0.03, -0.44);
    cyl(g, 0.011, 0.42, MAT.metal, 0, -0.005, -0.36);
    const pump = new THREE.Group(); pump.name = 'pump'; g.add(pump);
    const f = cyl(pump, 0.022, 0.16, MAT.wood, 0, -0.005, -0.3, 'z', 12);
    for (let i = 0; i < 6; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.023, 0.002, 4, 16), MAT.metal); r.position.set(0, -0.005, -0.24 - i * 0.022); pump.add(r); }
    const grip = box(g, 0.036, 0.1, 0.045, MAT.wood, 0, -0.07, 0.07); grip.rotation.x = -0.5;
    const s = box(g, 0.045, 0.085, 0.26, MAT.wood, 0, -0.03, 0.22); s.rotation.x = 0.16;
    box(g, 0.006, 0.03, 0.06, MAT.metal, 0, -0.05, 0.01);
    box(g, 0.004, 0.008, 0.004, MAT.red, 0, 0.045, -0.71);
    muzzleZ = -0.72; sightY = 0.05;
    for (let i = 0; i < 4; i++) cyl(mag, 0.009, 0.05, MAT.red, 0.03, 0.0, -0.02 - i * 0.025, 'x');
    mag.visible = false;
  } else if (kind === 'sniper') {
    box(g, 0.05, 0.065, 0.3, MAT.metal, 0, 0.015, -0.05);
    box(g, 0.06, 0.06, 0.34, MAT.tan, 0, -0.01, -0.33);
    cyl(g, 0.012, 0.44, MAT.metal, 0, 0.022, -0.66, 'z', 16, 0.014);
    cyl(g, 0.02, 0.09, MAT.metal, 0, 0.022, -0.92, 'z', 8);
    muzzleZ = -0.97;
    const sk = box(g, 0.05, 0.11, 0.3, MAT.tan, 0, -0.03, 0.22); sk.rotation.x = 0.05;
    box(g, 0.052, 0.04, 0.12, MAT.poly, 0, 0.04, 0.2);
    const grip = box(g, 0.036, 0.1, 0.045, MAT.tan, 0, -0.08, 0.06); grip.rotation.x = -0.25;
    const bolt = new THREE.Group(); bolt.name = 'bolt'; g.add(bolt);
    cyl(bolt, 0.005, 0.05, MAT.metal, 0.035, 0.02, 0.04, 'x'); const knob = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), MAT.metal); knob.position.set(0.062, 0.02, 0.04); bolt.add(knob);
    // 스코프
    cyl(g, 0.019, 0.26, MAT.metal, 0, 0.085, -0.08, 'z', 24);
    cyl(g, 0.026, 0.07, MAT.metal, 0, 0.085, -0.25, 'z', 24, 0.019);
    cyl(g, 0.023, 0.05, MAT.metal, 0, 0.085, 0.07, 'z', 24);
    cyl(g, 0.012, 0.03, MAT.metal, 0, 0.115, -0.08, 'y', 12); cyl(g, 0.012, 0.03, MAT.metal, 0.03, 0.085, -0.08, 'x', 12);
    box(g, 0.02, 0.03, 0.02, MAT.metal, 0, 0.06, -0.15); box(g, 0.02, 0.03, 0.02, MAT.metal, 0, 0.06, 0.0);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.024, 24), MAT.glass); lens.position.set(0, 0.085, -0.286); lens.rotation.y = Math.PI; g.add(lens);
    box(mag, 0.03, 0.05, 0.07, MAT.metal, 0, -0.055, -0.08);
    sightY = 0.085;
  } else { // 권총
    const deag = kind === 'deagle';
    const sm = deag ? MAT.metalLight : MAT.metal, L = deag ? 0.27 : 0.19;
    const slide = new THREE.Group(); slide.name = 'slide'; g.add(slide);
    box(slide, 0.032, 0.034, L, sm, 0, 0.035, -L / 2 + 0.03);
    for (let i = 0; i < 6; i++) box(slide, 0.034, 0.025, 0.003, MAT.metal, 0, 0.035, 0.015 - i * 0.008);
    box(slide, 0.004, 0.01, 0.006, MAT.metal, 0, 0.057, -L + 0.04); box(slide, 0.016, 0.01, 0.006, MAT.metal, 0, 0.057, 0.02);
    box(g, 0.03, 0.025, L * 0.85, deag ? MAT.metalLight : MAT.poly, 0, 0.005, -L / 2 + 0.04);
    const grip = box(g, 0.034, 0.12, 0.05, MAT.poly, 0, -0.06, 0.03); grip.rotation.x = -0.22;
    box(mag, 0.026, 0.02, 0.04, MAT.metal, 0, -0.125, 0.045);
    box(g, 0.006, 0.025, 0.05, MAT.metal, 0, -0.018, -0.02);
    muzzleZ = -L + 0.02; sightY = 0.058;
  }
  mount(g, 'muzzle', 0, kind === 'sniper' ? 0.022 : kind === 'shotgun' ? 0.03 : kind === 'pistol' || kind === 'deagle' ? 0.035 : 0.015, muzzleZ);
  mount(g, 'eject', 0.03, 0.03, -0.03);
  g.userData.sightY = sightY;
  g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return g;
}

// 1인칭 손/팔
export function buildArms(kind) {
  const g = new THREE.Group();
  const pistol = kind === 'pistol' || kind === 'deagle';
  // 오른손 (손잡이)
  const rh = new THREE.Group(); rh.position.set(0.0, -0.09, 0.05); g.add(rh);
  box(rh, 0.06, 0.07, 0.08, MAT.glove, 0.0, 0, 0);
  for (let i = 0; i < 4; i++) cap(rh, 0.011, 0.025, MAT.glove, -0.03, 0.025 - i * 0.02, -0.025).rotation.z = Math.PI / 2;
  const ra = cyl(rh, 0.038, 0.5, MAT.sleeve, 0.06, -0.08, 0.28, 'z', 12, 0.034); ra.rotation.x = Math.PI / 2 + 0.35; ra.rotation.z = -0.2;
  // 왼손 (총열덮개 / 권총은 양손 파지)
  const lh = new THREE.Group(); g.add(lh); lh.name = 'leftHand';
  if (pistol) { lh.position.set(-0.035, -0.1, 0.06); }
  else lh.position.set(-0.01, -0.025, kind === 'smg' ? -0.24 : kind === 'shotgun' ? -0.3 : kind === 'sniper' ? -0.3 : -0.3);
  box(lh, 0.07, 0.05, 0.09, MAT.glove, -0.015, -0.01, 0);
  for (let i = 0; i < 4; i++) cap(lh, 0.011, 0.03, MAT.glove, 0.025, 0.0, -0.035 + i * 0.022).rotation.x = 0.3;
  const la = cyl(lh, 0.038, 0.6, MAT.sleeve, -0.12, -0.12, 0.28, 'z', 12, 0.034); la.rotation.x = Math.PI / 2 + 0.5; la.rotation.z = 0.55;
  lh.userData.base = lh.position.clone();
  return g;
}

// ── 적 병사 ──
function limb(parent, r, len, mat, zone) {
  const pivot = new THREE.Group(); parent.add(pivot);
  const m = cap(pivot, r, len, mat, 0, -len / 2 - r, 0); m.userData.zone = zone;
  pivot.userData.len = len + r * 2;
  return pivot;
}
const Z = (m, z) => { m.userData.zone = z; return m; };
export function buildSoldier({ teamColor = 0xff3b30, heavy = false, gun = 'rifle' } = {}) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body); body.position.y = 0.95;
  const S = heavy ? 1.22 : 1;
  body.scale.setScalar(S);
  const uni = MAT.uniform, vest = heavy ? MAT.armor : MAT.vest, bz = heavy ? 'armor' : 'body';
  // 골반 · 벨트
  Z(cap(body, 0.15, 0.12, uni, 0, 0, 0), 'body').rotation.z = Math.PI / 2;
  const belt = Z(box(body, 0.36, 0.06, 0.24, MAT.strap, 0, 0.04, 0), 'body');
  Z(box(body, 0.08, 0.1, 0.06, MAT.strap, 0.15, -0.02, 0.1), 'body');  // 권총집
  Z(box(body, 0.07, 0.08, 0.05, MAT.strap, -0.14, 0, 0.11), 'body');   // 파우치
  // 몸통
  const torso = new THREE.Group(); torso.position.y = 0.08; body.add(torso);
  const chest = Z(cap(torso, 0.17, 0.3, uni, 0, 0.25, 0), 'body'); chest.scale.set(1.05, 1, 0.7);
  Z(box(torso, 0.37, 0.4, 0.26, vest, 0, 0.27, 0), bz);
  // 탄창 파우치 3개 + 무전기 + 안테나
  for (let i = -1; i <= 1; i++) { Z(box(torso, 0.085, 0.12, 0.055, vest, i * 0.1, 0.15, 0.145), bz); Z(box(torso, 0.07, 0.035, 0.05, MAT.metal, i * 0.1, 0.225, 0.145), bz); }
  Z(box(torso, 0.08, 0.14, 0.05, MAT.pad, 0.13, 0.36, 0.14), bz);
  const ant = cyl(torso, 0.004, 0.35, MAT.pad, -0.12, 0.62, -0.12, 'y'); ant.rotation.z = 0.15;
  // 어깨끈 · 배낭
  for (const x of [-0.11, 0.11]) Z(box(torso, 0.06, 0.04, 0.3, MAT.strap, x, 0.47, 0), bz);
  Z(box(torso, 0.3, 0.34, 0.14, MAT.vest, 0, 0.27, -0.19), 'body');
  Z(box(torso, 0.26, 0.08, 0.12, MAT.strap, 0, 0.47, -0.18), 'body');
  if (heavy) { Z(box(torso, 0.6, 0.14, 0.32, MAT.armor, 0, 0.46, 0), 'armor'); Z(box(torso, 0.4, 0.3, 0.05, MAT.armor, 0, 0.28, 0.16), 'armor'); }
  // 팀 완장 · 부대 패치
  const bandM = new THREE.MeshStandardMaterial({ color: teamColor, emissive: teamColor, emissiveIntensity: 0.35, roughness: 0.7 });
  Z(cyl(torso, 0.068, 0.05, bandM, 0.245, 0.36, 0, 'y'), 'body');
  Z(box(torso, 0.012, 0.06, 0.06, MAT.patch, -0.252, 0.4, 0), 'body');
  // 목 · 머리
  const neck = new THREE.Group(); neck.position.y = 0.58; torso.add(neck);
  const head = Z(new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 14), MAT.skin), 'head'); head.position.y = 0.11; head.scale.set(0.9, 1.05, 1); neck.add(head);
  const helm = Z(new THREE.Mesh(new THREE.SphereGeometry(0.142, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), heavy ? MAT.armor : MAT.helmet), 'head');
  helm.position.y = 0.14; neck.add(helm);
  const rim = Z(new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.012, 6, 24), heavy ? MAT.armor : MAT.helmet), 'head'); rim.rotation.x = Math.PI / 2; rim.position.y = 0.155; neck.add(rim);
  for (const x of [-0.135, 0.135]) Z(box(neck, 0.02, 0.03, 0.12, MAT.metal, x, 0.19, 0.0), 'head'); // 헬멧 레일
  if (!heavy) {
    Z(box(neck, 0.05, 0.04, 0.03, MAT.metal, 0, 0.27, 0.12), 'head');  // 야시경 마운트
    const goggle = Z(box(neck, 0.17, 0.05, 0.04, new THREE.MeshStandardMaterial({ color: 0x0a0a0a, metalness: 0.7, roughness: 0.15 }), 0, 0.13, 0.1), 'head');
    Z(box(neck, 0.2, 0.012, 0.012, MAT.strap, 0, 0.13, 0.04), 'head');
  } else Z(box(neck, 0.19, 0.075, 0.045, MAT.visor, 0, 0.11, 0.108), 'weak');
  // 팔 (팔꿈치 보호대 · 장갑)
  const armR = limb(torso, 0.05, 0.24, uni, 'limb'); armR.position.set(-0.22, 0.48, 0);
  const foreR = limb(armR, 0.045, 0.22, uni, 'limb'); foreR.position.y = -0.32;
  const armL = limb(torso, 0.05, 0.24, uni, 'limb'); armL.position.set(0.22, 0.48, 0);
  const foreL = limb(armL, 0.045, 0.22, uni, 'limb'); foreL.position.y = -0.32;
  for (const f of [foreR, foreL]) { Z(box(f, 0.09, 0.07, 0.1, MAT.pad, 0, -0.01, 0.01), 'limb'); Z(box(f, 0.07, 0.09, 0.07, MAT.glove, 0, -0.33, 0), 'limb'); }
  // 다리 (무릎 보호대 · 전투화)
  const legR = limb(body, 0.07, 0.34, uni, 'limb'); legR.position.set(-0.1, -0.04, 0);
  const shinR = limb(legR, 0.06, 0.34, uni, 'limb'); shinR.position.y = -0.46;
  const legL = limb(body, 0.07, 0.34, uni, 'limb'); legL.position.set(0.1, -0.04, 0);
  const shinL = limb(legL, 0.06, 0.34, uni, 'limb'); shinL.position.y = -0.46;
  for (const s of [shinR, shinL]) {
    Z(box(s, 0.12, 0.12, 0.08, MAT.pad, 0, 0.0, 0.06), 'limb');
    Z(box(s, 0.11, 0.08, 0.22, MAT.boot, 0, -0.46, 0.04), 'limb');
    Z(box(s, 0.12, 0.025, 0.24, MAT.pad, 0, -0.5, 0.04), 'limb');
  }
  for (const l of [legR, legL]) Z(box(l, 0.06, 0.12, 0.1, MAT.strap, l === legR ? -0.07 : 0.07, -0.2, 0.0), 'limb'); // 허벅지 파우치
  // 소총 (총구 +Z = 플레이어 쪽)
  const rifle = buildGun(gun === 'sniper' ? 'sniper' : gun === 'lmg' ? 'lmg' : gun === 'smg' ? 'smg' : 'rifle');
  rifle.rotation.y = Math.PI; rifle.position.set(-0.05, 0.3, 0.32); rifle.scale.setScalar(heavy ? 1.1 : 1);
  torso.add(rifle);
  armR.rotation.set(-1.15, 0, 0.15); foreR.rotation.x = -0.4;
  armL.rotation.set(-1.3, 0, -0.55); foreL.rotation.x = -0.35;
  // 접지 그림자
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), MAT.shadow); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.01; sh.scale.setScalar(0.8 * S); root.add(sh);
  root.traverse(o => { if (o.isMesh && o !== sh) o.castShadow = true; });
  root.userData.parts = { body, torso, neck, armR, armL, foreR, foreL, legR, legL, shinR, shinL, rifle, shadow: sh };
  root.userData.muzzle = rifle.getObjectByName('muzzle');
  return root;
}

export function buildDrone({ kamikaze = false } = {}) {
  const g = new THREE.Group();
  const bodyM = kamikaze ? new THREE.MeshStandardMaterial({ color: 0x3a1010, metalness: 0.6, roughness: 0.4 }) : MAT.armor;
  const core = box(g, 0.32, 0.1, 0.32, bodyM, 0, 0, 0); core.userData.zone = 'body';
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), bodyM); top.position.y = 0.04; top.userData.zone = 'body'; g.add(top);
  const rotors = [];
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4, x = Math.cos(a) * 0.32, z = Math.sin(a) * 0.32;
    const arm = box(g, 0.32, 0.03, 0.04, MAT.poly, x / 2, 0, z / 2); arm.rotation.y = -a; arm.userData.zone = 'body';
    cyl(g, 0.03, 0.06, MAT.metal, x, 0.03, z, 'y');
    const rotor = new THREE.Group(); rotor.position.set(x, 0.07, z); g.add(rotor);
    const blade = box(rotor, 0.34, 0.005, 0.03, MAT.poly); blade.userData.zone = 'body';
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.17, 24), new THREE.MeshBasicMaterial({ color: 0x888888, transparent: true, opacity: 0.12, side: THREE.DoubleSide }));
    disc.rotation.x = -Math.PI / 2; rotor.add(disc);
    rotors.push(rotor);
  }
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), MAT.metal); eye.position.set(0, -0.07, 0.1); eye.userData.zone = 'head'; g.add(eye);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.03, 12), kamikaze ? MAT.led : new THREE.MeshBasicMaterial({ color: 0x40c0ff })); lens.position.set(0, -0.07, 0.161); g.add(lens);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), MAT.led); led.position.set(0, 0.17, 0); g.add(led);
  if (kamikaze) { for (let i = -1; i <= 1; i += 2) cyl(g, 0.035, 0.22, new THREE.MeshStandardMaterial({ color: 0x556b2f }), i * 0.08, -0.1, 0, 'z').userData.zone = 'body'; }
  else { const gun = cyl(g, 0.015, 0.2, MAT.metal, 0, -0.08, 0.15, 'z'); g.userData.muzzle = mount(g, 'muzzle', 0, -0.08, 0.26); }
  g.userData.rotors = rotors; g.userData.led = led;
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

export function buildTarget({ rail = 0 } = {}) {
  const g = new THREE.Group();
  // 바닥 받침 / 레일
  box(g, 0.9, 0.08, 0.36, MAT.metal, 0, 0.04, 0);
  box(g, 0.12, 0.12, 0.2, new THREE.MeshStandardMaterial({ color: 0xc8a020, roughness: 0.6 }), 0.33, 0.1, 0); // 노란 작동기
  if (rail) {
    const r = box(g, rail * 2 + 1, 0.04, 0.08, MAT.metal, 0, 0.02, 0.2, false); r.userData.rail = true;
    const r2 = r.clone(); r2.position.z = -0.2; g.add(r2);
  }
  // 경첩 피벗 — 쓰러지고 일어서는 축
  const pivot = new THREE.Group(); pivot.position.y = 0.1; g.add(pivot);
  for (const x of [-0.26, 0.26]) cyl(pivot, 0.018, 0.92, MAT.metal, x, 0.46, -0.02, 'y');
  const back = Z(box(pivot, 0.64, 0.94, 0.03, MAT.wood, 0, 1.25, -0.02), 'body');
  const board = Z(new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.9), MAT.paper), 'body'); board.position.set(0, 1.25, 0.0); pivot.add(board);
  const hz = Z(new THREE.Mesh(new THREE.CircleGeometry(0.1, 16), new THREE.MeshBasicMaterial({ visible: false })), 'head'); hz.position.set(0, 1.25 + 0.45 - 0.18, 0.003); pivot.add(hz);
  // 명중 시 붙는 탄흔
  const holes = new THREE.Group(); pivot.add(holes);
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.6), MAT.shadow); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.01; g.add(sh);
  g.traverse(o => { if (o.isMesh && o !== sh) o.castShadow = true; });
  g.userData.pivot = pivot; g.userData.holes = holes;
  return g;
}
const holeMat = () => new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.85 });
export function addHole(target, worldPoint) {
  const holes = target.userData.holes; if (!holes || holes.children.length > 25) return;
  const p = holes.worldToLocal(worldPoint.clone());
  const m = new THREE.Mesh(new THREE.CircleGeometry(0.012, 8), holeMat()); m.position.set(p.x, p.y, 0.004); holes.add(m);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.012, 0.022, 10), new THREE.MeshBasicMaterial({ color: 0x5a4a30, transparent: true, opacity: 0.5 })); ring.position.copy(m.position); holes.add(ring);
}

export function buildBomb() {
  const g = new THREE.Group();
  const base = box(g, 0.5, 0.28, 0.34, new THREE.MeshStandardMaterial({ color: 0x3b3f2a, roughness: 0.8 }), 0, 0.14, 0); base.userData.zone = 'bomb';
  for (let i = -1; i <= 1; i++) cyl(g, 0.06, 0.48, new THREE.MeshStandardMaterial({ color: 0x8a7650, roughness: 0.7 }), 0, 0.33, i * 0.1, 'x').userData.zone = 'bomb';
  const scr = box(g, 0.2, 0.09, 0.02, new THREE.MeshBasicMaterial({ color: 0x050505 }), 0, 0.2, 0.175);
  const digits = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.07), new THREE.MeshBasicMaterial({ color: 0xff2020 })); digits.position.set(0, 0.2, 0.186); g.add(digits);
  const wc = [0xff2020, 0x2060ff, 0xffd020, 0x20c040];
  wc.forEach((c, i) => { const w = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.007, 6, 16, Math.PI), new THREE.MeshStandardMaterial({ color: c })); w.position.set(-0.15 + i * 0.1, 0.33, 0.16); w.rotation.y = Math.PI / 2; g.add(w); });
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), MAT.led); led.position.set(0.2, 0.3, 0.17); g.add(led);
  g.userData.led = led; g.userData.digits = digits;
  g.traverse(o => { if (o.isMesh && o.material !== MAT.shadow) o.castShadow = true; });
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.7), MAT.shadow); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.005; g.add(sh);
  return g;
}

export function buildGrenade() {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: 0x3d4a2a, roughness: 0.6, metalness: 0.2 });
  const b = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), m); b.scale.y = 1.25; g.add(b);
  cyl(g, 0.014, 0.03, MAT.metal, 0, 0.045, 0, 'y');
  box(g, 0.01, 0.06, 0.016, MAT.metal, 0.018, 0.02, 0);
  return g;
}
