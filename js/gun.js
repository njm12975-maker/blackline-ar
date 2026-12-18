// 플레이어 무기: 사격 / 반동 / 재장전 / 정조준 / 1인칭 애니메이션
import * as THREE from 'three';
import { WEAPONS } from './data.js';
import { W } from './scene.js';
import { buildGun, buildArms, TEX, MAT } from './models.js';
import * as A from './audio.js';
import { setZoom, vibrate } from './ar.js';
import { updateFov } from './scene.js';

const HIP = new THREE.Vector3(0.17, -0.17, -0.46);
const shells = [];

export const Gun = {
  slots: [], cur: 0, trig: false, ads: false, adsT: 0,
  lastShot: 0, reloadEnd: 0, reloadStart: 0, cycleEnd: 0, swapEnd: 0,
  bloom: 0, kick: 0, kickRot: 0, kickSide: 0, burstCount: 0,
  onFire: null, enabled: true, vib: true, nades: 2,
  root: null,

  setup(ids, opts = {}) {
    if (this.root) W.vCam.remove(this.root);
    this.root = new THREE.Group(); W.vCam.add(this.root);
    this.slots = ids.map(id => {
      const w = WEAPONS[id];
      const g = new THREE.Group();
      const gun = buildGun(w.model); g.add(gun);
      const arms = buildArms(w.model); g.add(arms);
      const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flash, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false }));
      fl.visible = false; fl.renderOrder = 10;
      const mz = gun.getObjectByName('muzzle'); mz.add(fl);
      const side = new THREE.Sprite(fl.material); side.visible = false; side.scale.set(0.05, 0.16, 1); mz.add(side);
      g.visible = false; this.root.add(g);
      const sightY = gun.userData.sightY;
      return {
        id, w, g, gun, arms, fl, side, mz,
        mag: w.mag, res: opts.infinite ? 9999 : w.reserve, mode: 0,
        adsPos: new THREE.Vector3(0, -sightY, w.scope ? -0.14 : w.model === 'pistol' || w.model === 'deagle' ? -0.38 : -0.3),
        magPart: gun.getObjectByName('mag'), slide: gun.getObjectByName('slide'), pump: gun.getObjectByName('pump'), bolt: gun.getObjectByName('bolt'),
      };
    });
    this.cur = 0; this.slots[0].g.visible = true;
    this.ads = false; this.adsT = 0; this.reloadEnd = 0; this.cycleEnd = 0; this.trig = false;
    this.swapEnd = performance.now() / 1000 + 0.5;
    this.nades = opts.nades ?? 2;
    this.infinite = !!opts.infinite;
    setZoom(1); updateFov();
  },
  get s() { return this.slots[this.cur]; },
  get w() { return this.s.w; },
  get reloading() { return performance.now() / 1000 < this.reloadEnd; },
  get modeName() { return this.w.modes[this.s.mode]; },

  trigger(down) {
    this.trig = down;
    if (down) {
      this.burstCount = 0;
      if (this.s.mag === 0 && !this.reloading) { A.dryFire(); this.reload(); }
    }
  },
  cycleMode() { const s = this.s; s.mode = (s.mode + 1) % s.w.modes.length; A.uiClick(); },

  reload() {
    const s = this.s, w = s.w, t = performance.now() / 1000;
    if (this.reloading || s.mag >= w.mag || s.res <= 0 || t < this.swapEnd) return false;
    let dur = w.reload;
    if (w.perShell) dur = 0.35 + Math.min(w.mag - s.mag, s.res) * w.reload;
    if (this.ads) this.setAds(false);
    this.reloadStart = t; this.reloadEnd = t + dur; this.reloadDur = dur;
    A.reload(w.sfx === 'shotgun' ? 'shotgun' : w.model === 'sniper' ? 'sniper' : 'mag', dur);
    return true;
  },
  finishReload() {
    const s = this.s, w = s.w;
    const need = w.mag - s.mag, take = Math.min(need, s.res);
    s.mag += take; if (!this.infinite) s.res -= take;
  },
  cancelReload() { this.reloadEnd = 0; },

  swap() {
    if (this.slots.length < 2) return;
    this.cancelReload(); this.setAds(false);
    this.s.g.visible = false;
    this.cur = 1 - this.cur;
    this.s.g.visible = true;
    this.swapEnd = performance.now() / 1000 + 0.45;
    A.swapSfx();
  },
  setAds(on) {
    if (on && (this.reloading)) return;
    if (this.ads === on) return;
    this.ads = on; A.adsSfx();
  },

  fire(t) {
    const s = this.s, w = s.w;
    s.mag--;
    this.lastShot = t;
    if (w.model === 'sniper') { this.cycleEnd = t + 1.1; setTimeout(() => A.boltCycle(), 50); }
    if (w.model === 'shotgun') { this.cycleEnd = t + 0.75; setTimeout(() => A.pump(), 330); A.shellDrop(); }
    A.gunshot(w.sfx);
    if (w.model !== 'shotgun' && w.model !== 'sniper') A.casing();
    if (this.vib) vibrate(w.recoil > 2 ? 45 : 14);
    // 탄퍼짐
    const base = this.ads ? (w.adsSpread ?? w.spread * 0.35) : w.spread;
    const spread = base + this.bloom;
    this.bloom = Math.min(w.spread * 3 + 2, this.bloom + w.recoil * (this.ads ? 0.5 : 0.9));
    this.kick += Math.min(0.06, 0.012 + w.recoil * 0.008);
    this.kickRot += 0.03 + w.recoil * 0.025;
    this.kickSide += (Math.random() - 0.5) * w.recoil * 0.02;
    // 총구 화염
    s.fl.visible = true; s.fl.scale.setScalar((w.model === 'pistol' ? 0.12 : 0.2) * (0.8 + Math.random() * 0.5)); s.fl.material.rotation = Math.random() * 6.28;
    s.side.visible = Math.random() < 0.6;
    this.flashT = 0.045; W.vFlash.intensity = 6;
    if (w.model !== 'shotgun' && w.model !== 'sniper') ejectShell(s);
    const n = w.pellets || 1;
    this.onFire?.(w, spread, n);
  },

  update(dt, t) {
    const s = this.s; if (!s) return;
    const w = s.w;
    // 재장전 완료
    if (this.reloadEnd && t >= this.reloadEnd) { this.reloadEnd = 0; this.finishReload(); }
    // 사격 판정
    const interval = 60 / w.rpm;
    const mode = this.modeName;
    const canFire = this.enabled && this.trig && s.mag > 0 && !this.reloading && t >= this.swapEnd && t >= this.cycleEnd && t - this.lastShot >= interval;
    if (canFire) {
      if (mode === 'AUTO' || this.burstCount === 0) { this.fire(t); this.burstCount++; }
    }
    if (this.trig && s.mag === 0 && !this.reloading && s.res > 0 && t - this.lastShot > 0.25) this.reload();
    // 정조준 보간 + 줌
    this.adsT += ((this.ads ? 1 : 0) - this.adsT) * Math.min(1, dt * 14);
    const z = 1 + (w.ads - 1) * (w.scope ? (this.adsT > 0.85 ? 1 : 0) : this.adsT);
    if (Math.abs(z - (this._z || 1)) > 0.01) { this._z = z; setZoom(z); updateFov(); }
    document.getElementById('game').classList.toggle('scoped', !!(w.scope && this.adsT > 0.85));
    // 반동 회복
    this.bloom = Math.max(0, this.bloom - dt * (this.trig ? 2.5 : 7));
    this.kick += -this.kick * Math.min(1, dt * 16);
    this.kickRot += -this.kickRot * Math.min(1, dt * 11);
    this.kickSide += -this.kickSide * Math.min(1, dt * 10);
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) { s.fl.visible = false; s.side.visible = false; W.vFlash.intensity = 0; } }

    // 1인칭 위치
    const g = s.g, sway = Math.sin(t * 1.6) * 0.004 * (1 - this.adsT * 0.8), bob = Math.cos(t * 3.2) * 0.002 * (1 - this.adsT);
    g.position.lerpVectors(HIP, s.adsPos, this.adsT);
    g.position.x += sway + this.kickSide * 0.3; g.position.y += bob; g.position.z += this.kick * (this.ads ? 0.6 : 1);
    g.rotation.set(this.kickRot * (this.ads ? 0.35 : 1), (1 - this.adsT) * 0.06 + this.kickSide, (1 - this.adsT) * 0.04);
    // 교체 애니메이션
    if (t < this.swapEnd) { const k = (this.swapEnd - t) / 0.45; g.position.y -= k * k * 0.3; g.rotation.x -= k * 0.8; }
    // 재장전 애니메이션
    if (s.magPart) s.magPart.position.set(0, 0, 0), s.magPart.visible = w.model !== 'shotgun';
    if (this.reloading) {
      const k = (t - this.reloadStart) / this.reloadDur, e = Math.sin(Math.min(1, k) * Math.PI);
      g.rotation.z += e * 0.55; g.rotation.x += e * 0.25; g.position.y -= e * 0.06; g.position.x -= e * 0.03;
      if (s.magPart && w.model !== 'shotgun') {
        if (k > 0.15 && k < 0.6) { const m = Math.min(1, (k - 0.15) / 0.15); s.magPart.position.y = -m * 0.35; s.magPart.visible = k < 0.32 || k > 0.45; }
        if (k >= 0.45 && k < 0.6) s.magPart.position.y = -(1 - (k - 0.45) / 0.15) * 0.2;
      }
      if (w.model === 'shotgun') g.position.y += Math.sin(k * this.reloadDur / w.reload * Math.PI * 2) * 0.01;
    }
    // 권총 슬라이드 / 펌프 / 볼트
    if (s.slide) s.slide.position.z = (t - this.lastShot < 0.06 || s.mag === 0) ? 0.03 : 0;
    if (s.pump) { const c = this.cycleEnd - t; s.pump.position.z = c > 0 && c < 0.45 ? Math.sin((0.45 - c) / 0.45 * Math.PI) * 0.1 : 0; }
    if (s.bolt && w.model === 'sniper') { const c = this.cycleEnd - t; if (c > 0 && c < 0.85) { const k = (0.85 - c) / 0.85; s.bolt.rotation.z = Math.sin(k * Math.PI) * 1.2; s.bolt.position.z = Math.sin(k * Math.PI) * 0.08; } else { s.bolt.rotation.z = 0; s.bolt.position.z = 0; } }
    // 스코프 시 무기 숨김
    g.visible = !(w.scope && this.adsT > 0.85);
    W.vCam.fov = 64 - this.adsT * 10; W.vCam.updateProjectionMatrix();
    updateShells(dt);
  },
  currentSpread() {
    const w = this.w; return (this.ads ? (w.adsSpread ?? w.spread * 0.35) : w.spread) + this.bloom;
  },
  refill() { for (const s of this.slots) { s.res = s.w.reserve; s.mag = s.w.mag; } this.nades = 2; },
};
// 총이 준비되기 전(AR 바닥 인식 중 등)에 버튼을 눌러도 오류가 나지 않게 보호
for (const k of Object.keys(Gun)) {
  const d = Object.getOwnPropertyDescriptor(Gun, k);
  if (k === 'setup' || typeof d.value !== 'function') continue;
  const f = d.value;
  Gun[k] = function (...a) { if (!this.slots || !this.slots[this.cur]) return; return f.apply(this, a); };
}

const shellGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.03, 8);
function ejectShell(s) {
  let sh = shells.find(x => x.life <= 0);
  if (!sh) { if (shells.length > 14) return; sh = { m: new THREE.Mesh(shellGeo, MAT.brass), life: 0 }; shells.push(sh); W.vCam.add(sh.m); }
  const p = new THREE.Vector3(); s.gun.getObjectByName('eject').getWorldPosition(p); W.vCam.worldToLocal(p);
  sh.m.position.copy(p); sh.m.visible = true; sh.life = 0.6;
  sh.v = new THREE.Vector3(0.9 + Math.random() * 0.5, 0.8 + Math.random() * 0.4, 0.2 + Math.random() * 0.3);
  sh.r = new THREE.Vector3(Math.random() * 20, Math.random() * 20, 0);
}
function updateShells(dt) {
  for (const sh of shells) {
    if (sh.life <= 0) continue;
    sh.life -= dt; sh.v.y -= 6 * dt; sh.m.position.addScaledVector(sh.v, dt);
    sh.m.rotation.x += sh.r.x * dt; sh.m.rotation.y += sh.r.y * dt;
    if (sh.life <= 0) sh.m.visible = false;
  }
}
