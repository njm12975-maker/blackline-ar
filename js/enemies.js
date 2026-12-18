// 가상 적 AI (튜토리얼 · 스토리 모드)
import * as THREE from 'three';
import { ENEMY } from './data.js';
import { W, FLOOR, fxEnemyFlash, fxTracer, fxImpact, fxExplosion, fxSparks } from './scene.js';
import { buildSoldier, buildDrone, buildTarget, buildBomb } from './models.js';
import * as A from './audio.js';

export const ents = [];
let onPlayerHit = null, onKill = null;
export function setEnemyHooks(hit, kill) { onPlayerHit = hit; onKill = kill; }

const tmp = new THREE.Vector3();
const bearingPos = (yaw, dist, y = FLOOR) => new THREE.Vector3(-Math.sin(yaw) * dist, y, -Math.cos(yaw) * dist);

export function spawn(type, { yaw = Math.random() * Math.PI * 2, dist, far = false, label } = {}) {
  const def = ENEMY[type];
  dist = dist ?? (far ? 26 + Math.random() * 16 : def.fly ? 10 + Math.random() * 8 : 9 + Math.random() * 10);
  let obj;
  if (def.model === 'target') obj = buildTarget();
  else if (def.model === 'drone') obj = buildDrone({ kamikaze: def.kamikaze });
  else obj = buildSoldier({ heavy: def.model === 'heavy', gun: def.gun, teamColor: 0xff3b30 });
  const y = def.fly ? FLOOR + 2.2 + Math.random() * 1.6 : FLOOR;
  obj.position.copy(bearingPos(yaw, dist, y));
  obj.lookAt(0, y, 0);
  const e = {
    type, def, obj, hp: def.hp, max: def.hp, dead: false, deadT: 0, label,
    state: 'enter', t: 0, nextShot: 1.5 + Math.random() * 2, burstLeft: 0,
    goal: null, walk: 0, strafe: Math.random() < 0.5 ? 1 : -1, hitFlash: 0, yawBase: yaw,
    hum: def.fly ? A.droneHum() : null,
  };
  obj.userData.ent = e;
  obj.scale.setScalar(0.01); e.spawnT = 0;
  W.scene.add(obj); ents.push(e);
  return e;
}
export function spawnBomb(yaw, dist = 5) {
  const obj = buildBomb();
  obj.position.copy(bearingPos(yaw, dist)); obj.lookAt(0, FLOOR, 0);
  const e = { type: 'bomb', def: { hp: 1e9 }, obj, hp: 1e9, dead: false, bomb: true, progress: 0, defused: false, t: 0 };
  obj.userData.ent = e; W.scene.add(obj); ents.push(e);
  return e;
}
export function clearEnts() {
  for (const e of ents) { W.scene.remove(e.obj); e.hum?.stop(); }
  ents.length = 0;
}
export const alive = () => ents.filter(e => !e.dead && !e.bomb && e.type !== 'dummy');
export const hitTargets = () => ents.filter(e => !e.dead).map(e => e.obj);

// 피해 처리. 반환: {dmg, kill, zone}
export function damage(e, base, zone, point, weapon) {
  if (e.dead || e.bomb) return null;
  let mult = zone === 'head' ? (weapon?.head ?? 2) : zone === 'limb' ? 0.75 : 1;
  let fx = e.def.model === 'drone' ? 'metal' : e.def.model === 'target' ? 'paper' : 'flesh';
  if (zone === 'armor') { mult = e.def.armor ?? 0.5; fx = 'metal'; A.impactMetal(point ? point.length() : 10); if (Math.random() < 0.3) A.ricochet(); }
  if (zone === 'weak') { mult = 3.2; fx = 'metal'; }
  if (e.type === 'heavy' && zone === 'head') { mult = 1.6; }
  const dmg = Math.round(base * mult);
  e.hp -= dmg; e.hitFlash = 0.12;
  if (point) fxImpact(point, fx);
  if (fx === 'flesh') A.impactFlesh(point ? point.length() : 10);
  if (fx === 'metal' && e.def.model === 'drone') A.impactMetal(point ? point.length() : 10);
  // 피격 반응: 잠깐 멈칫, 엄폐 이동
  if (e.state !== 'enter') { e.stagger = 0.25; if (Math.random() < 0.35) e.strafe *= -1; }
  if (e.hp <= 0) { kill(e, zone); return { dmg, kill: true, zone }; }
  return { dmg, kill: false, zone };
}
function kill(e, zone) {
  e.dead = true; e.deadT = 0; e.hum?.stop();
  e.deathDir = Math.random() < 0.5 ? 1 : -1;
  if (e.def.model === 'drone') {
    e.fallV = 0;
    if (e.def.kamikaze) { fxExplosion(e.obj.position.clone()); A.explosion(e.obj.position.length()); }
    else fxSparks(e.obj.position.clone(), 18);
  }
  onKill?.(e, zone);
}
export function explodeAt(pos, radius, dmg, weapon) {
  const res = [];
  for (const e of ents.filter(x => !x.dead && !x.bomb)) {
    const d = e.obj.position.distanceTo(pos);
    if (d < radius) { const r = damage(e, dmg * (1 - d / radius) + 20, 'body', null, weapon); if (r) res.push({ e, ...r }); }
  }
  return res;
}

export function updateEnts(dt, t, opts = {}) {
  const camYaw = opts.camYaw ?? 0;
  for (let i = ents.length - 1; i >= 0; i--) {
    const e = ents[i], o = e.obj, def = e.def;
    e.t += dt;
    if (e.spawnT < 1) { e.spawnT = Math.min(1, e.spawnT + dt * 2.5); o.scale.setScalar(easeOut(e.spawnT) * (e.type === 'heavy' ? 1 : 1)); }
    if (e.bomb) { updateBomb(e, dt, t); continue; }
    // 피격 섬광
    if (e.hitFlash > 0) { e.hitFlash -= dt; }
    if (e.dead) { updateDeath(e, dt); if (e.deadT > 4) { W.scene.remove(o); ents.splice(i, 1); } continue; }
    const dist = Math.hypot(o.position.x, o.position.z);
    if (e.hum) e.hum.set(dist, panOf(o.position, camYaw));
    if (def.model === 'target') { if (e.mover) { o.position.x += Math.sin(e.t * 1.2) * dt * e.mover; } continue; }
    if (e.stagger > 0) { e.stagger -= dt; }
    // ── 이동 ──
    const toMe = tmp.set(-o.position.x, 0, -o.position.z).normalize();
    const side = new THREE.Vector3(-toMe.z, 0, toMe.x);
    let speed = 0;
    const keep = def.range ?? (def.hold ? dist : 7);
    if (def.kamikaze) {
      speed = def.speed;
      o.position.addScaledVector(toMe, speed * dt);
      o.position.y += ((-0.2) - o.position.y) * dt * 0.6;
      if (o.position.distanceTo(W.cam.position) < 1.3) {
        e.dead = true; e.hum?.stop(); fxExplosion(o.position.clone()); A.explosion(1.2);
        W.scene.remove(o); ents.splice(i, 1);
        onPlayerHit?.(def.dmg, o.position.clone(), e);
        continue;
      }
    } else if (!(e.stagger > 0)) {
      if (dist > keep + 0.5 && !def.hold) speed = def.speed;
      const strafe = Math.sin(e.t * 0.7 + e.yawBase * 3) * def.speed * 0.6 * e.strafe;
      o.position.addScaledVector(toMe, speed * dt);
      o.position.addScaledVector(side, strafe * dt);
      if (Math.abs(strafe) > 0.1) speed = Math.max(speed, Math.abs(strafe));
      if (def.fly) o.position.y = FLOOR + 2.4 + Math.sin(e.t * 1.3 + e.yawBase) * 0.6;
    }
    // 바라보기
    o.lookAt(0, o.position.y, 0);
    if (def.fly) { o.rotation.z += Math.sin(e.t * 2) * 0.08; for (const r of o.userData.rotors) r.rotation.y += dt * 60; o.userData.led.visible = Math.sin(t * (def.kamikaze ? 18 : 6)) > 0; }
    else animSoldier(e, speed, dt);
    // ── 사격 ──
    if (def.burst && !def.kamikaze && e.spawnT >= 1) {
      e.nextShot -= dt;
      if (e.nextShot <= 0) {
        if (e.burstLeft <= 0) e.burstLeft = def.burst;
        enemyShoot(e, dist, opts);
        e.burstLeft--;
        e.nextShot = e.burstLeft > 0 ? (def.gun === 'lmg' ? 0.1 : 0.13) : 1.6 + Math.random() * 2.2 + (def.gun === 'sniper' ? 2 : 0);
      }
      // 저격수 레이저 경고
      if (def.gun === 'sniper') laser(e, e.nextShot < 1.2);
    }
  }
}
function panOf(p, camYaw) {
  const a = Math.atan2(-p.x, -p.z) - camYaw;
  return -Math.sin(a);
}
function enemyShoot(e, dist, opts) {
  const o = e.obj, def = e.def;
  const mz = new THREE.Vector3(); (o.userData.muzzle || o).getWorldPosition(mz);
  fxEnemyFlash(mz);
  const camYaw = opts.camYaw ?? 0;
  A.remoteShot(def.gun || 'rifle', dist, panOf(o.position, camYaw));
  // 명중 판정: 거리·플레이어 조준 압박
  let acc = def.acc * (opts.diff ?? 1) * Math.max(0.35, 1.25 - dist / 30);
  if (opts.suppressed?.(e)) acc *= 0.55;
  const hit = Math.random() < acc;
  const target = W.cam.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * (hit ? 0.2 : 2.2), -0.3 + (Math.random() - 0.5) * (hit ? 0.2 : 1.6), 0));
  fxTracer(mz, target, 0xffb060);
  if (hit) onPlayerHit?.(def.dmg, o.position.clone(), e);
  else if (Math.random() < 0.5) setTimeout(() => A.whizz(panOf(o.position, camYaw)), dist * 3);
}
const laserMat = new THREE.MeshBasicMaterial({ color: 0xff1010, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
function laser(e, on) {
  if (!e.laser) {
    const g = new THREE.CylinderGeometry(0.006, 0.006, 1, 4, 1, true); g.rotateX(Math.PI / 2); g.translate(0, 0, 0.5);
    e.laser = new THREE.Mesh(g, laserMat); W.scene.add(e.laser);
  }
  e.laser.visible = on && !e.dead;
  if (on) {
    const mz = new THREE.Vector3(); (e.obj.userData.muzzle || e.obj).getWorldPosition(mz);
    e.laser.position.copy(mz); const to = W.cam.position.clone().add(new THREE.Vector3(0, -0.25, 0));
    e.laser.lookAt(to); e.laser.scale.z = mz.distanceTo(to);
  }
}
function animSoldier(e, speed, dt) {
  const p = e.obj.userData.parts; if (!p) return;
  e.walk += dt * speed * 3.2;
  const s = Math.sin(e.walk) * Math.min(1, speed) * 0.6;
  p.legR.rotation.x = s; p.legL.rotation.x = -s;
  p.shinR.rotation.x = Math.max(0, -s) * 1.1 + 0.05; p.shinL.rotation.x = Math.max(0, s) * 1.1 + 0.05;
  p.body.position.y = 0.95 + Math.abs(Math.cos(e.walk)) * 0.03 * Math.min(1, speed);
  // 사격 반동
  const recoil = e.nextShot > 0 && e.burstLeft > 0 ? 0.08 : 0;
  p.torso.rotation.x = -recoil + (e.stagger > 0 ? -0.25 : 0);
  p.neck.rotation.x = 0.05;
  if (e.hitFlash > 0) p.torso.rotation.z = Math.sin(e.hitFlash * 40) * 0.08; else p.torso.rotation.z = 0;
}
function updateDeath(e, dt) {
  e.deadT += dt; const o = e.obj;
  if (e.laser) e.laser.visible = false;
  if (e.def.model === 'drone') {
    e.fallV = (e.fallV || 0) + 9.8 * dt;
    if (o.position.y > FLOOR + 0.1) { o.position.y -= e.fallV * dt; o.rotation.x += dt * 4; o.rotation.z += dt * 6; }
    else if (!e.landed) { e.landed = true; fxSparks(o.position.clone(), 8); A.impactMetal(o.position.length()); }
  } else if (e.def.model === 'target') {
    o.rotation.x = Math.max(-Math.PI / 2, o.rotation.x - dt * 6);
  } else {
    const p = o.userData.parts; const k = Math.min(1, e.deadT / 0.55);
    const ease = k * k;
    p.body.rotation.x = -ease * 1.5;  // 뒤로 쓰러짐
    p.body.rotation.z = ease * 0.3 * e.deathDir;
    p.body.position.y = 0.95 - ease * 0.72;
    p.legR.rotation.x = -ease * 0.4; p.legL.rotation.x = ease * 0.2;
    p.shinR.rotation.x = ease * 1.2; p.shinL.rotation.x = ease * 0.6;
    p.armR.rotation.x = -1.15 + ease * 0.9; p.armL.rotation.x = -1.35 + ease * 2;
    if (e.deadT > 0.45 && !e.dropped) { e.dropped = true; }
  }
  if (e.deadT > 3) o.position.y -= dt * 0.6; // 땅으로 가라앉으며 사라짐
}
function updateBomb(e, dt, t) {
  e.obj.userData.led.visible = e.defused ? true : Math.sin(t * 10) > 0;
  if (!e.defused) e.obj.userData.digits.material.color.setHex(Math.sin(t * 2) > 0 ? 0xff2020 : 0xaa1010);
}
const easeOut = k => 1 - Math.pow(1 - k, 3);
