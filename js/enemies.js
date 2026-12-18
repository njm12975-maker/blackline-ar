// 가상 적 AI (튜토리얼 · 스토리 모드)
//  병사: 엄폐 위치로 달리기 → 서서/무릎 쏴 → 재배치. 피격 반응, 세 가지 쓰러짐, 총 떨어뜨림
//  드론: 플레이어 주위를 선회하며 기울어진 채 사격 / 자폭 드론은 흔들리며 돌진
//  표적: 팝업(경첩으로 일어섬), 레일 이동, 피격 시 흔들림·탄흔
import * as THREE from 'three';
import { ENEMY } from './data.js';
import { W, FLOOR, fxEnemyFlash, fxTracer, fxImpact, fxExplosion, fxSparks, fxSmokePuff, fxDecloak } from './scene.js';
import { buildSoldier, buildDrone, buildTarget, buildBomb, addHole } from './models.js';
import * as A from './audio.js';
import { XR } from './ar.js';
import { realOccluded } from './xr.js';

export const ents = [];
let onPlayerHit = null, onKill = null;
export function setEnemyHooks(hit, kill) { onPlayerHit = hit; onKill = kill; }

// 플레이어(카메라) 위치 기준 좌표 — 실제 공간 AR에서는 플레이어가 걸어 다닌다
const ME = () => W.cam.position;
const bearingPos = (yaw, dist, y = FLOOR) => new THREE.Vector3(ME().x - Math.sin(yaw) * dist, y, ME().z - Math.cos(yaw) * dist);
const polar = p => { const dx = p.x - ME().x, dz = p.z - ME().z; return { yaw: Math.atan2(-dx, -dz), dist: Math.hypot(dx, dz) }; };
const toMeXZ = p => new THREE.Vector3(ME().x - p.x, 0, ME().z - p.z);
const lerp = (a, b, k) => a + (b - a) * k;
const R = (a, b) => a + Math.random() * (b - a);
const loose = []; // 떨어진 총

export function spawn(type, { yaw = Math.random() * Math.PI * 2, dist, far = false, label, motion = 'static', rail = 1.6 } = {}) {
  const def = ENEMY[type];
  dist = (dist ?? (far ? 26 + Math.random() * 16 : def.fly ? 10 + Math.random() * 8 : 10 + Math.random() * 9)) * XR.scale; // 실내 AR은 거리 축소
  let obj;
  if (def.model === 'target') obj = buildTarget({ rail: motion === 'slide' ? rail : 0 });
  else if (def.model === 'drone') obj = buildDrone({ kamikaze: def.kamikaze });
  else obj = buildSoldier({ heavy: def.model === 'heavy', gun: def.gun, teamColor: 0xff3b30 });
  const y = def.fly ? FLOOR + 2.2 + Math.random() * 1.6 : FLOOR;
  obj.position.copy(bearingPos(yaw, dist, y));
  obj.lookAt(ME().x, y, ME().z);
  const e = {
    type, def, obj, hp: def.hp, max: def.hp, dead: false, deadT: 0, label,
    state: 'enter', stateT: 0, t: 0, nextShot: 1.2 + Math.random() * 1.5, burstLeft: 0,
    goal: null, walk: Math.random() * 6, hitFlash: 0, yawBase: yaw, motion,
    pose: { run: 0, crouch: 0, aim: 1 }, twist: 0, flinch: 0, recoil: 0,
    orbit: Math.random() < 0.5 ? 1 : -1, hum: def.fly ? A.droneHum() : null,
    home: obj.position.clone(), rail,
  };
  obj.userData.ent = e;
  if (def.model === 'target') {
    if (motion === 'pop' || motion === 'slide') { obj.userData.pivot.rotation.x = -Math.PI / 2; e.popT = 0; A.uiClick(); }
    e.wob = 0; e.wobV = 0;
  } else if (def.model === 'drone') { obj.scale.setScalar(0.01); e.spawnT = 0; }
  else { // 병사: 광학위장 '미라지' 해제 연출 후 바로 엄폐 위치로 달림
    fxDecloak(obj.position.clone());
    e.state = 'move'; pickGoal(e, true);
  }
  W.scene.add(obj); ents.push(e);
  return e;
}
export function spawnBomb(yaw, dist = 5) {
  const obj = buildBomb();
  obj.position.copy(bearingPos(yaw, dist * XR.scale)); obj.lookAt(ME().x, FLOOR, ME().z);
  const e = { type: 'bomb', def: { hp: 1e9 }, obj, hp: 1e9, dead: false, bomb: true, progress: 0, defused: false, t: 0 };
  obj.userData.ent = e; W.scene.add(obj); ents.push(e);
  return e;
}
export function clearEnts() {
  for (const e of ents) { W.scene.remove(e.obj); e.hum?.stop(); if (e.laser) W.scene.remove(e.laser); }
  ents.length = 0;
  for (const l of loose) W.scene.remove(l.m); loose.length = 0;
}
export const alive = () => ents.filter(e => !e.dead && !e.bomb && e.type !== 'dummy');
export const hitTargets = () => ents.filter(e => !e.dead).map(e => e.obj);

// ── 엄폐/재배치 목표 선택 ──
function pickGoal(e, first) {
  const def = e.def, { yaw, dist } = polar(e.obj.position), k = XR.scale;
  let nd, ny;
  if (def.gun === 'sniper') { nd = dist + R(-1, 1); ny = yaw + R(-0.12, 0.12); }
  else if (def.range && def.range < 8) { nd = Math.max(def.range * k, dist - R(3, 6) * k); ny = yaw + R(-0.35, 0.35); } // 돌격병: 파고듦
  else if (e.type === 'heavy') { nd = Math.max(6 * k, dist - R(1, 3) * k); ny = yaw + R(-0.15, 0.15); }
  else { nd = Math.max(5.5 * k, dist + R(-3.5, 1.2) * k); ny = yaw + (first ? R(-0.3, 0.3) : R(0.12, 0.35) * (Math.random() < 0.5 ? -1 : 1)); }
  e.goal = bearingPos(ny, nd);
}

// 피해 처리. 반환: {dmg, kill, zone}
export function damage(e, base, zone, point, weapon) {
  if (e.dead || e.bomb) return null;
  let mult = zone === 'head' ? (weapon?.head ?? 2) : zone === 'limb' ? 0.75 : 1;
  let fx = e.def.model === 'drone' ? 'metal' : e.def.model === 'target' ? 'paper' : 'flesh';
  if (zone === 'armor') { mult = e.def.armor ?? 0.5; fx = 'metal'; A.impactMetal(point ? point.distanceTo(ME()) : 10); if (Math.random() < 0.3) A.ricochet(); }
  if (zone === 'weak') { mult = 3.2; fx = 'metal'; }
  if (e.type === 'heavy' && zone === 'head') mult = 1.6;
  const dmg = Math.round(base * mult);
  e.hp -= dmg; e.hitFlash = 0.12;
  if (point) fxImpact(point, fx);
  if (fx === 'flesh') A.impactFlesh(point ? point.distanceTo(ME()) : 10);
  if (fx === 'metal' && e.def.model === 'drone') A.impactMetal(point ? point.distanceTo(ME()) : 10);
  if (e.def.model === 'target') { e.wobV += zone === 'head' ? 9 : 6; if (point) addHole(e.obj, point); }
  else {
    // 피격 반응: 몸 비틀림·움찔, 가끔 즉시 재배치
    e.twist = (Math.random() < 0.5 ? -1 : 1) * (zone === 'head' ? 0.5 : 0.35);
    e.flinch = zone === 'head' ? 1 : 0.7;
    e.stagger = 0.3;
    if (!e.def.fly && Math.random() < 0.3 && e.state !== 'move') { e.state = 'move'; e.stateT = 0; pickGoal(e); }
  }
  if (e.hp <= 0) { kill(e, zone); return { dmg, kill: true, zone }; }
  return { dmg, kill: false, zone };
}
function kill(e, zone) {
  e.dead = true; e.deadT = 0; e.hum?.stop();
  e.deathKind = zone === 'head' ? (Math.random() < 0.6 ? 0 : 2) : Math.floor(Math.random() * 3); // 0 뒤로, 1 앞으로, 2 무너짐
  e.deathDir = Math.random() < 0.5 ? 1 : -1;
  e.pose0 = { ...e.pose };
  if (e.def.model === 'drone') {
    e.fallV = 0;
    if (e.def.kamikaze) { fxExplosion(e.obj.position.clone()); A.explosion(e.obj.position.distanceTo(ME())); }
    else fxSparks(e.obj.position.clone(), 18);
  }
  if (e.obj.userData.parts) dropGun(e);
  onKill?.(e, zone);
}
function dropGun(e) {
  const rifle = e.obj.userData.parts.rifle;
  const wp = new THREE.Vector3(), wq = new THREE.Quaternion(), ws = new THREE.Vector3();
  rifle.getWorldPosition(wp); rifle.getWorldQuaternion(wq); rifle.getWorldScale(ws);
  rifle.parent.remove(rifle);
  rifle.position.copy(wp); rifle.quaternion.copy(wq); rifle.scale.copy(ws);
  rifle.traverse(o => { if (o.isMesh) o.castShadow = true; });
  W.scene.add(rifle);
  const dir = new THREE.Vector3(R(-1, 1), 1.2, R(-1, 1));
  loose.push({ m: rifle, v: dir.multiplyScalar(1.3), spin: new THREE.Vector3(R(-6, 6), R(-6, 6), R(-6, 6)), t: 0 });
}
export function explodeAt(pos, radius, dmg, weapon) {
  const res = [];
  for (const e of ents.filter(x => !x.dead && !x.bomb)) {
    const d = e.obj.position.distanceTo(pos);
    if (d < radius) { const r = damage(e, dmg * (1 - d / radius) + 20, 'body', null, weapon); if (r) res.push({ e, ...r }); }
  }
  return res;
}

// ── 매 프레임 ──
export function updateEnts(dt, t, opts = {}) {
  const camYaw = opts.camYaw ?? 0;
  for (let i = ents.length - 1; i >= 0; i--) {
    const e = ents[i], o = e.obj, def = e.def;
    e.t += dt;
    if (e.bomb) { updateBomb(e, dt, t); continue; }
    if (e.hitFlash > 0) e.hitFlash -= dt;
    if (e.spawnT !== undefined && e.spawnT < 1) { e.spawnT = Math.min(1, e.spawnT + dt * 2.5); o.scale.setScalar(easeOut(e.spawnT)); }
    if (e.dead) { updateDeath(e, dt); if (e.deadT > 5) { W.scene.remove(o); if (e.laser) W.scene.remove(e.laser); ents.splice(i, 1); } continue; }
    const { dist } = polar(o.position);
    if (e.hum) e.hum.set(dist, panOf(o.position, camYaw));
    if (def.model === 'target') { updateTarget(e, dt); continue; }
    if (e.stagger > 0) e.stagger -= dt;
    if (def.fly) { if (updateDrone(e, dt, t, i, dist)) continue; }
    else updateSoldier(e, dt, dist);
    // ── 사격 (병사는 사격 자세일 때만, 돌격병은 달리면서도) ──
    const canShoot = def.burst && !def.kamikaze && (def.fly ? e.spawnT >= 1 : (e.state === 'stand' || e.state === 'crouch' || (def.range && def.range < 8)));
    if (canShoot) {
      e.nextShot -= dt;
      if (e.nextShot <= 0 && !(e.stagger > 0)) {
        if (e.burstLeft <= 0) e.burstLeft = def.burst;
        enemyShoot(e, dist, opts);
        e.burstLeft--;
        e.nextShot = e.burstLeft > 0 ? (def.gun === 'lmg' ? 0.09 : def.gun === 'smg' ? 0.08 : 0.12) : 1.4 + Math.random() * 2 + (def.gun === 'sniper' ? 2 : 0);
      }
    }
    if (def.gun === 'sniper') laser(e, canShoot && e.nextShot < 1.2);
  }
  updateLoose(dt);
}

function updateSoldier(e, dt, dist) {
  const o = e.obj, def = e.def;
  e.stateT += dt;
  let speed = 0;
  if (e.state === 'move') {
    const to = e.goal.clone().sub(o.position); to.y = 0;
    const d = to.length();
    const sp = def.speed * (def.range && def.range < 8 ? 1.3 : 1.6) * (e.stagger > 0 ? 0.3 : 1);
    if (d < 0.25 || e.stateT > 6) {
      e.state = def.gun === 'sniper' || (Math.random() < 0.45 && e.type !== 'heavy') ? 'crouch' : 'stand';
      e.stateT = 0; e.hold = R(2.5, 5) + (def.gun === 'sniper' ? 4 : 0);
      e.nextShot = Math.min(e.nextShot, R(0.4, 1.0));
    } else {
      o.position.addScaledVector(to.normalize(), Math.min(d, sp * dt)); speed = sp;
      e.faceMove = to;
    }
  } else if (e.stateT > e.hold) { e.state = 'move'; e.stateT = 0; pickGoal(e); }
  // 방향: 달릴 땐 진행 방향과 플레이어 사이, 서 있으면 플레이어
  o.position.y = FLOOR;
  // 실제 사물 뒤에 오래 가려져 있으면 측면으로 우회
  if (XR.depthOK && e.state !== 'move') { e.hidT = realOccluded(new THREE.Vector3(o.position.x, FLOOR + 1.3, o.position.z)) ? (e.hidT || 0) + dt : 0; if (e.hidT > 3) { e.hidT = 0; e.state = 'move'; e.stateT = 0; pickGoal(e); } }
  const look = toMeXZ(o.position).normalize();
  if (e.state === 'move' && e.faceMove) look.lerp(e.faceMove.clone().normalize(), 0.55).normalize();
  const targetYaw = Math.atan2(look.x, look.z);
  let dy = targetYaw - o.rotation.y; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
  o.rotation.set(0, o.rotation.y + dy * Math.min(1, dt * 8), 0);
  // 자세 목표
  const P = e.pose, k = Math.min(1, dt * 7);
  P.run = lerp(P.run, e.state === 'move' ? 1 : 0, k);
  P.crouch = lerp(P.crouch, e.state === 'crouch' ? 1 : 0, k);
  P.aim = lerp(P.aim, e.state === 'move' && !(def.range && def.range < 8) ? 0 : 1, k);
  animSoldier(e, speed, dt);
}

function animSoldier(e, speed, dt) {
  const p = e.obj.userData.parts; if (!p) return;
  const P = e.pose;
  e.walk += dt * (2.2 + speed * 2.6);
  const ph = e.walk, run = P.run, cr = P.crouch, aim = P.aim;
  const sw = Math.sin(ph) * run;
  e.twist *= Math.max(0, 1 - dt * 6); e.flinch *= Math.max(0, 1 - dt * 7); e.recoil *= Math.max(0, 1 - dt * 14);
  // 몸 높이: 달리기 바운스, 숨쉬기, 무릎쏴
  const breathe = Math.sin(e.t * 1.7) * 0.006 * (1 - run);
  p.body.position.y = 0.95 + Math.abs(Math.cos(ph)) * 0.05 * run + breathe - cr * 0.4;
  p.body.rotation.set(0, 0, 0);
  // 다리: 달리기 사이클 + 무릎쏴(왼무릎 세우고 오른무릎 바닥)
  p.legR.rotation.x = sw * 0.85 + cr * 0.25;  p.shinR.rotation.x = Math.max(0, -Math.sin(ph)) * 1.3 * run + 0.06 + cr * 1.75;
  p.legL.rotation.x = -sw * 0.85 - cr * 1.45; p.shinL.rotation.x = Math.max(0, Math.sin(ph)) * 1.3 * run + 0.06 + cr * 1.45;
  // 몸통: 달릴 때 앞으로 숙임, 피격 비틀림, 반동
  p.torso.rotation.set(run * 0.28 + cr * 0.12 - e.flinch * 0.25 - e.recoil * 0.12, e.twist + Math.sin(ph) * 0.12 * run, Math.sin(e.flinch * 9) * 0.06);
  p.neck.rotation.set(-run * 0.2 - e.flinch * 0.35, 0, 0);
  // 팔/총: 조준(어깨 견착) ↔ 로우레디(달리기)
  p.armR.rotation.set(lerp(-0.55, -1.15, aim), 0, lerp(0.25, 0.15, aim));
  p.foreR.rotation.x = lerp(-1.0, -0.4, aim);
  p.armL.rotation.set(lerp(-0.75, -1.3, aim), 0, lerp(-0.35, -0.55, aim));
  p.foreL.rotation.x = lerp(-0.9, -0.35, aim);
  if (p.rifle.parent) {
    p.rifle.position.set(-0.05, lerp(0.12, 0.3, aim), lerp(0.26, 0.32, aim) - e.recoil * 0.04);
    p.rifle.rotation.set(lerp(0.55, 0, aim) + e.recoil * -0.15, Math.PI + lerp(0.35, 0, aim), 0);
  }
  if (p.shadow) p.shadow.scale.setScalar(0.8 + cr * 0.2);
}

function updateDrone(e, dt, t, i, dist) {
  const o = e.obj, def = e.def;
  const toMe = toMeXZ(o.position).normalize();
  const side = new THREE.Vector3(-toMe.z, 0, toMe.x);
  const vel = new THREE.Vector3();
  if (def.kamikaze) {
    vel.addScaledVector(toMe, def.speed).addScaledVector(side, Math.sin(e.t * 3) * 2.2);
    o.position.addScaledVector(vel, dt);
    o.position.y += ((ME().y - 0.2) - o.position.y) * dt * 0.7;
    if (o.position.distanceTo(W.cam.position) < 1.3) {
      e.dead = true; e.hum?.stop(); fxExplosion(o.position.clone()); A.explosion(1.2);
      W.scene.remove(o); ents.splice(i, 1);
      onPlayerHit?.(def.dmg, o.position.clone(), e);
      return true;
    }
  } else {
    // 선회 + 거리 유지 + 가끔 방향 전환
    if (Math.random() < dt * 0.25) e.orbit *= -1;
    const want = (9 + Math.sin(e.t * 0.4 + e.yawBase) * 3) * XR.scale;
    vel.addScaledVector(side, def.speed * 0.8 * e.orbit).addScaledVector(toMe, (dist - want) * 0.6);
    o.position.addScaledVector(vel, dt);
    o.position.y = lerp(o.position.y, FLOOR + (XR.active ? 1.9 : 2.6) + Math.sin(e.t * 1.3 + e.yawBase) * (XR.active ? 0.35 : 0.7), dt * 2);
  }
  o.lookAt(ME().x, o.position.y - 0.4, ME().z);
  // 진행 방향으로 기울기
  const lv = vel.clone().applyQuaternion(o.quaternion.clone().invert());
  o.rotateZ(-lv.x * 0.06); o.rotateX(lv.z * 0.05);
  for (const r of o.userData.rotors) r.rotation.y += dt * 70;
  o.userData.led.visible = Math.sin(t * (def.kamikaze ? 18 : 6)) > 0;
  return false;
}

function updateTarget(e, dt) {
  const o = e.obj, pv = o.userData.pivot;
  o.position.y = e.home.y = FLOOR;
  if (e.popT !== undefined && e.popT < 1) {
    // 팝업: 경첩 스프링 (살짝 튕김)
    e.popT = Math.min(1, e.popT + dt * 1.8);
    const k = e.popT, s = 1 - Math.cos(k * Math.PI * 2.5) * Math.exp(-k * 5);
    pv.rotation.x = -Math.PI / 2 * (1 - Math.min(1.08, s));
  } else {
    // 피격 흔들림 (감쇠 스프링)
    e.wobV += (-e.wob * 60 - e.wobV * 6) * dt; e.wob += e.wobV * dt;
    pv.rotation.x = -e.wob * 0.12;
  }
  if (e.motion === 'slide') {
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(o.quaternion);
    o.position.copy(e.home).addScaledVector(side, Math.sin(e.t * 0.9) * e.rail);
  }
}

function panOf(p, camYaw) { const a = polar(p).yaw - camYaw; return -Math.sin(a); }
function enemyShoot(e, dist, opts) {
  const o = e.obj, def = e.def;
  const mz = new THREE.Vector3(); (o.userData.muzzle || o).getWorldPosition(mz);
  fxEnemyFlash(mz); if (Math.random() < 0.5) fxSmokePuff(mz, 1);
  e.recoil = 1;
  const camYaw = opts.camYaw ?? 0;
  A.remoteShot(def.gun === 'rifle' ? 'ak' : def.gun || 'ak', dist, panOf(o.position, camYaw));
  let acc = def.acc * (opts.diff ?? 1) * Math.max(0.35, 1.25 - dist / 30);
  if (e.state === 'crouch') acc *= 1.15;
  if (opts.suppressed?.(e)) acc *= 0.55;
  // 실제 엄폐: 플레이어 시점에서 적이 실제 사물 뒤에 있으면 총알이 막힌다
  const covered = XR.depthOK && realOccluded(new THREE.Vector3(o.position.x, o.position.y + (def.fly ? 0 : 1.2), o.position.z));
  const hit = !covered && Math.random() < acc;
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

function updateDeath(e, dt) {
  e.deadT += dt; const o = e.obj;
  if (e.laser) e.laser.visible = false;
  if (e.def.model === 'drone') {
    e.fallV = (e.fallV || 0) + 9.8 * dt;
    if (o.position.y > FLOOR + 0.1) { o.position.y -= e.fallV * dt; o.rotation.x += dt * 4; o.rotation.z += dt * 6; if (Math.random() < 0.4) fxSmokePuff(o.position.clone(), 1); }
    else if (!e.landed) { e.landed = true; fxSparks(o.position.clone(), 8); A.impactMetal(o.position.distanceTo(ME())); }
    return;
  }
  if (e.def.model === 'target') { const pv = o.userData.pivot; pv.rotation.x = Math.max(-Math.PI / 2, pv.rotation.x - dt * 7); return; }
  const p = o.userData.parts, k = Math.min(1, e.deadT / (e.deathKind === 2 ? 0.9 : 0.6)), ease = k * k;
  const cr = e.pose0?.crouch || 0;
  p.torso.rotation.set(0, 0, 0); p.neck.rotation.set(0, 0, 0);
  if (e.deathKind === 0) { // 뒤로 넘어짐
    p.body.rotation.set(-ease * 1.5, 0, ease * 0.3 * e.deathDir);
    p.body.position.y = lerp(0.95 - cr * 0.4, 0.23, ease);
    p.legR.rotation.x = -ease * 0.4; p.legL.rotation.x = ease * 0.2; p.shinR.rotation.x = ease * 1.2; p.shinL.rotation.x = ease * 0.6;
    p.armR.rotation.set(-1.15 + ease * 1.5, 0, ease * 0.6); p.armL.rotation.set(-1.3 + ease * 2.2, 0, -ease * 0.5);
  } else if (e.deathKind === 1) { // 앞으로 엎어짐
    p.body.rotation.set(ease * 1.45, 0, ease * 0.15 * e.deathDir);
    p.body.position.y = lerp(0.95 - cr * 0.4, 0.2, ease);
    p.legR.rotation.x = ease * 0.3; p.legL.rotation.x = -ease * 0.2; p.shinR.rotation.x = ease * 0.4; p.shinL.rotation.x = ease * 0.9;
    p.armR.rotation.set(-0.3 - ease * 2.4, 0, 0.3); p.armL.rotation.set(-0.4 - ease * 2.2, 0, -0.4);
    p.neck.rotation.x = ease * 0.5;
  } else { // 무릎 꿇고 옆으로 쓰러짐
    const k1 = Math.min(1, e.deadT / 0.45), k2 = Math.max(0, Math.min(1, (e.deadT - 0.4) / 0.5));
    p.body.position.y = lerp(0.95 - cr * 0.4, 0.5, k1 * k1) - k2 * k2 * 0.28;
    p.legR.rotation.x = -k1 * 1.2; p.legL.rotation.x = -k1 * 1.1; p.shinR.rotation.x = k1 * 2.2; p.shinL.rotation.x = k1 * 2.1;
    p.body.rotation.set(k1 * 0.4, 0, k2 * k2 * 1.45 * e.deathDir);
    p.armR.rotation.set(-0.2, 0, 0.3); p.armL.rotation.set(-0.2, 0, -0.3);
  }
  if (e.deadT > 3.8) o.position.y -= dt * 0.5; // 서서히 사라짐 (미라지 재활성)
}
function updateLoose(dt) {
  for (const l of loose) {
    if (l.rest) { l.t += dt; continue; }
    l.t += dt; l.v.y -= 9.8 * dt; l.m.position.addScaledVector(l.v, dt);
    l.m.rotation.x += l.spin.x * dt; l.m.rotation.y += l.spin.y * dt; l.m.rotation.z += l.spin.z * dt;
    if (l.m.position.y < FLOOR + 0.04) {
      l.m.position.y = FLOOR + 0.04;
      if (Math.abs(l.v.y) > 1.2) { l.v.y *= -0.3; l.v.x *= 0.5; l.v.z *= 0.5; l.spin.multiplyScalar(0.4); A.impactMetal(l.m.position.distanceTo(ME()) + 2); }
      else { l.rest = true; l.m.rotation.x = 0; l.m.rotation.z = Math.PI / 2; }
    }
  }
  for (let i = loose.length - 1; i >= 0; i--) if (loose[i].t > 6) { W.scene.remove(loose[i].m); loose.splice(i, 1); }
}
function updateBomb(e, dt, t) {
  e.obj.userData.led.visible = e.defused ? true : Math.sin(t * 10) > 0;
  if (!e.defused) e.obj.userData.digits.material.color.setHex(Math.sin(t * 2) > 0 ? 0xff2020 : 0xaa1010);
}
const easeOut = k => 1 - Math.pow(1 - k, 3);
