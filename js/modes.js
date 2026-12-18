// 게임 모드: 튜토리얼 · 스토리 · 대전
import * as THREE from 'three';
import { WEAPONS, CHAPTERS, ENEMY, TEAM_SIZES } from './data.js';
import { AR, heading, recenter, vibrate, v2s } from './ar.js';
import { W, rayFromCam, raycast, floorHit, fxTracer, fxImpact, throwGrenade, clearFx, FLOOR } from './scene.js';
import { Gun } from './gun.js';
import { ents, spawn, spawnBomb, clearEnts, alive, damage, explodeAt, updateEnts, setEnemyHooks } from './enemies.js';
import * as A from './audio.js';
import * as HUD from './hud.js';
import { Det, personAtCrosshair, identify, tickDetector } from './detector.js';
import { Net, send, toHost, sendTo } from './net.js';
import { realHit } from './xr.js';

export const G = {
  mode: null, running: false, paused: false, t: 0, hp: 100, maxHp: 100, armor: 0, lastHurt: -99,
  kills: 0, deaths: 0, shots: 0, hits: 0, heads: 0, xp: 0, dead: false, god: false,
  camYaw: 0, settings: {}, app: null,
};
let M = null; // 현재 모드 객체

export function initModes(app) {
  G.app = app;
  Gun.onFire = (w, spread, n) => M?.fire?.(w, spread, n);
  setEnemyHooks(playerHit, (e, zone) => M?.onKill?.(e, zone));
  A.setSayHandler((t, who) => HUD.comms(t, who));
}

function resetPlayer() {
  G.hp = G.maxHp = 100; G.armor = 0; G.lastHurt = -99; G.dead = false;
  G.kills = G.deaths = G.shots = G.hits = G.heads = 0; G.xp = 0; G.t = 0;
}
export function startMode(mode, arg) {
  stopMode();
  resetPlayer();
  G.mode = mode; G.running = true; G.paused = false;
  clearEnts(); clearFx();
  HUD.tut(''); HUD.objective(''); HUD.scoreBar(''); HUD.progress(null); HUD.centerMsg('', '', 1);
  document.getElementById('btnAct').classList.add('hidden');
  document.getElementById('btnNade').classList.toggle('hidden', mode === 'versus');
  document.getElementById('radar').classList.toggle('hidden', mode === 'versus');
  document.getElementById('deathScreen').classList.add('hidden');
  recenter();
  M = mode === 'tutorial' ? Tutorial() : mode === 'story' ? Story(arg) : Versus(arg);
  M.start?.();
}
export function stopMode() {
  G.running = false; M?.stop?.(); M = null;
  clearEnts(); clearFx(); Gun.trigger(false); Gun.setAds(false);
  document.getElementById('game').classList.remove('scoped');
  HUD.clearComms();
}

// 매 프레임
export function updateMode(dt, t) {
  if (!G.running || G.paused) return;
  G.t += dt;
  G.camYaw = heading(W.cam);
  // 체력 자동 회복 (CoD 방식) — 대전 제외
  if (G.mode !== 'versus' && !G.dead && G.t - G.lastHurt > 4 && G.hp < G.maxHp) G.hp = Math.min(G.maxHp, G.hp + 22 * dt);
  if (G.hp < 30 && !G.dead) A.heartbeat();
  M?.update?.(dt, t);
  if (G.mode !== 'versus' || ents.length) updateEnts(dt, t, { camYaw: G.camYaw, diff: M?.diff ?? 1, suppressed });
  // 자동 사격
  if (G.settings.auto && !G.dead) M?.autoAim?.();
  HUD.setHp(G.hp, G.maxHp, G.armor);
  HUD.setAmmo(Gun);
  drawOverlay();
}

function camYawTo(p) { return Math.atan2(-(p.x - W.cam.position.x), -(p.z - W.cam.position.z)); }
function relAngle(p) { let a = camYawTo(p) - G.camYaw; while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
const lastFire = { t: -9 };
function suppressed(e) {
  if (G.t - lastFire.t > 0.6) return false;
  return Math.abs(relAngle(e.obj.position)) < 0.2;
}

// 플레이어 피격 (가상 적)
function playerHit(dmg, fromPos, e) {
  if (G.dead || !G.running) return;
  if (G.mode === 'versus') { M?.botHitMe?.(dmg, fromPos, e); return; }
  G.hp -= dmg; G.lastHurt = G.t;
  HUD.damageDir(relAngle(fromPos));
  A.hurt(); if (G.settings.vib) vibrate(60);
  if (M?.onHurt) M.onHurt(dmg);
  if (G.hp <= 0) {
    if (G.god) { G.hp = 10; return; }
    G.hp = 0; G.dead = true; M?.onDeath?.(e);
  }
}

// ── 공통 PvE 사격 판정 ──
let tracerN = 0;
function muzzleWorld() { return W.cam.position.clone().add(new THREE.Vector3(0.12, -0.12, -0.6).applyQuaternion(W.cam.quaternion)); }
function pveTargets() { return ents.filter(e => !e.dead && !e.bomb).map(e => e.obj); }
function pveFire(w, spread, n) {
  G.shots++; lastFire.t = G.t;
  const mz = muzzleWorld();
  let hitAny = false, killAny = false, headAny = false;
  for (let i = 0; i < n; i++) {
    const { origin, dir } = rayFromCam(spread);
    let h = raycast(pveTargets(), origin, dir, 300);
    const rh = realHit(origin, dir); // 실제 벽·가구에 막히는지
    if (h && rh && rh.dist < h.dist - 0.25) h = null;
    let end;
    if (h) {
      const fall = h.dist > w.range ? Math.max(0.45, 1 - (h.dist - w.range) / (w.range * 1.5)) : 1;
      const r = damage(h.ent, w.dmg * fall, h.zone, h.point, w);
      end = h.point;
      if (r) { hitAny = true; if (r.zone === 'head' || r.zone === 'weak') headAny = true; if (r.kill) killAny = true; M?.onDamage?.(h.ent, r); }
    } else {
      const f = rh ? rh.point : floorHit(origin, dir);
      end = f || origin.clone().addScaledVector(dir, 120);
      if (f && i < 3) fxImpact(f, 'dust');
    }
    if ((n > 1 && i < 2) || (n === 1 && (tracerN++ % 3 === 0 || w.model === 'sniper'))) fxTracer(mz, end);
  }
  if (hitAny) { G.hits++; if (headAny) G.heads++; HUD.hitmarker(headAny, killAny); A.hitTick(headAny, killAny); }
}
function pveAutoAim() {
  if (Gun.trig) { if (!autoHeld) return; }
  const { origin, dir } = rayFromCam(0);
  const h = raycast(pveTargets(), origin, dir, 120);
  const want = !!(h && h.ent.type !== 'bomb');
  if (want && !Gun.trig) { autoHeld = true; Gun.trigger(true); }
  else if (!want && autoHeld) { autoHeld = false; Gun.trigger(false); }
}
let autoHeld = false;
function pveNade() {
  if (Gun.nades <= 0 || G.dead) return;
  Gun.nades--; A.pinPull();
  setTimeout(() => throwGrenade(pos => {
    A.explosion(pos.distanceTo(W.cam.position));
    vibrate(120);
    const res = explodeAt(pos, 6.5, 140, { name: '수류탄', head: 1 });
    if (res.length) { HUD.hitmarker(false, res.some(r => r.kill)); A.hitTick(false, res.some(r => r.kill)); }
    if (pos.distanceTo(W.cam.position) < 4) playerHit(30, pos);
  }), 250);
}
export function nade() { M?.nade?.(); }

// 화면 오버레이: 화면 밖 적 화살표, 적 체력바, 대전 박스
const v3 = new THREE.Vector3();
function drawOverlay() {
  HUD.clearFx();
  if (G.mode === 'versus') { M?.draw?.(); return; }
  const blips = [];
  for (const e of ents) {
    if (e.dead) continue;
    const p = e.obj.position, d = Math.hypot(p.x - W.cam.position.x, p.z - W.cam.position.z);
    if (e.bomb) { if (!e.defused) blips.push({ yaw: camYawTo(p), dist: d, color: '#ffd34d', shape: 'sq' }); }
    else if (e.type !== 'dummy' || M?.showDummies) blips.push({ yaw: camYawTo(p), dist: d, color: e.type === 'dummy' ? '#ffd34d' : '#ff4646', big: e.type === 'heavy' });
    // 화면 투영
    v3.copy(p); v3.y += e.def?.fly ? 0.3 : e.bomb ? 0.6 : (e.type === 'heavy' ? 2.4 : 2.0);
    v3.project(W.cam);
    const on = v3.z < 1 && Math.abs(v3.x) < 1 && Math.abs(v3.y) < 1;
    if (!on) { if (!e.bomb || !e.defused) HUD.edgeArrow(relAngle(p), e.bomb ? '#ffd34d' : '#ff4646'); }
    else {
      const sx = (v3.x + 1) / 2 * innerWidth, sy = (1 - v3.y) / 2 * innerHeight;
      if (e.bomb) HUD.worldLabel(sx, sy - 6, e.defused ? '해체 완료' : `폭탄 ${Math.round(d)}m`, e.defused ? '#3ce08a' : '#ffd34d');
      else if (e.hp < e.max && e.type !== 'heavy') HUD.hpBar(sx, sy, e.hp / e.max);
      if (e.label) HUD.worldLabel(sx, sy - 10, e.label, '#ff8a5c');
    }
  }
  HUD.radar(G.camYaw, blips, M?.radarRange ?? 30);
  // 조준선 상태
  const { origin, dir } = rayFromCam(0);
  const h = raycast(pveTargets(), origin, dir, 150);
  const sp = Gun.currentSpread() * innerHeight / (W.cam.fov || 50);
  HUD.setCross(sp, h ? 'enemy' : '');
}

function finish(win, extra = {}) {
  if (!G.running) return;
  G.running = false; Gun.trigger(false);
  const acc = G.shots ? Math.round(G.hits / G.shots * 100) : 0;
  setTimeout(() => G.app.result({ win, mode: G.mode, kills: G.kills, deaths: G.deaths, acc, heads: G.heads, xp: G.xp, time: G.t, ...extra }), 1600);
}

// ════════════════════ 튜토리얼 ════════════════════
function Tutorial() {
  let step = -1, st = {}, stepT = 0;
  const steps = [
    { txt: '<b>주변을 둘러보세요.</b> 폰을 들고 몸을 좌우로 돌리면 시야가 따라 움직입니다.', say: '레이븐 원, 훈련을 시작한다. 폰을 들고 주변을 둘러봐라.',
      init() { st.prev = G.camYaw; st.acc = 0; },
      check() { let d = G.camYaw - st.prev; if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; st.acc += Math.abs(d); st.prev = G.camYaw; return st.acc > 2.4; } },
    { txt: '정면에 <b>표적</b>이 나타났습니다. 화면 중앙 조준점을 표적에 맞추세요.', say: '전방에 표적. 조준점을 맞춰라.',
      init() { st.e = spawn('dummy', { yaw: G.camYaw, dist: 7, motion: 'pop' }); st.aim = 0; },
      check(dt) { if (st.e.dead) return true; const { origin, dir } = rayFromCam(0); const h = raycast([st.e.obj], origin, dir); st.aim = h ? st.aim + dt : 0; return st.aim > 0.6; } },
    { txt: '오른쪽 <b>사격 버튼</b>(빨간 원)을 눌러 표적을 쓰러뜨리세요. 왼쪽 버튼으로도 쏠 수 있습니다.', say: '사격 버튼을 눌러 표적을 제압하라.',
      init() { if (st.prevE?.dead) st.e = spawn('dummy', { yaw: G.camYaw, dist: 7, motion: 'pop' }); },
      check() { return st.e.dead; } },
    { txt: '멀리 있는 표적입니다. <b>조준</b> 버튼으로 정조준하면 확대되고 탄이 모입니다. <b>머리</b>를 맞히면 추가 피해!', say: '원거리 표적. 정조준 후 머리를 노려라.',
      init() { st.e = spawn('dummy', { yaw: G.camYaw + 0.3, dist: 22, motion: 'slide', rail: 1.8 }); },
      check() { return st.e.dead; } },
    { txt: '<b>R</b> 버튼으로 재장전하세요. 탄창이 비면 자동으로 재장전됩니다.', say: '재장전하라.',
      init() { Gun.s.mag = Math.min(Gun.s.mag, 5); st.r = false; },
      check() { if (Gun.reloading) st.r = true; return st.r && !Gun.reloading; } },
    { txt: '<b>⇄</b> 버튼으로 보조무기(권총)로 바꾼 뒤 표적을 맞히세요.', say: '보조무기로 교체 후 사격.',
      init() { st.e = spawn('dummy', { yaw: G.camYaw - 0.35, dist: 8, motion: 'pop' }); },
      check() {
        if (st.e.dead && !st.ok) { if (Gun.cur === 1) st.ok = true; else { HUD.toast('권총으로 맞혀야 합니다'); st.e = spawn('dummy', { yaw: G.camYaw - 0.35, dist: 8, motion: 'pop' }); } }
        return !!st.ok;
      } },
    { txt: '다시 <b>⇄</b>로 주무기를 꺼내세요. 오른쪽 아래 탄약 표시를 탭하면 <b>사격 모드</b>(연사/단발)가 바뀝니다.', say: '주무기로 복귀.',
      check() { return Gun.cur === 0; } },
    { txt: '표적 세 개가 모여 있습니다. <b>G</b> 버튼으로 수류탄을 던지세요. (조준점 방향으로 포물선)', say: '수류탄 투척.',
      init() { Gun.nades = Math.max(Gun.nades, 1); st.g = [0, 1, 2].map(i => spawn('dummy', { yaw: G.camYaw + (i - 1) * 0.12, dist: 9 + i * 0.3, motion: 'pop' })); },
      check() { if (Gun.nades === 0 && !st.g.every(e => e.dead) && !st.re) { st.re = setTimeout(() => { Gun.nades = 1; st.re = 0; }, 3500); } return st.g.every(e => e.dead); } },
    { txt: '<b>뒤쪽</b>에 표적이 있습니다! 왼쪽 위 <b>레이더</b>와 화면 가장자리 화살표를 보고 찾아 제거하세요.', say: '후방에 표적. 레이더를 확인하라.',
      init() { M.showDummies = true; st.e = spawn('dummy', { yaw: G.camYaw + Math.PI, dist: 8, motion: 'pop' }); },
      check() { return st.e.dead; } },
    { txt: '<b>실전 훈련.</b> 훈련병 3명이 공격해 옵니다. 빨간 화살표가 피격 방향입니다. 체력은 잠시 피하면 회복됩니다.', say: '실전 훈련 개시. 적 세 명을 제거하라.',
      init() { G.god = true; st.e = [spawn('trainee', { yaw: G.camYaw, dist: 12 }), spawn('trainee', { yaw: G.camYaw + 1.2, dist: 11 }), spawn('trainee', { yaw: G.camYaw - 1.4, dist: 13 })]; },
      check() { return st.e.every(e => e.dead); } },
  ];
  function next() {
    step++; stepT = 0;
    if (step >= steps.length) {
      HUD.tut(''); HUD.centerMsg('훈련 완료', '이제 실전이다, 레이븐 1', 0); A.say('훈련 종료. 수고했다, 레이븐 1.', '교관');
      G.xp += 300; finish(true, { title: '훈련 완료', tutorial: true });
      return;
    }
    const s = steps[step]; st = { prevE: st.e, e: st.e };
    HUD.tut(`<small>${step + 1}/${steps.length}</small> ${s.txt}`);
    A.say(s.say, '교관');
    s.init?.();
  }
  return {
    radarRange: 30,
    start() {
      const lo = G.app.loadout();
      Gun.setup([lo[0], lo[1]], { infinite: true, nades: 2 });
      HUD.objective('<b>기본 훈련</b>'); HUD.scoreBar('');
      setTimeout(next, 800);
    },
    update(dt) {
      if (step < 0 || step >= steps.length) return;
      stepT += dt;
      HUD.timer(G.t);
      if (steps[step].check(dt)) { if (stepT > 0.3) { A.beep(1600, 0.1, 0.12); HUD.toast('완료!'); setTimeout(next, 900); step += 0; stepT = -999; } }
    },
    fire: pveFire, autoAim: pveAutoAim, nade: pveNade,
    onKill(e, zone) { G.kills++; if (e.type !== 'dummy') HUD.killfeed('나', Gun.w.name, '훈련병', 'a', 'b', zone === 'head'); },
    onDeath() {},
    stop() { G.god = false; },
  };
}

// ════════════════════ 스토리 ════════════════════
function Story(chId) {
  const ch = CHAPTERS.find(c => c.id === chId) || CHAPTERS[0];
  const goal = ch.goal;
  let wave = -1, queue = [], spawnT = 0, bombs = [], defused = 0, boss = null, firstWave = true, holding = false;
  const timeLimit = goal.time || 0;
  function nextWave() {
    wave++;
    const w = ch.waves[wave % ch.waves.length];
    if (wave > 0) {
      HUD.centerMsg(`웨이브 ${wave + 1}`, '', 1500); A.radio();
      const w2 = ch.waves[wave % ch.waves.length], fly = (w2.drone || 0) + (w2.kamikaze || 0);
      const lines = fly ? ['드론 신호 다수 포착. 상공을 경계하라.', '공중 위협 접근 중. 자폭 드론은 우선 격추하라.']
        : w2.marksman ? ['저격수 레이저 확인. 붉은 선이 보이면 즉시 제압하라.']
        : w2.rusher ? ['근접 돌격조 접근. 거리를 유지하라.']
        : ['적 증원 병력 미라지 해제 중. 레이븐 1, 대비하라.', '다음 병력 진입. 엄폐 후 사격하라.', '오버로드다. 적 신호 증가. 계속 압박하라.'];
      A.say(lines[Math.floor(Math.random() * lines.length)]);
    }
    for (const [type, n] of Object.entries(w)) for (let i = 0; i < n; i++) queue.push(type);
    queue.sort(() => Math.random() - 0.5);
  }
  function objText() {
    const parts = [];
    if (goal.kills) parts.push(`적 제거 <b>${Math.min(G.kills, goal.kills)}/${goal.kills}</b>`);
    if (goal.survive) parts.push(`생존 <b>${Math.max(0, Math.ceil(goal.survive - G.t))}초</b>`);
    if (goal.bombs) parts.push(`폭탄 해체 <b>${defused}/${goal.bombs}</b>`);
    if (goal.boss) parts.push(boss ? `바실리스크 <b>${Math.max(0, Math.ceil(boss.hp / boss.max * 100))}%</b>` : '호위병 정리');
    HUD.objective(`<b>${ch.title}</b><br>` + parts.join('<br>'));
  }
  function check() {
    let ok = true;
    if (goal.kills && G.kills < goal.kills) ok = false;
    if (goal.survive && G.t < goal.survive) ok = false;
    if (goal.bombs && defused < goal.bombs) ok = false;
    if (goal.boss && !(boss && boss.dead)) ok = false;
    if (ok) {
      HUD.centerMsg('작전 성공', ch.title, 0); A.say('작전 성공. 훌륭했다, 레이븐 1. 귀환하라.');
      G.xp += 500 + ch.id * 150;
      for (const e of alive()) damage(e, 9999, 'body');
      finish(true, { chapter: ch.id, title: '작전 성공' });
    }
  }
  return {
    diff: 1, radarRange: ch.far ? 50 : 30,
    start() {
      const lo = G.app.loadout();
      Gun.setup([lo[0], lo[1]], { nades: 3 });
      Gun.slots.forEach(s => { s.res = s.w.reserve * 2; });
      HUD.centerMsg(`작전 ${String(ch.id).padStart(2, '0')}`, ch.title, 2500);
      A.say(ch.obj[0]);
      if (goal.bombs) {
        const y0 = G.camYaw;
        bombs = [0, 2.1, -2.1].map(o => spawnBomb(y0 + o, 4 + Math.random() * 2));
      }
      setTimeout(() => nextWave(), 2500);
      objText();
    },
    update(dt, t) {
      if (!G.running) return;
      // 스폰
      spawnT -= dt;
      if (queue.length && spawnT <= 0) {
        const type = queue.shift();
        const y = firstWave ? G.camYaw + (Math.random() - 0.5) * 1.6 : Math.random() * Math.PI * 2;
        const e = spawn(type, { yaw: y, far: ch.far && type !== 'drone' && type !== 'kamikaze' });
        if (type === 'heavy') { boss = e; e.label = '바실리스크'; HUD.centerMsg('바실리스크 출현', '헬멧 바이저를 노려라', 2500); A.say('바실리스크 출현. 헬멧 바이저를 노려라.'); }
        spawnT = 0.7 + Math.random() * 0.8;
        if (!queue.length) firstWave = false;
      }
      const need = goal.boss ? 0 : 1;
      if (!queue.length && wave >= 0 && alive().length <= need) {
        const more = (goal.kills && G.kills < goal.kills) || goal.survive || goal.bombs || (goal.boss && !(boss && boss.dead));
        if (more) nextWave();
      }
      // 폭탄 해체
      if (goal.bombs) {
        const { origin, dir } = rayFromCam(0);
        const h = raycast(bombs.filter(b => !b.defused).map(b => b.obj), origin, dir, 15);
        const btn = document.getElementById('btnAct');
        btn.classList.toggle('hidden', !h);
        holding = G.app.actHeld && h;
        if (holding) {
          const b = h.ent; b.progress += dt / 4;
          HUD.progress(Math.min(1, b.progress), '해체 중');
          if (Math.floor(b.progress * 8) !== Math.floor((b.progress - dt / 4) * 8)) A.beep(900 + b.progress * 900, 0.05, 0.08);
          if (b.progress >= 1) {
            b.defused = true; defused++; b.obj.userData.led.material = new THREE.MeshBasicMaterial({ color: 0x40ff80 });
            A.beep(1800, 0.25, 0.15); HUD.centerMsg('폭탄 해체', `${defused}/${goal.bombs}`, 1500); A.say(`폭탄 해체. ${goal.bombs - defused === 0 ? '모두 해체 완료.' : '남은 폭탄 ' + (goal.bombs - defused) + '개.'}`);
            G.xp += 200; HUD.progress(null);
          }
        } else HUD.progress(null);
      }
      if (timeLimit) {
        HUD.timer(timeLimit - G.t);
        if (G.t > timeLimit) { HUD.centerMsg('작전 실패', '시간 초과', 0); if (goal.bombs) { A.explosion(5); } finish(false, { chapter: ch.id, title: '작전 실패', reason: '시간 초과' }); return; }
      } else HUD.timer(goal.survive ? goal.survive - G.t : G.t);
      objText(); check();
      if (boss && !boss.dead) HUD.scoreBar(`<div class="s sb" style="min-width:220px;font-size:14px">바실리스크 ${'█'.repeat(Math.ceil(boss.hp / boss.max * 12))}</div>`);
      else HUD.scoreBar('');
    },
    onHurt() { if (holding) HUD.toast('해체 방해받음!'); },
    fire: pveFire, autoAim: pveAutoAim, nade: pveNade,
    onKill(e, zone) {
      G.kills++; G.xp += zone === 'head' ? 150 : 100;
      const nm = { grunt: '흑사단 보병', rusher: '흑사단 돌격병', marksman: '흑사단 저격수', drone: '공격 드론', kamikaze: '자폭 드론', heavy: '바실리스크' }[e.type] || '적';
      HUD.killfeed('레이븐 1', Gun.w.name, nm, 'a', 'b', zone === 'head');
      HUD.toast(zone === 'head' ? '헤드샷 +150' : '+100');
      if (e.type === 'heavy') { HUD.centerMsg('바실리스크 처치', '', 2500); A.explosion(e.obj.position.distanceTo(W.cam.position)); }
    },
    onDeath() {
      HUD.centerMsg('작전 실패', '레이븐 1 전사', 0); A.say('레이븐 1 응답하라! 레이븐 1!');
      document.getElementById('deathScreen').classList.remove('hidden');
      document.getElementById('deathBy').textContent = '작전 실패'; document.getElementById('respawnIn').textContent = '';
      finish(false, { chapter: ch.id, title: '작전 실패', reason: '전사' });
    },
  };
}

// ════════════════════ 대전 ════════════════════
// 방장이 판정: 사격자는 조준선 아래 사람을 AI로 인식 → 옷 색상 서명으로 누구인지 식별 → 방장에게 명중 보고
function Versus(cfg) {
  const ffa = cfg.size === 'ffa';
  const mode = ffa ? 'ffa' : cfg.mode;
  const P = {}; // id -> {name, team, hp, alive, kills, deaths, sig}
  for (const p of cfg.players) P[p.id] = { ...p, hp: 100, alive: true, kills: 0, deaths: 0 };
  const myId = Net.myId, mine = () => P[myId];
  let score = { A: 0, B: 0 }, round = 1, roundWins = { A: 0, B: 0 }, ended = false, respawnT = 0, idT = 0, aimInfo = null;
  const tLimit = mode === 'elim' ? 150 : 480;
  let roundStart = 0;
  const teamColor = t => t === 'A' ? '#3aa0ff' : '#ff4646';
  const isEnemy = (id) => id !== myId && (ffa || P[id].team !== mine().team);
  // ── AI 봇: 각 기기에서 적 팀 봇만 가상 병사로 나타남. 체력·킬 판정은 방장 ──
  const bots = {}; // id -> 로컬 엔티티
  const humans = Object.values(P).some(p => !p.bot && p.id !== myId);
  const botEntList = () => Object.values(bots).filter(e => e && !e.dead);
  function spawnBot(id) {
    if (!P[id]?.bot || !isEnemy(id)) return;
    const old = bots[id];
    if (old && !old.dead) { old.hp = old.max; return; }
    const e = spawn('grunt', { dist: 9 + Math.random() * 7 });
    e.botId = id; e.label = P[id].name; e.hp = e.max = 100; e.def = { ...e.def, acc: 0.17, dmg: 8 };
    bots[id] = e;
  }

  function scoreHtml() {
    if (ffa) {
      const top = Object.values(P).sort((a, b) => b.kills - a.kills).slice(0, 3);
      return top.map(p => `<div class="s" style="font-size:15px">${esc(p.name)} ${p.kills}</div>`).join('');
    }
    const a = mode === 'elim' ? roundWins.A : score.A, b = mode === 'elim' ? roundWins.B : score.B;
    const aliveA = Object.values(P).filter(p => p.team === 'A' && p.alive).length, aliveB = Object.values(P).filter(p => p.team === 'B' && p.alive).length;
    return `<div class="s sa">${a}</div><div class="s" style="font-size:13px;min-width:0">${mode === 'elim' ? 'R' + round : '목표 ' + cfg.goal}<br>${aliveA} vs ${aliveB}</div><div class="s sb">${b}</div>`;
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ── 방장 판정 로직 ──
  function hostHit(msg, from) {
    if (ended || !P[from] || !P[msg.target]) return;
    const s = P[from], v = P[msg.target];
    if (!s.alive || !v.alive) return;
    if (!ffa && s.team === v.team) return;
    const dmg = Math.max(1, Math.min(300, msg.dmg | 0));
    v.hp -= dmg;
    send({ t: 'dmg', target: msg.target, from, dmg, zone: msg.zone, hp: v.hp });
    if (v.hp <= 0) {
      v.alive = false; v.deaths++; s.kills++;
      if (!ffa) score[s.team]++;
      send({ t: 'kill', target: msg.target, from, weapon: msg.weapon, head: msg.zone === 'head', score, kills: s.kills });
      if (mode === 'elim') {
        const left = Object.values(P).filter(p => p.team === v.team && p.alive).length;
        if (left === 0) {
          roundWins[s.team]++;
          const need = Math.floor(cfg.goal / 2) + 1;
          send({ t: 'round', winner: s.team, roundWins, round });
          if (roundWins[s.team] >= need) setTimeout(() => hostEnd(s.team), 2500);
          else setTimeout(() => { round++; send({ t: 'roundStart', round }); }, 4500);
        }
      } else {
        setTimeout(() => { if (!ended) send({ t: 'respawn', id: msg.target }); }, 5000);
        if (ffa && s.kills >= cfg.goal) setTimeout(() => hostEnd(from), 1500);
        else if (!ffa && score[s.team] >= cfg.goal) setTimeout(() => hostEnd(s.team), 1500);
      }
    }
  }
  function hostEnd(winner) {
    if (ended) return;
    send({ t: 'end', winner, stats: Object.fromEntries(Object.entries(P).map(([k, p]) => [k, { kills: p.kills, deaths: p.deaths }])), score, roundWins });
  }

  // ── 모든 클라이언트 공통 이벤트 ──
  function onDmg(m) {
    const v = P[m.target]; if (!v) return;
    v.hp = m.hp;
    const be = bots[m.target]; if (be && !be.dead) { be.hp = Math.max(1, m.hp); be.hitFlash = 0.12; }
    if (m.target === myId) {
      G.hp = Math.max(0, m.hp); G.lastHurt = G.t;
      A.hurt(); if (G.settings.vib) vibrate(90);
      HUD.toast(`피격: ${P[m.from]?.name || '?'} (-${m.dmg})`);
      document.getElementById('dmgVignette').style.opacity = 0.75; setTimeout(() => document.getElementById('dmgVignette').style.opacity = 0, 180);
    }
    if (m.from === myId) { const k = m.hp <= 0; HUD.hitmarker(m.zone === 'head', k); A.hitTick(m.zone === 'head', k); G.hits++; if (m.zone === 'head') G.heads++; }
  }
  function onKill(m) {
    const v = P[m.target], s = P[m.from]; if (!v || !s) return;
    v.alive = false; v.hp = 0; s.kills = m.kills; v.deaths = (v.deaths || 0) + (m.target === myId ? 0 : 1);
    const be = bots[m.target]; if (be && !be.dead) damage(be, 1e6, m.head ? 'head' : 'body', null, null);
    if (m.score) score = m.score;
    HUD.killfeed(s.name, m.weapon, v.name, ffa ? (m.from === myId ? 'a' : 'b') : s.team.toLowerCase(), ffa ? (m.target === myId ? 'a' : 'b') : v.team.toLowerCase(), m.head);
    if (m.from === myId) { G.kills++; G.xp += m.head ? 150 : 100; HUD.centerMsg(m.head ? '헤드샷!' : '처치', v.name, 1400); }
    if (m.target === myId) {
      G.dead = true; G.deaths++; v.deaths = G.deaths;
      Gun.trigger(false); Gun.enabled = false;
      document.getElementById('deathScreen').classList.remove('hidden');
      document.getElementById('deathBy').textContent = `${s.name}에게 당했습니다`;
      respawnT = mode === 'elim' ? 0 : 5;
      A.say('쓰러졌다!');
    }
  }
  function revive(id) {
    const p = P[id]; if (!p) return; p.alive = true; p.hp = 100;
    if (p.bot) spawnBot(id);
    if (id === myId) {
      G.dead = false; G.hp = 100; Gun.enabled = true; Gun.refill();
      document.getElementById('deathScreen').classList.add('hidden');
      HUD.centerMsg('재투입', '', 1000);
    }
  }
  const handlers = {
    dmg: onDmg, kill: onKill,
    respawn: m => revive(m.id),
    round: m => { roundWins = m.roundWins; HUD.centerMsg(`${m.winner === 'A' ? '알파' : '브라보'} 팀 라운드 승리`, `${m.roundWins.A} : ${m.roundWins.B}`, 3500); A.say(m.winner === mine().team ? '라운드 승리.' : '라운드 패배.'); },
    roundStart: m => { round = m.round; roundStart = G.t; for (const id in P) revive(id); HUD.centerMsg(`라운드 ${m.round}`, '전투 개시', 2000); A.beep(1200, 0.2, 0.15); },
    end: m => {
      ended = true;
      for (const [id, s] of Object.entries(m.stats)) if (P[id]) { P[id].kills = s.kills; P[id].deaths = s.deaths; }
      const win = ffa ? m.winner === myId : m.winner === mine().team;
      HUD.centerMsg(win ? '승리' : '패배', '', 0); A.say(win ? '임무 완수. 승리했다.' : '패배했다.');
      G.xp += win ? 600 : 200;
      const table = Object.values(P).sort((a, b) => b.kills - a.kills);
      finish(win, { title: win ? '승리' : '패배', versus: true, table, ffa, score: m.score, roundWins: m.roundWins, mode });
    },
    left: m => { if (P[m.id]) { HUD.toast(`${P[m.id].name} 퇴장`); P[m.id].alive = false; P[m.id].left = true; } },
    hostlost: () => { if (!ended) { HUD.centerMsg('방장 연결 끊김', '', 0); finish(false, { title: '연결 끊김', versus: true, table: Object.values(P), ffa }); ended = true; } },
  };

  return {
    start() {
      for (const [k, f] of Object.entries(handlers)) Net.on(k, f);
      if (Net.isHost) Net.on('host:hit', hostHit);
      if (Net.isHost) Net.on('host:bothit', (m, from) => { if (P[m.bot]?.bot) hostHit({ target: from, dmg: Math.min(40, m.dmg | 0), zone: 'body', weapon: 'AI 소총' }, m.bot); });
      for (const id in P) if (P[id].bot) spawnBot(id);
      if (Object.values(P).some(p => p.bot && isEnemy(p.id))) setTimeout(() => A.say('적 AI 병력 확인. 가상 병사로 표시된다.'), 2500);
      Net.inGame = true;
      const lo = G.app.loadout();
      Gun.setup([lo[0], lo[1]], { nades: 0 });
      Gun.enabled = true;
      HUD.objective(ffa ? `<b>개인전</b> · ${cfg.goal}킬 선취` : `<b>${mode === 'elim' ? '섬멸전' : '팀 데스매치'}</b> · ${mine().team === 'A' ? '<span style="color:#3aa0ff">알파</span>' : '<span style="color:#ff4646">브라보</span>'} 팀`);
      HUD.centerMsg('전투 개시', ffa ? '모두가 적이다' : '적 팀을 섬멸하라', 2200);
      A.say('전투 개시.'); A.beep(1200, 0.25, 0.15);
      if (humans && !Det.model) HUD.toast('사람 인식 엔진 로딩 중…', 3000);
      roundStart = 0;
    },
    stop() { for (const k of Object.keys(handlers)) delete Net.handlers[k]; delete Net.handlers['host:hit']; delete Net.handlers['host:bothit']; Net.inGame = false; },
    botHitMe(dmg, fromPos, e) {
      if (G.dead || ended || !e?.botId || !P[e.botId]?.alive) return;
      HUD.damageDir(relAngle(fromPos));
      toHost({ t: 'bothit', bot: e.botId, dmg });
    },
    update(dt, t) {
      if (humans) tickDetector(t);
      if (respawnT > 0) { respawnT -= dt; document.getElementById('respawnIn').textContent = `재투입까지 ${Math.ceil(respawnT)}초`; }
      else if (G.dead && mode === 'elim') document.getElementById('respawnIn').textContent = '다음 라운드를 기다리는 중…';
      HUD.timer((mode === 'elim' ? tLimit - (G.t - roundStart) : tLimit - G.t));
      if (Net.isHost && !ended && G.t > tLimit && mode !== 'elim') {
        if (ffa) { const top = Object.entries(P).sort((a, b) => b[1].kills - a[1].kills)[0]; hostEnd(top[0]); }
        else hostEnd(score.A >= score.B ? 'A' : 'B');
      }
      if (Net.isHost && !ended && mode === 'elim' && G.t - roundStart > tLimit && !this._timeout) {
        // 라운드 시간 종료: 생존자 많은 팀 승
        this._timeout = true;
        const a = Object.values(P).filter(p => p.team === 'A' && p.alive).length, b = Object.values(P).filter(p => p.team === 'B' && p.alive).length;
        const w = a >= b ? 'A' : 'B'; roundWins[w]++;
        send({ t: 'round', winner: w, roundWins, round });
        if (roundWins[w] >= Math.floor(cfg.goal / 2) + 1) setTimeout(() => hostEnd(w), 2500);
        else setTimeout(() => { round++; this._timeout = false; send({ t: 'roundStart', round }); }, 4500);
      }
      HUD.scoreBar(scoreHtml());
      // 조준 중인 사람 식별 (주기적)
      idT -= dt;
      if (humans && idT <= 0) {
        idT = 0.25;
        aimInfo = personAtCrosshair(0);
        if (aimInfo) {
          const r = whoIs(aimInfo.p);
          aimInfo.p.who = r?.id; aimInfo.p.whoT = G.t; aimInfo.enemy = r ? isEnemy(r.id) : null;
        }
        // 나머지 박스도 가끔 식별
        for (const p of Det.persons) if (!p.whoT || G.t - p.whoT > 1.5) { const r = whoIs(p); p.who = r?.id; p.whoT = G.t; break; }
      }
    },
    fire(w, spread, n) {
      G.shots++;
      if (G.dead || ended) return;
      const bl = botEntList();
      if (bl.length) {
        const mz = W.cam.position.clone().add(new THREE.Vector3(0.12, -0.12, -0.6).applyQuaternion(W.cam.quaternion));
        const acc = {};
        for (let i = 0; i < n; i++) {
          const { origin, dir } = rayFromCam(spread);
          let h = raycast(bl.map(e => e.obj), origin, dir, 200);
          const rh = realHit(origin, dir); if (h && rh && rh.dist < h.dist - 0.25) { fxImpact(rh.point, 'dust'); h = null; }
          if (h) {
            fxImpact(h.point, 'flesh'); A.impactFlesh(h.dist);
            const mult = h.zone === 'head' ? w.head : h.zone === 'limb' ? 0.75 : 1;
            const fall = h.dist > w.range ? Math.max(0.45, 1 - (h.dist - w.range) / (w.range * 1.5)) : 1;
            const id = h.ent.botId, a = acc[id] || (acc[id] = { dmg: 0, zone: h.zone });
            a.dmg += w.dmg * mult * fall; if (h.zone === 'head') a.zone = 'head';
            h.ent.twist = (Math.random() < 0.5 ? -1 : 1) * 0.35; h.ent.flinch = 0.7; h.ent.stagger = 0.3;
            if (i < 2) fxTracer(mz, h.point);
          }
        }
        const ids = Object.keys(acc);
        if (ids.length) { for (const id of ids) toHost({ t: 'hit', target: id, dmg: Math.round(acc[id].dmg), zone: acc[id].zone, weapon: w.name }); return; }
      }
      if (!humans) return;
      const pxPerDeg = innerHeight / (W.cam.fov || 50);
      let best = null, hits = 0;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, m = Math.sqrt(Math.random()) * spread / 2 * pxPerDeg;
        const r = personAtCrosshair(0, Math.cos(a) * m, Math.sin(a) * m);
        if (r) { hits++; if (!best || (r.zone === 'head' && best.zone !== 'head')) best = r; }
      }
      if (!best) return;
      const target = whoIs(best.p, true);
      if (!target) { HUD.toast('식별 불가 — 상대가 식별 등록을 안 했을 수 있습니다'); return; }
      if (!isEnemy(target.id)) { HUD.toast('아군입니다!'); HUD.setCross(0, 'friend'); return; }
      const mult = best.zone === 'head' ? w.head : best.zone === 'limb' ? 0.75 : 1;
      const fall = best.dist > w.range ? Math.max(0.4, 1 - (best.dist - w.range) / (w.range * 1.5)) : 1;
      const dmg = Math.round(w.dmg * mult * fall * (n > 1 ? hits : 1));
      toHost({ t: 'hit', target: target.id, dmg, zone: best.zone, weapon: w.name });
    },
    autoAim() {
      const { origin, dir } = rayFromCam(0);
      const want = !!(aimInfo && aimInfo.enemy) || !!raycast(botEntList().map(e => e.obj), origin, dir, 120);
      if (want && !Gun.trig) { autoHeld = true; Gun.trigger(true); }
      else if (!want && autoHeld) { autoHeld = false; Gun.trigger(false); }
    },
    draw() {
      for (const p of humans ? Det.persons : []) {
        const pl = p.who ? P[p.who] : null;
        const enemy = pl ? isEnemy(p.who) : true;
        const color = !pl ? '#ffd34d' : ffa ? (enemy ? '#ff4646' : '#3ce08a') : teamColor(pl.team);
        const locked = aimInfo && aimInfo.p === p;
        HUD.personBox(p.box, { color, locked, label: pl ? `${pl.name}${pl.alive ? '' : ' (사망)'}` : '' });
      }
      // AI 봇 표시
      let onBot = false;
      for (const e of botEntList()) {
        const p = e.obj.position; v3.copy(p); v3.y += 2.0; v3.project(W.cam);
        if (!(v3.z < 1 && Math.abs(v3.x) < 1 && Math.abs(v3.y) < 1)) HUD.edgeArrow(relAngle(p), '#ff4646');
        else { const sx = (v3.x + 1) / 2 * innerWidth, sy = (1 - v3.y) / 2 * innerHeight; HUD.hpBar(sx, sy, e.hp / e.max); HUD.worldLabel(sx, sy - 10, e.label, '#ff8a5c'); }
      }
      { const { origin, dir } = rayFromCam(0); onBot = !!raycast(botEntList().map(e => e.obj), origin, dir, 150); }
      const sp = Gun.currentSpread() * innerHeight / (W.cam.fov || 50);
      HUD.setCross(sp, onBot ? 'enemy' : aimInfo ? (aimInfo.enemy === false ? 'friend' : 'enemy') : '');
      if (humans && !Det.model) HUD.worldLabel(innerWidth / 2, innerHeight * 0.7, Det.err ? '사람 인식 실패 — 네트워크 확인 후 재시작' : '사람 인식 엔진 로딩 중…', '#ffd34d');
    },
  };

  // 감지된 사람이 누구인지: 생존한 다른 플레이어 중 옷 색이 가장 닮은 사람
  function whoIs(person, strict) {
    const cands = Object.values(P).filter(p => p.id !== myId && p.alive && !p.left && !p.bot);
    if (!cands.length) return null;
    const enemies = cands.filter(p => isEnemy(p.id));
    // 적이 한 명뿐이고 아군이 없으면 바로 확정
    if (cands.length === 1) return cands[0];
    const withSig = cands.filter(p => p.sig);
    if (!withSig.length) return enemies.length === 1 ? enemies[0] : (strict ? enemies[0] : null);
    const r = identify(person, withSig);
    if (!r.who) return null;
    // 서명 없는 적이 있고 매칭이 약하면 그 적으로 추정
    if (r.score < 0.55) { const ns = enemies.filter(p => !p.sig); if (ns.length === 1) return ns[0]; }
    return r.who;
  }
}
