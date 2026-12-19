// BLACKLINE 퀵 AR — 카메라 + 사람 인식만으로 하는 간단한 슈팅 (혼자 연습 / 1:1 대결)
import * as THREE from 'three';
import { AR, setZoom, v2s, vibrate } from './ar.js';
import { Det, loadDetector, tickDetector, personAtCrosshair } from './detector.js';
import { initMaterials, buildGun, buildArms, TEX } from './models.js';
import * as A from './audio.js';

const $ = id => document.getElementById(id);
const MAG = 17, RELOAD = 1.6, SOLO_TIME = 60, VS_TIME = 180, VS_KILLS = 5;
const DMG = { head: 50, body: 25, limb: 20 }, PTS = { head: 300, body: 100, limb: 70 };

const S = {
  mode: null, running: false, paused: false, t0: 0, dur: 0,
  mag: MAG, reloadEnd: 0, lastShot: 0, aim: false,
  score: 0, hits: 0, shots: 0, heads: 0,
  hp: 100, dead: false, respawnAt: 0, myK: 0, opK: 0,
};

// ── 카메라 ──
const video = $('cam'); AR.video = video;
async function startCam() {
  if (AR.stream) return true;
  try {
    AR.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    video.srcObject = AR.stream; await video.play().catch(() => {});
    return true;
  } catch (e) { $('mMsg').textContent = '카메라를 켤 수 없습니다. 카메라 권한을 허용해 주세요.'; return false; }
}

// ── 1인칭 권총 (three.js, 투명 배경) ──
const r = new THREE.WebGLRenderer({ canvas: $('gl'), alpha: true, antialias: true });
r.setPixelRatio(Math.min(2, devicePixelRatio)); r.outputColorSpace = THREE.SRGBColorSpace;
r.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
scene.add(cam);
scene.add(new THREE.HemisphereLight(0xe8eeff, 0x2a2620, 1.4));
const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(-1, 2, 1.5); scene.add(key);
const rim = new THREE.DirectionalLight(0x9fc4ff, 1.2); rim.position.set(2, 1, -2); scene.add(rim);
const flashL = new THREE.PointLight(0xffb050, 0, 3, 2); flashL.position.set(0.1, -0.05, -0.7); cam.add(flashL);
initMaterials();
const vm = new THREE.Group(); cam.add(vm);
const gun = buildGun('pistol'); vm.add(gun); vm.add(buildArms('pistol'));
const slide = gun.getObjectByName('slide'), magPart = gun.getObjectByName('mag');
const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flash, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false }));
fl.visible = false; fl.scale.set(0.16, 0.16, 1); fl.renderOrder = 10; gun.getObjectByName('muzzle')?.add(fl);
const HIP = new THREE.Vector3(0.12, -0.17, -0.46), ADS = new THREE.Vector3(0, -(gun.userData.sightY || 0.07), -0.4);
let kick = 0, kickRot = 0, adsT = 0, flashT = 0;
function resize() {
  r.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix();
  bx.width = innerWidth * devicePixelRatio; bx.height = innerHeight * devicePixelRatio;
}
const bx = $('boxes'), bg = bx.getContext('2d');
addEventListener('resize', resize);

// ── 탄약 HUD ──
const pips = $('pips'); for (let i = 0; i < MAG; i++) pips.appendChild(document.createElement('i'));
function hudAmmo() {
  $('ammoMag').textContent = S.mag; $('ammoMag').classList.toggle('low', S.mag <= 4); $('ammoMax').textContent = MAG;
  [...pips.children].forEach((p, i) => p.classList.toggle('off', i >= S.mag));
}
function hudHp() {
  $('hpNum').textContent = Math.max(0, S.hp); $('hpFill').style.height = Math.max(0, S.hp) + '%'; $('hpFill').classList.toggle('low', S.hp <= 30);
}
function hudScore() {
  $('qScore').textContent = S.mode === 'solo' ? S.score.toLocaleString() : `나 ${S.myK} : ${S.opK} 상대`;
}
function feed(txt, col = '#fff') { const d = document.createElement('div'); d.textContent = txt; d.style.color = col; $('feed').prepend(d); setTimeout(() => d.remove(), 2500); }
function popAt(x, y, txt, head) { const d = document.createElement('div'); d.className = 'pop' + (head ? ' head' : ''); d.textContent = txt; d.style.left = x + 'px'; d.style.top = y + 'px'; $('hud').appendChild(d); setTimeout(() => d.remove(), 900); }

// ── 사격 ──
const reloading = () => performance.now() / 1000 < S.reloadEnd;
function fire() {
  if (!S.running || S.paused || S.dead) return;
  const t = performance.now() / 1000;
  if (reloading() || t - S.lastShot < 0.14) return;
  if (S.mag <= 0) { A.dryFire(); reload(); return; }
  S.lastShot = t; S.mag--; S.shots++; hudAmmo();
  A.gunshot('pistol'); A.casing(0.35); vibrate(25);
  kick = 0.05; kickRot = 0.18; flashT = 0.05; fl.visible = true; fl.material.rotation = Math.random() * 6; flashL.intensity = 6;
  if (Net.on) Net.send({ t: 'shot' });
  const hit = personAtCrosshair(14 + (S.aim ? 0 : 10));
  if (hit) onHit(hit);
  if (S.mag === 0) setTimeout(reload, 250);
}
function reload() {
  if (reloading() || S.mag === MAG || !S.running) return;
  S.reloadEnd = performance.now() / 1000 + RELOAD; A.reload('pistol', RELOAD);
  setTimeout(() => { if (S.running) { S.mag = MAG; hudAmmo(); } }, RELOAD * 1000);
}
function onHit({ p, zone }) {
  const head = zone === 'head';
  S.hits++; if (head) S.heads++;
  const hx = $('hitX'); hx.className = ''; void hx.offsetWidth; hx.className = 'show' + (head ? ' head' : '');
  const [x, y] = v2s(p.box[0] + p.box[2] / 2, p.box[1] + p.box[3] * (head ? 0.08 : 0.35));
  blood.push({ x: innerWidth / 2 + (Math.random() - 0.5) * 10, y: innerHeight / 2 + (Math.random() - 0.5) * 10, t: 0.5 });
  if (S.mode === 'solo') {
    const pts = PTS[zone] || 100; S.score += pts; hudScore();
    popAt(x, y, '+' + pts, head); A.hitTick(head, false); A.impactFlesh(4);
    if (head) feed('헤드샷!', '#ffcc00');
  } else if (Net.opAlive) {
    const dmg = DMG[zone] || 25; A.hitTick(head, false); A.impactFlesh(4);
    popAt(x, y, '-' + dmg, head);
    Net.send({ t: 'hit', dmg, head });
  }
}

// ── 피격 (대결) ──
function takeHit(dmg, head) {
  if (!S.running || S.dead) return;
  S.hp -= dmg; hudHp(); A.hurt(); vibrate([60, 30, 60]);
  const h = $('hurt'); h.classList.add('on'); setTimeout(() => h.classList.remove('on'), 120);
  if (S.hp <= 0) {
    S.dead = true; S.opK++; hudScore(); Net.send({ t: 'dead', head });
    feed(head ? '헤드샷으로 사망' : '사망', '#ff453a');
    $('dead').classList.remove('hidden'); S.respawnAt = performance.now() + 3000;
    checkEnd();
  }
}

// ── 사람 박스 그리기 ──
const blood = [];
function drawBoxes(dt) {
  const k = devicePixelRatio; bg.setTransform(k, 0, 0, k, 0, 0); bg.clearRect(0, 0, innerWidth, innerHeight);
  const aimed = S.running ? personAtCrosshair(14 + (S.aim ? 0 : 10)) : null;
  $('cross').classList.toggle('on', !!aimed);
  for (const p of Det.persons) {
    const [x0, y0] = v2s(p.box[0], p.box[1]), [x1, y1] = v2s(p.box[0] + p.box[2], p.box[1] + p.box[3]);
    const on = aimed && aimed.p === p, L = Math.min(22, (x1 - x0) * 0.25);
    bg.strokeStyle = on ? '#ff3b30' : 'rgba(255,255,255,.75)'; bg.lineWidth = on ? 3 : 2;
    bg.beginPath();
    for (const [cx, cy, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
      bg.moveTo(cx + sx * L, cy); bg.lineTo(cx, cy); bg.lineTo(cx, cy + sy * L);
    }
    bg.stroke();
    if (S.mode === 'vs' && on) { bg.fillStyle = '#ff3b30'; bg.font = 'bold 13px system-ui'; bg.fillText('상대', x0 + 4, y0 - 6); }
  }
  for (let i = blood.length - 1; i >= 0; i--) {
    const b = blood[i]; b.t -= dt; if (b.t <= 0) { blood.splice(i, 1); continue; }
    bg.fillStyle = `rgba(170,0,0,${b.t * 1.6})`;
    for (let j = 0; j < 7; j++) { const a = j * 0.9 + b.x, d = (0.5 - b.t) * 60 * (0.5 + (j % 3) * 0.3); bg.beginPath(); bg.arc(b.x + Math.cos(a) * d, b.y + Math.sin(a) * d, 4 - j * 0.3, 0, 7); bg.fill(); }
  }
}

// ── 메인 루프 ──
let prev = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  try {
    const dt = Math.min(0.05, (now - prev) / 1000); prev = now; const t = now / 1000;
    tickDetector(t);
    drawBoxes(dt);
    $('detInfo').textContent = Det.model ? `사람 인식 ${Det.persons.length}명` : (Det.err ? '사람 인식 엔진을 불러오지 못했습니다' : '사람 인식 준비 중…');
    // 권총 위치 / 반동 / 재장전 모션
    adsT += ((S.aim ? 1 : 0) - adsT) * Math.min(1, dt * 14);
    kick += -kick * Math.min(1, dt * 16); kickRot += -kickRot * Math.min(1, dt * 11);
    vm.position.lerpVectors(HIP, ADS, adsT);
    vm.position.y += Math.cos(t * 3.2) * 0.002; vm.position.z += kick;
    vm.rotation.set(kickRot, (1 - adsT) * 0.05, (1 - adsT) * 0.03);
    if (reloading()) {
      const k = 1 - (S.reloadEnd - t) / RELOAD, e = Math.sin(Math.min(1, k) * Math.PI);
      vm.rotation.z += e * 0.55; vm.rotation.x += e * 0.25; vm.position.y -= e * 0.06;
      if (magPart) { magPart.position.y = k > 0.15 && k < 0.6 ? -Math.sin((k - 0.15) / 0.45 * Math.PI) * 0.3 : 0; }
    } else if (magPart) magPart.position.y = 0;
    if (slide) slide.position.z = (t - S.lastShot < 0.06 || S.mag === 0) ? 0.03 : 0;
    if (flashT > 0) { flashT -= dt; if (flashT <= 0) { fl.visible = false; flashL.intensity = 0; } }
    vm.visible = S.running;
    r.render(scene, cam);
    if (S.running && !S.paused) {
      const left = Math.max(0, S.dur - (now - S.t0) / 1000);
      $('qTime').textContent = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(Math.floor(left % 60)).padStart(2, '0');
      if (S.dead && now >= S.respawnAt) { S.dead = false; S.hp = 100; hudHp(); $('dead').classList.add('hidden'); S.mag = MAG; hudAmmo(); Net.send({ t: 'alive' }); }
      if (left <= 0) endGame();
    }
  } catch (e) { console.error(e); }
}

// ── 게임 시작 / 종료 ──
function show(id) { for (const p of ['menu', 'wait', 'result', 'pauseP']) $(p).classList.toggle('hidden', p !== id); }
async function countdown() {
  const c = $('count'); c.classList.remove('hidden');
  for (const n of ['3', '2', '1']) { c.textContent = n; A.beep(880, 0.1); await new Promise(r => setTimeout(r, 800)); }
  c.textContent = 'FIGHT!'; A.beep(1400, 0.2); setTimeout(() => c.classList.add('hidden'), 600);
}
async function startGame(mode) {
  if (S.starting) return;
  S.starting = true; const gen = S.gen = (S.gen || 0) + 1;
  Object.assign(S, { mode, running: false, paused: false, mag: MAG, reloadEnd: 0, score: 0, hits: 0, shots: 0, heads: 0, hp: 100, dead: false, myK: 0, opK: 0 });
  show(null); $('hud').classList.remove('hidden'); $('hpWrap').classList.toggle('hidden', mode === 'solo');
  $('dead').classList.add('hidden'); hudAmmo(); hudHp(); hudScore();
  S.dur = mode === 'solo' ? SOLO_TIME : VS_TIME;
  $('qTime').textContent = mode === 'solo' ? '01:00' : '03:00';
  try { await countdown(); } finally { S.starting = false; }
  if (gen !== S.gen) return; // 카운트다운 중 나감
  S.running = true; S.t0 = performance.now();
}
function checkEnd() { if (S.mode === 'vs' && (S.myK >= VS_KILLS || S.opK >= VS_KILLS)) setTimeout(endGame, 600); }
function endGame() {
  if (!S.running) return;
  S.running = false; S.aim = false; setZoom(1); $('qAim').classList.remove('on');
  $('hud').classList.add('hidden'); show('result');
  const acc = S.shots ? Math.round(S.hits / S.shots * 100) : 0;
  if (S.mode === 'solo') {
    const best = +localStorage.getItem('bl-q-best') || 0, nb = S.score > best;
    if (nb) localStorage.setItem('bl-q-best', S.score);
    $('rTitle').textContent = nb ? '신기록!' : '연습 종료'; $('rBig').textContent = S.score.toLocaleString();
    $('rSub').textContent = `명중 ${S.hits} · 헤드샷 ${S.heads} · 명중률 ${acc}% · 최고 ${Math.max(best, S.score).toLocaleString()}`;
  } else {
    $('rTitle').textContent = S.myK > S.opK ? '승리!' : S.myK < S.opK ? '패배' : '무승부';
    $('rBig').textContent = `${S.myK} : ${S.opK}`;
    $('rSub').textContent = `명중 ${S.hits} · 헤드샷 ${S.heads} · 명중률 ${acc}%`;
  }
  $('rAgain').textContent = S.mode === 'solo' ? '다시 하기' : (Net.on ? '재대결' : '메뉴로');
}
function quit() {
  S.gen = (S.gen || 0) + 1; S.running = false; setZoom(1); S.aim = false; $('hud').classList.add('hidden'); $('count').classList.add('hidden');
  Net.close(); show('menu'); refreshBest();
}
function refreshBest() { const b = +localStorage.getItem('bl-q-best') || 0; $('mBest').textContent = b ? '혼자 연습 최고 점수: ' + b.toLocaleString() : ''; }

// ── 1:1 대결 네트워크 (MQTT 중계 서버) ──
const BROKERS = (() => { const o = new URLSearchParams(location.search).get('mqtt'); return o ? [o] : ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt']; })();
const CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const Net = {
  on: false, c: null, base: '', id: Math.random().toString(36).slice(2, 10), host: false, peer: null, last: 0, opAlive: true, beat: null,
  send(m) { if (this.c && this.on) try { this.c.publish(this.base + 'm', JSON.stringify({ ...m, f: this.id }), { qos: 0 }); } catch (e) {} },
  close() {
    clearInterval(this.beat);
    if (this.c) { try { if (this.on) this.send({ t: 'bye' }); if (this.host) this.c.publish(this.base + 'room', '', { retain: true, qos: 1 }); } catch (e) {} const c = this.c; setTimeout(() => c.end(true), 300); }
    Object.assign(this, { on: false, c: null, peer: null, host: false });
  },
};
function connect(url, opts) {
  return new Promise((res, rej) => {
    if (!window.mqtt) return rej(new Error('통신 모듈을 불러오지 못했습니다'));
    const c = window.mqtt.connect(url, { clientId: 'blq_' + Net.id, clean: true, keepalive: 20, reconnectPeriod: 2000, connectTimeout: 7000, ...opts });
    const to = setTimeout(() => { c.end(true); rej(new Error('서버 연결 시간 초과')); }, 8000);
    c.once('connect', () => { clearTimeout(to); res(c); });
    c.once('error', e => { clearTimeout(to); c.end(true); rej(e); });
  });
}
function wire(c) {
  Net.c = c; Net.on = true; Net.last = performance.now();
  c.subscribe(Net.base + 'm', { qos: 0 });
  c.on('message', (topic, buf) => {
    if (topic !== Net.base + 'm') return;
    let m; try { m = JSON.parse(buf.toString()); } catch (e) { return; }
    if (!m || m.f === Net.id) return;
    if (Net.peer && m.f !== Net.peer && m.t !== 'hello') return;
    Net.last = performance.now();
    onNet(m);
  });
  clearInterval(Net.beat);
  Net.beat = setInterval(() => {
    Net.send({ t: 'ping' });
    if (Net.peer && performance.now() - Net.last > 10000) { feed('상대 연결이 끊겼습니다', '#ffcf5a'); $('wMsg').textContent = '상대 연결이 끊겼습니다'; if (S.running) endGame(); Net.peer = null; }
  }, 2000);
}
function onNet(m) {
  switch (m.t) {
    case 'hello':
      if (!Net.host) return;
      if (Net.peer && Net.peer !== m.f) { Net.send({ t: 'full', to: m.f }); return; }
      Net.send({ t: 'welcome', to: m.f });
      if (Net.peer === m.f) return; // 같은 상대의 중복 입장 신호
      Net.peer = m.f;
      $('wMsg').textContent = '상대 입장! 곧 시작합니다';
      setTimeout(() => { Net.send({ t: 'start' }); startVs(); }, 1200);
      break;
    case 'welcome': if (m.to === Net.id) { Net.peer = m.f; $('wMsg').textContent = '입장 완료! 곧 시작합니다'; } break;
    case 'full': if (m.to === Net.id) { $('mMsg').textContent = '이미 대결 중인 방입니다'; Net.close(); show('menu'); } break;
    case 'start': if (!Net.host && !S.running && !S.starting) startVs(); break;
    case 'shot': if (S.running) A.remoteShot('pistol', 6, 0); break;
    case 'hit': takeHit(m.dmg | 0, !!m.head); break;
    case 'dead': if (S.running) { S.myK++; Net.opAlive = false; hudScore(); feed(m.head ? '헤드샷 킬!' : '킬!', '#ffcc00'); A.hitTick(true, true); checkEnd(); } break;
    case 'alive': Net.opAlive = true; break;
    case 'again': if (!S.running && $('result').offsetParent) { $('rSub').textContent = '상대가 재대결을 원합니다 — 재대결을 누르세요'; Net.wantAgain = true; if (Net.iWant) { Net.send({ t: 'again' }); startVs(); } } break;
    case 'bye': feed('상대가 나갔습니다', '#ffcf5a'); $('wMsg').textContent = '상대가 나갔습니다'; Net.peer = null; if (S.running) endGame(); break;
  }
}
function startVs() { Net.opAlive = true; Net.iWant = false; Net.wantAgain = false; startGame('vs'); }
async function hostVs() {
  $('mMsg').textContent = '서버 연결 중…';
  let lastErr;
  for (const url of BROKERS) {
    let code = ''; for (let i = 0; i < 6; i++) code += CH[Math.floor(Math.random() * CH.length)];
    const base = 'blackline-ar/q1/' + code + '/';
    try {
      const c = await connect(url, { will: { topic: base + 'room', payload: '', retain: true, qos: 1 } });
      Net.base = base; Net.host = true; wire(c);
      c.publish(base + 'room', JSON.stringify({ open: 1, t: Date.now() }), { retain: true, qos: 1 });
      $('wCode').textContent = code; $('wMsg').textContent = '상대를 기다리는 중…'; $('mMsg').textContent = ''; show('wait');
      return;
    } catch (e) { lastErr = e; }
  }
  $('mMsg').textContent = '서버에 연결하지 못했습니다: ' + (lastErr?.message || lastErr);
}
async function joinVs(code) {
  code = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 6) { $('mMsg').textContent = '6자리 초대 코드를 입력하세요'; return; }
  const base = 'blackline-ar/q1/' + code + '/';
  for (const url of BROKERS) {
    $('mMsg').textContent = '방 찾는 중…';
    let c; try { c = await connect(url); } catch (e) { continue; }
    const found = await new Promise(res => {
      const to = setTimeout(() => res(false), 3500);
      c.on('message', (tp, b) => { if (tp === base + 'room' && b.length) { clearTimeout(to); res(true); } });
      c.subscribe(base + 'room', { qos: 1 });
    });
    if (!found) { c.end(true); continue; }
    c.unsubscribe(base + 'room'); c.removeAllListeners('message');
    Net.base = base; Net.host = false; wire(c);
    $('wCode').textContent = code; $('wMsg').textContent = '방장에게 연결 중…'; $('mMsg').textContent = ''; show('wait');
    let n = 0; const hi = setInterval(() => { if (Net.peer || !Net.on || ++n > 8) { clearInterval(hi); if (!Net.peer && Net.on) { $('wMsg').textContent = '방장이 응답하지 않습니다'; } return; } Net.send({ t: 'hello' }); }, 1000);
    Net.send({ t: 'hello' });
    return;
  }
  $('mMsg').textContent = '방을 찾지 못했습니다. 코드를 확인하거나 방장이 방을 다시 만들어 주세요.';
}

// ── 입력 ──
let audioOk = false;
async function prep() {
  if (!audioOk) { try { A.initAudio(); A.setVolume(0.9); } catch (e) {} audioOk = true; }
  try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch (e) {}
  try { await screen.orientation?.lock?.('landscape'); } catch (e) {}
  const ok = await startCam(); if (!ok) return false;
  loadDetector();
  return true;
}
const tap = (id, fn) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); fn(e); });
$('mSolo').onclick = async () => { if (await prep()) startGame('solo'); };
$('mHost').onclick = async () => { if (await prep()) hostVs(); };
$('mJoin').onclick = async () => { if (await prep()) joinVs($('mCode').value); };
$('wCancel').onclick = quit;
$('rMenu').onclick = quit;
$('rAgain').onclick = () => {
  if (S.mode === 'solo') return startGame('solo');
  if (!Net.on || !Net.peer) return quit();
  Net.iWant = true; Net.send({ t: 'again' });
  if (Net.wantAgain) startVs(); else $('rSub').textContent = '상대의 재대결 수락을 기다리는 중…';
};
let fireHeld = null;
tap('qFire', () => { $('qFire').classList.add('on'); fire(); clearInterval(fireHeld); fireHeld = setInterval(fire, 220); });
const fireUp = () => { $('qFire').classList.remove('on'); clearInterval(fireHeld); };
$('qFire').addEventListener('pointerup', fireUp); $('qFire').addEventListener('pointercancel', fireUp); $('qFire').addEventListener('pointerleave', fireUp);
tap('qReload', reload);
tap('qAim', () => { S.aim = !S.aim; $('qAim').classList.toggle('on', S.aim); setZoom(S.aim ? 1.6 : 1); A.adsSfx(); });
tap('qPause', () => { if (S.mode === 'vs') { show('pauseP'); return; } S.paused = true; S.pauseAt = performance.now(); show('pauseP'); });
$('pResume').onclick = () => { if (S.paused) { S.t0 += performance.now() - S.pauseAt; S.paused = false; } show(null); };
$('pQuit').onclick = quit;
addEventListener('keydown', e => { if (e.code === 'Space') fire(); if (e.code === 'KeyR') reload(); });
$('mCode').addEventListener('keydown', e => { if (e.key === 'Enter') $('mJoin').click(); });
const qc = new URLSearchParams(location.search).get('code'); if (qc) $('mCode').value = qc;

resize(); refreshBest(); requestAnimationFrame(loop);
window.__Q = { S, Det, Net, fire, hostVs, joinVs };
