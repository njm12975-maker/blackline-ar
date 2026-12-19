// 퀵샷 AR — 카메라에 보이는 사람을 조준해 쏘는 개인전 (60초 점수 도전, 총기 8종)
import * as THREE from 'three';
import { AR, setZoom, v2s } from './ar.js';
import { Det, loadDetector, tickDetector, personAtCrosshair } from './detector.js';
import { initMaterials, buildGun, buildArms, TEX } from './models.js';
import { WEAPONS } from './data.js';
import * as A from './audio.js';

const $ = id => document.getElementById(id);
const TIME = 60, PTS = { head: 300, body: 100, limb: 70 };
const ORDER = ['p226', 'deag', 'mp5', 'm4', 'ak', 'm249', 'm870', 'l115'];

const S = {
  running: false, paused: false, starting: false, gen: 0, t0: 0,
  cur: 0, slots: [], reloadEnd: 0, reloadStart: 0, reloadDur: 1, lastShot: 0, cycleEnd: 0, swapEnd: 0, trig: false, aim: false,
  score: 0, hits: 0, shots: 0, heads: 0, combo: 0, comboT: 0,
};
const W = () => S.slots[S.cur].w, SL = () => S.slots[S.cur];

// ── 카메라 ──
const video = $('cam'); AR.video = video;
// 응답 없는 요청에 묶이지 않도록 시간 제한
const limit = (p, ms, name = 'Timeout') => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('응답 없음'), { name })), ms))]);
// 폰마다 카메라 지원이 달라서 조건을 점점 낮춰 가며 여러 번 시도한다
const camHint = e => {
  const n = e?.name || '';
  const inApp = /KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line\/|; wv\)/i.test(navigator.userAgent);
  if (inApp) return '앱 안의 브라우저(카톡·인스타 등)에서는 카메라가 막힐 수 있어요. 오른쪽 위 메뉴 → "다른 브라우저로 열기"(크롬)로 열어 주세요.';
  if (n === 'NotAllowedError' || n === 'SecurityError') return '카메라 권한이 막혀 있어요. 주소창 왼쪽 자물쇠 → 권한 → 카메라 "허용", 그리고 휴대폰 설정 → 애플리케이션 → Chrome → 권한 → 카메라도 "허용"인지 확인해 주세요.';
  if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') return '다른 앱이 카메라를 쓰고 있어요. 카메라·영상통화 앱을 완전히 종료한 뒤 다시 시도해 주세요.';
  if (n === 'CamTimeout') return '카메라가 응답하지 않아요. 권한 창이 떠 있으면 "허용"을 누르고, 아니면 폰을 재시작한 뒤 크롬에서 다시 열어 주세요.';
  if (n === 'NoFrames') return '카메라는 켜졌지만 화면이 들어오지 않아요. 다른 카메라 앱을 모두 종료하고 다시 시도해 주세요.';
  if (n === 'NotFoundError' || n === 'DevicesNotFoundError') return '카메라를 찾지 못했어요.';
  if (!navigator.mediaDevices?.getUserMedia) return location.protocol !== 'https:' ? 'https 주소로 열어야 카메라를 쓸 수 있어요.' : '이 브라우저는 카메라를 지원하지 않아요. 크롬으로 열어 주세요.';
  return '카메라를 켤 수 없어요 (' + (n || e?.message || e) + '). 크롬 앱에서 다시 열어 주세요.';
};
async function backCameraId() {
  try {
    const ds = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
    const back = ds.filter(d => /back|rear|environment|후면|0, facing back/i.test(d.label));
    return (back[0] || ds[ds.length - 1])?.deviceId || null;
  } catch (e) { return null; }
}
async function waitFrames(ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (video.videoWidth > 0 && video.readyState >= 2) return true; await new Promise(r => setTimeout(r, 100)); }
  return false;
}
async function startCam() {
  if (AR.stream && AR.stream.getVideoTracks().some(t => t.readyState === 'live') && video.videoWidth > 0) return true;
  AR.stream?.getTracks().forEach(t => t.stop()); AR.stream = null;
  $('mMsg').textContent = '카메라 켜는 중…';
  if (!navigator.mediaDevices?.getUserMedia) { $('mMsg').textContent = camHint(null); return false; }
  const tries = [
    { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } },
    { video: { facingMode: { ideal: 'environment' } } },
    { video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } } },
    'byId',
    { video: true },
  ];
  let lastErr = null;
  for (const c of tries) {
    let cons = c;
    if (c === 'byId') { const id = await backCameraId(); if (!id) continue; cons = { video: { deviceId: { exact: id } } }; }
    try {
      $('mMsg').textContent = `카메라 켜는 중… (${tries.indexOf(c) + 1}/${tries.length})`;
      const st = await limit(navigator.mediaDevices.getUserMedia({ audio: false, ...cons }), 15000, 'CamTimeout');
      AR.stream = st; video.srcObject = st;
      try { await limit(video.play(), 3000); } catch (e) {}
      if (await waitFrames()) { $('mMsg').textContent = ''; return true; }
      st.getTracks().forEach(t => t.stop()); AR.stream = null; lastErr = { name: 'NoFrames', message: '영상이 들어오지 않음' };
    } catch (e) {
      lastErr = e; console.warn('카메라 시도 실패', cons, e);
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') break; // 권한 거부는 다시 시도해도 같음
      if (e.name === 'NotReadableError') await new Promise(r => setTimeout(r, 600)); // 잠깐 쉬고 다른 조건으로
    }
  }
  $('mMsg').textContent = camHint(lastErr);
  return false;
}

// ── 1인칭 총 (three.js, 투명 배경) ──
const r = new THREE.WebGLRenderer({ canvas: $('gl'), alpha: true, antialias: true });
r.setPixelRatio(Math.min(2, devicePixelRatio)); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, 1, 0.01, 10);
scene.add(cam);
scene.add(new THREE.HemisphereLight(0xe8eeff, 0x2a2620, 1.4));
const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(-1, 2, 1.5); scene.add(key);
const rim = new THREE.DirectionalLight(0x9fc4ff, 1.2); rim.position.set(2, 1, -2); scene.add(rim);
const flashL = new THREE.PointLight(0xffb050, 0, 3, 2); flashL.position.set(0.1, -0.05, -0.7); cam.add(flashL);
initMaterials();
const vm = new THREE.Group(); cam.add(vm);
const HIP = new THREE.Vector3(0.15, -0.17, -0.46);
const models = {};
function modelFor(id) {
  if (models[id]) return models[id];
  const w = WEAPONS[id], g = new THREE.Group();
  const gun = buildGun(w.model); g.add(gun); g.add(buildArms(w.model));
  const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flash, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false }));
  fl.visible = false; fl.renderOrder = 10; fl.scale.setScalar(w.model === 'shotgun' ? 0.3 : w.model === 'pistol' ? 0.16 : 0.22);
  gun.getObjectByName('muzzle')?.add(fl);
  const pistol = w.model === 'pistol' || w.model === 'deagle';
  g.visible = false; vm.add(g);
  return models[id] = {
    g, fl, magPart: gun.getObjectByName('mag'), slide: gun.getObjectByName('slide'), pump: gun.getObjectByName('pump'), bolt: gun.getObjectByName('bolt'),
    ads: new THREE.Vector3(0, -(gun.userData.sightY || 0.07), w.scope ? -0.14 : pistol ? -0.38 : -0.3),
  };
}
let kick = 0, kickRot = 0, kickSide = 0, adsT = 0, flashT = 0;
const bx = $('boxes'), bg = bx.getContext('2d');
function resize() {
  r.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix();
  bx.width = innerWidth * devicePixelRatio; bx.height = innerHeight * devicePixelRatio;
}
addEventListener('resize', resize);

// ── HUD ──
const PIPS = 20;
for (let i = 0; i < PIPS; i++) $('pips').appendChild(document.createElement('i'));
function hudAmmo() {
  const s = SL(), w = s.w;
  $('ammoMag').textContent = s.mag; $('ammoMag').classList.toggle('low', s.mag <= Math.ceil(w.mag * 0.25)); $('ammoMax').textContent = w.mag;
  const on = Math.ceil(s.mag / w.mag * PIPS);
  [...$('pips').children].forEach((p, i) => p.classList.toggle('off', i >= on));
  $('wName').textContent = w.name + (reloading() ? ' · 재장전' : '');
}
const hudScore = () => { $('qScore').textContent = S.score.toLocaleString(); };
function feed(txt, col = '#fff') { const d = document.createElement('div'); d.textContent = txt; d.style.color = col; $('feed').prepend(d); setTimeout(() => d.remove(), 2500); }
function popAt(x, y, txt, head) { const d = document.createElement('div'); d.className = 'pop' + (head ? ' head' : ''); d.textContent = txt; d.style.left = x + 'px'; d.style.top = y + 'px'; $('hud').appendChild(d); setTimeout(() => d.remove(), 900); }

// ── 햅틱 (안드로이드: 진동 API / 아이폰 사파리 18+: 스위치 햅틱) ──
const HAPTIC = { pistol: 35, deagle: [75], smg: 22, rifle: 32, ak: 45, lmg: 38, shotgun: [110], sniper: [120, 40, 50] };
let vibOn = localStorage.getItem('qs-vib') !== '0';
const canVib = typeof navigator.vibrate === 'function';
function haptic(p) {
  if (!vibOn) return;
  if (canVib) { try { navigator.vibrate(p); } catch (e) {} }
  else { try { $('hapL').click(); } catch (e) {} } // iOS: 스위치 토글 시 시스템 햅틱
}
$('mVib').checked = vibOn;
$('mVib').onchange = () => { vibOn = $('mVib').checked; localStorage.setItem('qs-vib', vibOn ? '1' : '0'); if (vibOn) haptic(40); };

// ── 사격 ──
const now = () => performance.now() / 1000;
const reloading = () => now() < S.reloadEnd;
const spreadPx = () => { const w = W(); const sp = S.aim ? (w.adsSpread ?? w.spread * 0.35) : w.spread; return 8 + sp * 9; };
function tryFire() {
  if (!S.running || S.paused) return;
  const t = now(), s = SL(), w = s.w;
  if (reloading() || t < S.swapEnd || t < S.cycleEnd || t - S.lastShot < 60 / w.rpm) return;
  if (s.mag <= 0) { A.dryFire(); reload(); S.trig = false; return; }
  S.lastShot = t; s.mag--; S.shots++; hudAmmo();
  A.gunshot(w.sfx);
  if (w.model === 'sniper') { S.cycleEnd = t + 1.1; setTimeout(() => A.boltCycle(), 50); }
  else if (w.model === 'shotgun') { S.cycleEnd = t + 0.75; setTimeout(() => A.pump(), 330); A.shellDrop(); }
  else A.casing(0.35);
  haptic(HAPTIC[w.sfx] ?? 30);
  const rc = Math.min(1.6, 0.4 + w.recoil * 0.3);
  kick = 0.04 * rc; kickRot = 0.13 * rc; kickSide = (Math.random() - 0.5) * 0.02 * rc;
  flashT = 0.05; const m = models[s.id]; m.fl.visible = true; m.fl.material.rotation = Math.random() * 6; flashL.intensity = 6;
  // 명중 판정: 산탄총은 넓게, 나머지는 탄퍼짐만큼
  const hit = personAtCrosshair(w.pellets ? 40 : spreadPx());
  if (hit) onHit(hit, w); else S.combo = 0;
  if (s.mag === 0) setTimeout(reload, 250);
  if (!w.modes.includes('AUTO')) S.trig = false; // 단발·펌프·볼트는 한 번 누를 때 한 발
}
function reload() {
  const s = SL(), w = s.w;
  if (reloading() || s.mag === w.mag || !S.running) return;
  if (S.aim) setAim(false);
  const dur = w.perShell ? 0.4 + (w.mag - s.mag) * w.reload : w.reload;
  S.reloadStart = now(); S.reloadDur = dur; S.reloadEnd = now() + dur; A.reload(w.sfx === 'deagle' ? 'pistol' : w.model, dur); hudAmmo();
  const gen = S.gen, id = s.id;
  setTimeout(() => { if (S.running && S.gen === gen && SL().id === id && S.reloadEnd && now() >= S.reloadEnd - 0.05) { s.mag = w.mag; S.reloadEnd = 0; hudAmmo(); } }, dur * 1000);
}
function swap() {
  if (!S.running || now() < S.swapEnd) return;
  S.reloadEnd = 0; setAim(false);
  models[SL().id].g.visible = false;
  S.cur = (S.cur + 1) % S.slots.length; S.swapEnd = now() + 0.45; S.trig = false;
  models[SL().id].g.visible = true; A.swapSfx(); hudAmmo();
}
function setAim(on) {
  S.aim = on; $('qAim').classList.toggle('on', on);
  if (on) A.adsSfx();
}
function onHit({ p, zone }, w) {
  const head = zone === 'head';
  S.hits++; if (head) S.heads++;
  S.combo = now() - S.comboT < 2 ? S.combo + 1 : 1; S.comboT = now();
  const mult = S.combo >= 10 ? 3 : S.combo >= 5 ? 2 : 1;
  const pts = (PTS[zone] || 100) * mult;
  S.score += pts; hudScore();
  const hx = $('hitX'); hx.className = ''; void hx.offsetWidth; hx.className = 'show' + (head ? ' head' : '');
  const [x, y] = v2s(p.box[0] + p.box[2] / 2, p.box[1] + p.box[3] * (head ? 0.08 : 0.35));
  blood.push({ x: innerWidth / 2 + (Math.random() - 0.5) * 10, y: innerHeight / 2 + (Math.random() - 0.5) * 10, t: 0.5 });
  popAt(x, y, '+' + pts + (mult > 1 ? ` x${mult}` : ''), head); A.hitTick(head, false); A.impactFlesh(4);
  if (head) { feed('헤드샷!', '#ffcc00'); setTimeout(() => haptic([20, 40, 20]), 130); }
  if (S.combo === 5 || S.combo === 10) feed(`${S.combo}연속 명중! 점수 x${mult}`, '#ff9f0a');
}

// ── 사람 박스 그리기 ──
const blood = [];
function drawBoxes(dt) {
  const k = devicePixelRatio; bg.setTransform(k, 0, 0, k, 0, 0); bg.clearRect(0, 0, innerWidth, innerHeight);
  const aimed = S.running ? personAtCrosshair(W().pellets ? 40 : spreadPx()) : null;
  $('cross').classList.toggle('on', !!aimed);
  for (const p of Det.persons) {
    const [x0, y0] = v2s(p.box[0], p.box[1]), [x1, y1] = v2s(p.box[0] + p.box[2], p.box[1] + p.box[3]);
    const on = aimed && aimed.p === p, L = Math.min(22, (x1 - x0) * 0.25);
    bg.strokeStyle = on ? '#ff3b30' : 'rgba(255,255,255,.75)'; bg.lineWidth = on ? 3 : 2;
    bg.beginPath();
    for (const [cx, cy, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) { bg.moveTo(cx + sx * L, cy); bg.lineTo(cx, cy); bg.lineTo(cx, cy + sy * L); }
    bg.stroke();
  }
  for (let i = blood.length - 1; i >= 0; i--) {
    const b = blood[i]; b.t -= dt; if (b.t <= 0) { blood.splice(i, 1); continue; }
    bg.fillStyle = `rgba(170,0,0,${b.t * 1.6})`;
    for (let j = 0; j < 7; j++) { const a = j * 0.9 + b.x, d = (0.5 - b.t) * 60 * (0.5 + (j % 3) * 0.3); bg.beginPath(); bg.arc(b.x + Math.cos(a) * d, b.y + Math.sin(a) * d, 4 - j * 0.3, 0, 7); bg.fill(); }
  }
}

// ── 메인 루프 ──
let prev = performance.now(), zoomNow = 1;
function loop(ms) {
  requestAnimationFrame(loop);
  try {
    const dt = Math.min(0.05, (ms - prev) / 1000); prev = ms; const t = ms / 1000;
    tickDetector(t);
    if (S.running && S.trig) tryFire();
    drawBoxes(dt);
    $('detInfo').textContent = Det.model ? `사람 인식 ${Det.persons.length}명` : (Det.err ? '사람 인식 엔진을 불러오지 못했습니다' : '사람 인식 준비 중…');
    if (S.slots.length) {
      const s = SL(), w = s.w, m = models[s.id], g = m.g;
      adsT += ((S.aim ? 1 : 0) - adsT) * Math.min(1, dt * 14);
      const scoped = !!(w.scope && adsT > 0.85);
      const z = S.running ? 1 + (w.ads - 1) * (w.scope ? (scoped ? 1 : 0) : adsT) : 1;
      if (Math.abs(z - zoomNow) > 0.01) { zoomNow = z; setZoom(z); }
      $('scope').classList.toggle('hidden', !scoped || !S.running); $('cross').classList.toggle('hidden', scoped);
      kick += -kick * Math.min(1, dt * 16); kickRot += -kickRot * Math.min(1, dt * 11); kickSide += -kickSide * Math.min(1, dt * 10);
      g.position.lerpVectors(HIP, m.ads, adsT);
      g.position.x += Math.sin(t * 1.6) * 0.004 * (1 - adsT) + kickSide * 0.3; g.position.y += Math.cos(t * 3.2) * 0.002 * (1 - adsT); g.position.z += kick * (S.aim ? 0.6 : 1);
      g.rotation.set(kickRot * (S.aim ? 0.35 : 1), (1 - adsT) * 0.06 + kickSide, (1 - adsT) * 0.04);
      if (t < S.swapEnd) { const k = (S.swapEnd - t) / 0.45; g.position.y -= k * k * 0.3; g.rotation.x -= k * 0.8; }
      if (m.magPart) { m.magPart.position.set(0, 0, 0); m.magPart.visible = w.model !== 'shotgun'; }
      if (reloading()) {
        const k = (t - S.reloadStart) / S.reloadDur, e = Math.sin(Math.min(1, k) * Math.PI);
        g.rotation.z += e * 0.55; g.rotation.x += e * 0.25; g.position.y -= e * 0.06; g.position.x -= e * 0.03;
        if (m.magPart && w.model !== 'shotgun') {
          if (k > 0.15 && k < 0.6) { const q = Math.min(1, (k - 0.15) / 0.15); m.magPart.position.y = -q * 0.35; m.magPart.visible = k < 0.32 || k > 0.45; }
          if (k >= 0.45 && k < 0.6) m.magPart.position.y = -(1 - (k - 0.45) / 0.15) * 0.2;
        }
      }
      if (m.slide) m.slide.position.z = (t - S.lastShot < 0.06 || s.mag === 0) ? 0.03 : 0;
      if (m.pump) { const c = S.cycleEnd - t; m.pump.position.z = c > 0 && c < 0.45 ? Math.sin((0.45 - c) / 0.45 * Math.PI) * 0.1 : 0; }
      if (m.bolt && w.model === 'sniper') { const c = S.cycleEnd - t; const k = c > 0 && c < 0.85 ? (0.85 - c) / 0.85 : 0; m.bolt.rotation.z = Math.sin(k * Math.PI) * 1.2; m.bolt.position.z = Math.sin(k * Math.PI) * 0.08; }
      if (flashT > 0) { flashT -= dt; if (flashT <= 0) { m.fl.visible = false; flashL.intensity = 0; } }
      g.visible = S.running && !scoped;
      cam.fov = 60 - adsT * 10; cam.updateProjectionMatrix();
    }
    r.render(scene, cam);
    if (S.running && !S.paused) {
      const left = Math.max(0, TIME - (ms - S.t0) / 1000);
      $('qTime').textContent = '00:' + String(Math.ceil(left)).padStart(2, '0');
      $('qTime').classList.toggle('low', left <= 10);
      if (left <= 0) endGame();
    }
  } catch (e) { console.error(e); }
}

// ── 총기 선택 ──
let pick = (() => { try { const a = JSON.parse(localStorage.getItem('qs-guns')); if (Array.isArray(a) && a.length && a.every(id => WEAPONS[id])) return a; } catch (e) {} return ['m4', 'p226']; })();
function renderPick() {
  const box = $('guns'); box.innerHTML = '';
  for (const id of ORDER) {
    const w = WEAPONS[id], b = document.createElement('button'), n = pick.indexOf(id);
    b.className = 'gun' + (n >= 0 ? ' on' : ''); b.innerHTML = `<b>${w.name}</b><span>${w.cls} · ${w.mag}발</span>` + (n >= 0 ? `<i>${n + 1}</i>` : '');
    b.onclick = () => {
      A.uiClick?.();
      if (n >= 0) { if (pick.length > 1) pick.splice(n, 1); }
      else { pick.push(id); if (pick.length > 2) pick.shift(); }
      localStorage.setItem('qs-guns', JSON.stringify(pick)); renderPick();
    };
    box.appendChild(b);
  }
}

// ── 게임 시작 / 종료 ──
function show(id) { for (const p of ['menu', 'result', 'pauseP']) $(p).classList.toggle('hidden', p !== id); }
async function countdown() {
  const c = $('count'); c.classList.remove('hidden');
  for (const n of ['3', '2', '1']) { c.textContent = n; A.beep(880, 0.1); await new Promise(r => setTimeout(r, 800)); }
  c.textContent = 'GO!'; A.beep(1400, 0.2); setTimeout(() => c.classList.add('hidden'), 600);
}
async function startGame() {
  if (S.starting) return;
  S.starting = true; const gen = ++S.gen;
  for (const m of Object.values(models)) m.g.visible = false;
  S.slots = pick.map(id => ({ id, w: WEAPONS[id], mag: WEAPONS[id].mag }));
  S.slots.forEach(s => modelFor(s.id));
  Object.assign(S, { running: false, paused: false, cur: 0, reloadEnd: 0, cycleEnd: 0, lastShot: 0, swapEnd: 0, trig: false, score: 0, hits: 0, shots: 0, heads: 0, combo: 0 });
  setAim(false);
  models[SL().id].g.visible = true;
  $('qSwap').classList.toggle('hidden', S.slots.length < 2);
  show(null); $('hud').classList.remove('hidden'); hudAmmo(); hudScore(); $('qTime').textContent = '01:00';
  try { await countdown(); } finally { S.starting = false; }
  if (gen !== S.gen) return;
  S.running = true; S.t0 = performance.now();
}
function endGame() {
  if (!S.running) return;
  S.running = false; S.trig = false; setAim(false);
  $('hud').classList.add('hidden'); show('result'); A.beep(660, 0.3);
  const acc = S.shots ? Math.round(S.hits / S.shots * 100) : 0;
  const best = +localStorage.getItem('bl-q-best') || 0, nb = S.score > best;
  if (nb) localStorage.setItem('bl-q-best', S.score);
  $('rTitle').textContent = nb ? '신기록!' : '시간 종료'; $('rBig').textContent = S.score.toLocaleString();
  $('rSub').textContent = `명중 ${S.hits} · 헤드샷 ${S.heads} · 명중률 ${acc}% · 최고 ${Math.max(best, S.score).toLocaleString()}`;
}
function quit() {
  S.gen++; S.running = false; S.trig = false; setAim(false);
  $('hud').classList.add('hidden'); $('count').classList.add('hidden'); show('menu'); refreshBest();
}
function refreshBest() { const b = +localStorage.getItem('bl-q-best') || 0; $('mBest').textContent = b ? '최고 점수: ' + b.toLocaleString() : ''; }

// ── 입력 ──
let audioOk = false;
async function prep() {
  if (!audioOk) { try { A.initAudio(); A.setVolume(0.9); } catch (e) {} audioOk = true; }
  // 전체화면·가로 고정은 기다리지 않는다 (일부 폰에서 응답이 끝나지 않아 멈춤)
  try { const fs = document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); Promise.resolve(fs).then(() => screen.orientation?.lock?.('landscape')).catch(() => {}); } catch (e) {}
  if (!await startCam()) return false;
  try { loadDetector(); } catch (e) {}
  return true;
}
const tap = (id, fn) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); fn(e); });
let preparing = false;
$('mStart').onclick = async () => {
  if (preparing) return; preparing = true;
  $('mStart').textContent = '준비 중…'; $('mMsg').textContent = '';
  try { if (await prep()) await startGame(); }
  catch (e) { $('mMsg').textContent = '시작 오류: ' + (e.message || e); console.error(e); }
  finally { preparing = false; $('mStart').textContent = '게임 시작'; }
};
// 예상 못 한 오류도 화면에 표시 (원인 파악용)
addEventListener('error', e => { const m = $('mMsg'); if (m && !$('menu').classList.contains('hidden')) m.textContent = '오류: ' + (e.message || e.error); });
addEventListener('unhandledrejection', e => { const m = $('mMsg'); if (m && !$('menu').classList.contains('hidden')) m.textContent = '오류: ' + (e.reason?.message || e.reason); });
$('rAgain').onclick = startGame;
$('rMenu').onclick = quit;
tap('qFire', () => { $('qFire').classList.add('on'); S.trig = true; tryFire(); });
const fireUp = () => { $('qFire').classList.remove('on'); S.trig = false; };
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('qFire').addEventListener(ev, fireUp);
tap('qReload', reload);
tap('qSwap', swap);
tap('qAim', () => { if (!reloading()) setAim(!S.aim); });
tap('qPause', () => { if (!S.running) return; S.paused = true; S.trig = false; S.pauseAt = performance.now(); show('pauseP'); });
$('pResume').onclick = () => { if (S.paused) { S.t0 += performance.now() - S.pauseAt; S.paused = false; } show(null); };
$('pQuit').onclick = quit;
addEventListener('keydown', e => { if (e.repeat) return; if (e.code === 'Space') { S.trig = true; tryFire(); } if (e.code === 'KeyR') reload(); if (e.code === 'KeyQ') swap(); });
addEventListener('keyup', e => { if (e.code === 'Space') S.trig = false; });
document.addEventListener('visibilitychange', () => { if (document.hidden && S.running && !S.paused) { S.paused = true; S.trig = false; S.pauseAt = performance.now(); show('pauseP'); } });

resize(); renderPick(); refreshBest(); requestAnimationFrame(loop);
window.__Q = { S, Det, fire: () => { S.trig = true; tryFire(); S.trig = false; }, swap };
