// BLACKLINE AR — 메인: 화면 전환, 저장, 메뉴, 로비, 터치 조작, 게임 루프
import * as THREE from 'three';
import { WEAPONS, CHAPTERS, TEAM_SIZES, VS_MODES, VS_GOALS, rankOf } from './data.js';
import { AR, XR, stopCamera, startCamera, startSelfie, stopSelfie, requestMotion, updateOrientation, recenter, lockLandscape } from './ar.js';
import { initScene, render, updateFx, W, resize } from './scene.js';
import { Gun } from './gun.js';
import * as A from './audio.js';
import { initHud, typeInto } from './hud.js';
import { G, initModes, startMode, stopMode, updateMode, nade } from './modes.js';
import { Net, hostRoom, joinRoom, leaveRoom, broadcastLobby, toHost, send, autoTeam } from './net.js';
import { loadDetector, selfieSig, Det } from './detector.js';
import { Music } from './music.js';
import { checkXR, startXR, endXR, xrFrame, floorReady, forceCleanupXR } from './xr.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ── 저장 ──
const DEF = { name: '', xp: 0, progress: 0, loadout: ['m4', 'p226'], sens: 1, vol: 0.9, mus: 0.55, voice: 1, vib: 1, auto: 0, xr: 1 };
let S = { ...DEF };
try { S = { ...DEF, ...JSON.parse(localStorage.getItem('blackline-save') || '{}') }; } catch (e) {}
const save = () => { try { localStorage.setItem('blackline-save', JSON.stringify(S)); } catch (e) {} };
if (!S.name) S.name = 'OPERATOR-' + Math.floor(Math.random() * 900 + 100);
const applySettings = () => {
  A.setVolume(S.vol); A.setVoice(!!+S.voice); Gun.vib = !!+S.vib; Music.setVolume(+S.mus);
  G.settings = { vib: !!+S.vib, auto: !!+S.auto };
};

// ── 화면 전환 ──
let screen = 'boot';
function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  screen = id;
  if (id !== 'game' && XR.session) { endXR(); leaveXRUi(); }
  // 주제곡: 게임 중에는 정지, 그 외 화면(메뉴·로비·브리핑·결과)에서 재생
  if (A.audioCtx()) { if (id === 'game') Music.stop(0.6); else if (id !== 'boot') Music.start(A.audioCtx()); }
  if (['menu', 'briefing', 'result'].includes(id)) startCamera([$('menuCam'), $('briefCam'), $('resCam')]);
  if (id === 'menu') renderMenu();
}

const App = {
  loadout: () => S.loadout,
  actHeld: false,
  result,
};

// ── 부팅 ──
let booted = false;
$('btnBoot').onclick = async () => {
  A.initAudio(); applySettings(); A.uiClick();
  $('btnBoot').textContent = '준비 중…';
  await lockLandscape();
  await requestMotion();
  const ok = await startCamera([$('cam'), $('menuCam')]);
  AR.video = $('cam');
  if (!booted) {
    booted = true;
    initScene($('gl')); initHud(); initModes(App);
    W.r.setAnimationLoop(loop);
    checkXR().then(xrDiag);
  }
  if (!ok) alert2('카메라를 사용할 수 없습니다. HTTPS 주소에서 열었는지, 카메라 권한을 허용했는지 확인하세요. (카메라 없이도 메뉴는 둘러볼 수 있습니다)');
  if (!AR.gyro) setTimeout(() => { if (!AR.gyro) console.info('자이로 없음 — 화면 드래그로 시야 이동'); }, 1500);
  const room = new URLSearchParams(location.search).get('room');
  if (room) { show('versus'); $('joinCode').value = room.toUpperCase(); }
  else show('menu');
};
function alert2(msg) { $('vsStatus').textContent = msg; const d = document.createElement('div'); d.className = 'overlay'; d.style.display = 'flex'; d.style.zIndex = 1000; d.style.background = 'rgba(0,0,0,.85)'; d.style.padding = '30px'; d.style.textAlign = 'center'; d.innerHTML = `<p style="max-width:520px;font-size:16px">${esc(msg)}</p><button class="btn big">확인</button>`; d.querySelector('button').onclick = () => d.remove(); document.body.appendChild(d); }

// ── 메뉴 ──
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => {
  A.uiClick();
  const go = b.dataset.go;
  if (go === 'tutorial') return launch('tutorial');
  if (go === 'story') renderChapters();
  if (go === 'loadout') renderArmory();
  if (go === 'settings') renderSettings();
  if (go === 'versus') { renderVsEntry(); loadDetector(t => { if (screen === 'versus' && !Net.peer) $('vsStatus').textContent = t; }); }
  show(go);
});
document.querySelectorAll('.back').forEach(b => b.onclick = () => {
  A.uiClick();
  if (screen === 'versus' && Net.peer) { leaveRoom(); stopSelfie(); }
  show('menu');
});
function renderMenu() {
  $('pName').textContent = S.name; $('pRank').textContent = rankOf(S.xp);
  const [p, s] = S.loadout.map(id => WEAPONS[id]);
  $('menuLoadout').innerHTML = `<h5>현재 장비</h5><div class="w">${esc(p.name)}<small>${p.cls}</small></div><div class="w">${esc(s.name)}<small>${s.cls}</small></div>
    <h5 style="margin-top:8px">계급 ${rankOf(S.xp)} · 경험치 ${S.xp} · 스토리 ${S.progress}/${CHAPTERS.length}</h5>`;
}
function renderChapters() {
  $('chapters').innerHTML = CHAPTERS.map(c => {
    const locked = c.id > S.progress + 1, done = c.id <= S.progress;
    return `<button class="chap ${locked ? 'locked' : ''}" data-ch="${c.id}" style="--art:${c.art}">
      <span class="no">${String(c.id).padStart(2, '0')}</span><h3>${c.title}</h3><p>${c.sub}</p>
      <span class="st">${locked ? '잠김 — 이전 작전 완료 필요' : done ? '완료 ✓ 다시 플레이' : '작전 개시 ›'}</span></button>`;
  }).join('');
  $('chapters').querySelectorAll('.chap').forEach(b => b.onclick = () => {
    const id = +b.dataset.ch; if (id > S.progress + 1) { A.beep(300, 0.1); return; }
    A.uiClick(); briefing(id);
  });
}
function briefing(id) {
  const c = CHAPTERS.find(x => x.id === id);
  $('bfTag').textContent = `작전 ${String(c.id).padStart(2, '0')} · ${c.sub}`;
  $('bfTitle').textContent = c.title;
  $('bfObj').innerHTML = c.obj.map(o => `<li>${esc(o)}</li>`).join('');
  $('btnDeploy').onclick = () => { A.uiClick(); launch('story', id); };
  show('briefing');
  A.commsOpen(); setTimeout(() => typeInto($('bfText'), esc(c.brief), 24), 350);
}

// ── 무기고 ──
let selW = null;
function renderArmory() {
  const list = Object.entries(WEAPONS);
  selW = selW || S.loadout[0];
  $('weapList').innerHTML = ['주무기', '보조무기'].map((lab, i) => `<h5 style="margin:4px 0;color:var(--dim)">${lab}</h5>` +
    list.filter(([, w]) => w.slot === i + 1).map(([id, w]) => {
      const lock = w.unlock > S.progress;
      return `<button class="wrow ${S.loadout.includes(id) ? 'sel' : ''} ${lock ? 'lock' : ''}" data-w="${id}"><b>${esc(w.name)}</b><small>${lock ? `작전 ${w.unlock} 완료 시 해금` : w.cls}</small></button>`;
    }).join('')).join('');
  $('weapList').querySelectorAll('.wrow').forEach(b => b.onclick = () => {
    const id = b.dataset.w, w = WEAPONS[id]; selW = id;
    if (w.unlock <= S.progress) { S.loadout[w.slot - 1] = id; save(); A.swapSfx(); } else A.beep(300, 0.1);
    renderArmory();
  });
  const w = WEAPONS[selW];
  const bar = (l, v) => `<div class="stat"><span>${l}</span><div class="bar"><i style="width:${Math.max(4, Math.min(100, v))}%"></i></div></div>`;
  $('weapDetail').innerHTML = `<h3>${esc(w.name)}</h3><p style="color:var(--dim);margin:0 0 8px">${w.cls} · 탄창 ${w.mag}발 · ${w.modes.join(' / ')}</p>
    ${bar('피해', w.dmg * (w.pellets || 1) / 1.4)}${bar('연사', w.rpm / 10)}${bar('사거리', w.range / 1.5)}${bar('안정성', 100 - w.recoil * 20)}${bar('기동성', w.slot === 2 ? 95 : 100 - w.mag / 1.4 - w.reload * 6)}
    <button class="btn" id="btnTestFire" style="margin-top:10px">시험 사격 소리</button>`;
  $('btnTestFire').onclick = () => { A.initAudio(); A.gunshot(w.sfx); if (w.model !== 'shotgun' && w.model !== 'sniper') A.casing(); };
}

// ── 설정 ──
function renderSettings() {
  $('setName').value = S.name; $('setSens').value = S.sens; $('setVol').value = S.vol; $('setMus').value = S.mus;
  $('setVoice').value = S.voice; $('setVib').value = S.vib; $('setAuto').value = S.auto; $('setXR').value = S.xr;
}
$('setName').onchange = e => { S.name = e.target.value.trim().slice(0, 12) || S.name; save(); };
for (const [id, k] of [['setSens', 'sens'], ['setVol', 'vol'], ['setMus', 'mus'], ['setVoice', 'voice'], ['setVib', 'vib'], ['setAuto', 'auto'], ['setXR', 'xr']])
  $(id).onchange = e => { S[k] = +e.target.value; save(); applySettings(); if (k === 'vol') A.gunshot('rifle'); };
$('btnCalib').onclick = () => { recenter(); A.beep(1200, 0.08); };

// ── 대전 로비 ──
function renderVsEntry() {
  $('vsEntry').classList.remove('hidden'); $('vsLobby').classList.add('hidden'); $('roomLabel').textContent = '';
}
const myInfo = () => ({ name: S.name, sig: S.sig || null });
let vsBusy = false;
$('btnHost').onclick = async () => {
  if (vsBusy) return; vsBusy = true;
  A.uiClick(); $('vsStatus').textContent = '방 생성 중…';
  try { if (Net.peer) leaveRoom(); const code = await hostRoom(myInfo()); openLobby(code); broadcastLobby(); }
  catch (e) { $('vsStatus').textContent = '방 생성 실패: ' + (e.message || e.type || e); }
  finally { vsBusy = false; }
};
$('btnJoin').onclick = async () => {
  if (vsBusy) return;
  A.uiClick();
  const code = $('joinCode').value.trim().toUpperCase();
  if (code.length !== 6) { $('vsStatus').textContent = '코드 6자리를 입력하세요'; return; }
  $('vsStatus').textContent = '접속 중…'; vsBusy = true; $('btnJoin').disabled = true;
  try { await joinRoom(code, myInfo()); openLobby(code); }
  catch (e) { $('vsStatus').textContent = e.message; }
  finally { vsBusy = false; $('btnJoin').disabled = false; }
};
function openLobby(code) {
  $('vsEntry').classList.add('hidden'); $('vsLobby').classList.remove('hidden');
  $('roomCode').textContent = code; $('roomLabel').textContent = Net.isHost ? '방장' : '참가자';
  $('hostOpts').classList.toggle('guest', !Net.isHost); $('vsLobby').classList.toggle('guest', !Net.isHost);
  $('btnStart').classList.toggle('hidden', !Net.isHost);
  $('btnReady').classList.toggle('hidden', Net.isHost);
  $('regState').textContent = S.sig ? '등록됨 (다시 찍을 수 있음)' : '미등록'; $('regState').classList.toggle('ok', !!S.sig);
  if (S.sig) toHost({ t: 'sig', sig: S.sig });
  renderLobby();
}
function seg(el, items, cur, onPick) {
  el.innerHTML = items.map(i => `<button data-v="${i.v}" class="${String(i.v) === String(cur) ? 'on' : ''}">${i.l}</button>`).join('');
  el.querySelectorAll('button').forEach(b => b.onclick = () => { if (Net.isHost) { A.uiClick(); onPick(b.dataset.v); } });
}
function renderLobby() {
  const c = Net.cfg, ffa = c.size === 'ffa';
  $('vsLobby').classList.toggle('ffa', ffa);
  seg($('segSize'), TEAM_SIZES.map(s => ({ v: s.id, l: s.label })), c.size, v => { c.size = v; c.goal = VS_GOALS[v === 'ffa' ? 'ffa' : c.mode][1]; rebalance(); broadcastLobby(); });
  seg($('segMode'), ffa ? [{ v: 'ffa', l: '개인전' }] : VS_MODES.map(m => ({ v: m.id, l: m.label })), ffa ? 'ffa' : c.mode, v => { if (v === 'ffa') return; c.mode = v; c.goal = VS_GOALS[v][1]; broadcastLobby(); });
  const goals = VS_GOALS[ffa ? 'ffa' : c.mode];
  seg($('segGoal'), goals.map(g => ({ v: g, l: ffa ? `${g}킬` : c.mode === 'elim' ? `${g}판 ${Math.floor(g / 2) + 1}선승` : `${g}킬` })), c.goal, v => { c.goal = +v; broadcastLobby(); });
  const li = p => p.bot
    ? `<li class="bot"><span>⚙ ${esc(p.name)}</span><span class="r ok">AI${Net.isHost ? `<button class="rm" data-rm="${p.id}">✕</button>` : ''}</span></li>`
    : `<li class="${p.id === Net.myId ? 'me' : ''}"><span>${p.host ? '★ ' : ''}${esc(p.name)}${p.id === Net.myId ? ' <small style="color:var(--dim)">(나)</small>' : ''}</span><span class="r ${p.ready || p.host ? 'ok' : ''}">${p.sig ? '◉' : '○'} ${p.host ? '방장' : p.ready ? '준비' : '대기'}</span></li>`;
  const pl = Net.players;
  if (ffa) { $('teamA').innerHTML = pl.map(li).join(''); $('vsLobby').querySelector('.ta h4').textContent = `참가자 ${pl.length}/8`; }
  else {
    const max = TEAM_SIZES.find(s => s.id === c.size).max / 2;
    $('vsLobby').querySelector('.ta h4').textContent = `알파 팀 ${pl.filter(p => p.team === 'A').length}/${max}`;
    $('vsLobby').querySelector('.tb h4').textContent = `브라보 팀 ${pl.filter(p => p.team === 'B').length}/${max}`;
    $('teamA').innerHTML = pl.filter(p => p.team === 'A').map(li).join('');
    $('teamB').innerHTML = pl.filter(p => p.team === 'B').map(li).join('');
  }
  $('vsLobby').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { A.uiClick(); Net.players = Net.players.filter(p => p.id !== b.dataset.rm); broadcastLobby(); });
  const full = pl.length >= (TEAM_SIZES.find(s => s.id === c.size)?.max || 8);
  $('vsLobby').querySelectorAll('[data-bot]').forEach(b => {
    const max = TEAM_SIZES.find(s => s.id === c.size).max / 2;
    b.disabled = full || (!ffa && pl.filter(p => p.team === b.dataset.bot).length >= max);
  });
  const me = pl.find(p => p.id === Net.myId);
  $('btnReady').textContent = me?.ready ? '준비 취소' : '준비';
  if (Net.isHost) {
    const v = validate();
    $('btnStart').disabled = !!v; $('btnStart').title = v || '';
    $('vsStatus').textContent = v || '';
  }
}
function rebalance() {
  const max = TEAM_SIZES.find(s => s.id === Net.cfg.size).max / 2;
  for (const t of ['A', 'B']) {
    const o = t === 'A' ? 'B' : 'A';
    const list = Net.players.filter(p => p.team === t);
    while (list.length > max && Net.players.filter(p => p.team === o).length < max) list.pop().team = o;
  }
}
function validate() {
  const c = Net.cfg, pl = Net.players, sz = TEAM_SIZES.find(s => s.id === c.size);
  if (pl.length < 2) return '최소 2명이 필요합니다 — 친구를 초대하거나 AI를 추가하세요';
  if (pl.length > sz.max) return `${sz.label}은 최대 ${sz.max}명입니다`;
  if (c.size !== 'ffa') {
    const a = pl.filter(p => p.team === 'A').length, b = pl.filter(p => p.team === 'B').length;
    if (!a || !b) return '양 팀에 최소 1명씩 필요합니다';
    if (a > sz.max / 2 || b > sz.max / 2) return `팀당 최대 ${sz.max / 2}명입니다`;
  }
  if (pl.some(p => !p.host && !p.bot && !p.ready)) return '모든 참가자가 준비해야 합니다';
  return '';
}
Net.on('lobby', () => { if (screen === 'versus') renderLobby(); });
Net.on('joined', m => { A.beep(1000, 0.08); });
Net.on('left', m => { if (!Net.inGame) renderLobby(); });
Net.on('hostlost', () => { if (!Net.inGame) { alert2('방장과의 연결이 끊겼습니다.'); leaveRoom(); renderVsEntry(); } });
// 방장 측 요청 처리
Net.on('host:team', (m, from) => {
  const p = Net.players.find(x => x.id === from); if (!p) return;
  const max = TEAM_SIZES.find(s => s.id === Net.cfg.size).max / 2;
  if (Net.players.filter(x => x.team === m.team).length < max) { p.team = m.team; broadcastLobby(); }
});
Net.on('host:ready', (m, from) => { const p = Net.players.find(x => x.id === from); if (p) { p.ready = !!m.ready; broadcastLobby(); } });
Net.on('host:sig', (m, from) => { const p = Net.players.find(x => x.id === from); if (p && Array.isArray(m.sig) && m.sig.length === 28) { p.sig = m.sig; broadcastLobby(); } });
Net.on('start', m => launch('versus', m.cfg));

document.querySelectorAll('[data-bot]').forEach(b => b.onclick = () => {
  if (!Net.isHost) return;
  const c = Net.cfg, sz = TEAM_SIZES.find(s => s.id === c.size), pl = Net.players;
  if (pl.length >= sz.max) { $('vsStatus').textContent = `최대 ${sz.max}명입니다`; return; }
  const team = c.size === 'ffa' ? 'A' : b.dataset.bot;
  if (c.size !== 'ffa' && pl.filter(p => p.team === team).length >= sz.max / 2) return;
  let n = 1; while (pl.some(p => p.id === 'bot' + n)) n++;
  pl.push({ id: 'bot' + n, name: 'AI-' + n, team, bot: true, ready: true, sig: null });
  A.uiClick(); broadcastLobby();
});
document.querySelectorAll('[data-team]').forEach(b => b.onclick = () => { A.uiClick(); toHost({ t: 'team', team: b.dataset.team }); });
$('btnReady').onclick = () => { const me = Net.players.find(p => p.id === Net.myId); toHost({ t: 'ready', ready: !me?.ready }); A.uiClick(); };
$('btnStart').onclick = () => {
  const v = validate(); if (v) { $('vsStatus').textContent = v; return; }
  A.uiClick();
  const cfg = { ...Net.cfg, players: Net.players.map(p => ({ id: p.id, name: p.name, team: Net.cfg.size === 'ffa' ? p.id : p.team, sig: p.sig, bot: !!p.bot })) };
  send({ t: 'start', cfg });
};
$('btnInvite').onclick = async () => {
  const url = window.Capacitor?.isNativePlatform?.() ? '' : location.origin + location.pathname + '?room=' + Net.code;
  const text = `BLACKLINE AR 대전 초대! 코드: ${Net.code}`;
  try { if (navigator.share) { await navigator.share(url ? { title: 'BLACKLINE AR', text, url } : { title: 'BLACKLINE AR', text: text + '\nBLACKLINE AR 앱 → 대전 모드 → 참가하기에 코드를 입력하세요' }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${text}\n${url}`); $('vsStatus').textContent = '초대 링크를 복사했습니다. 메신저에 붙여넣으세요.'; }
  catch (e) { $('vsStatus').textContent = url; }
};
$('btnReg').onclick = async () => {
  A.uiClick();
  $('regState').textContent = '전면 카메라 여는 중…';
  const ok = await startSelfie($('selfie'));
  if (!ok) { $('regState').textContent = '전면 카메라 사용 불가'; return; }
  for (let i = 3; i > 0; i--) { $('regState').textContent = `상반신이 보이게 들고… ${i}`; A.beep(800, 0.06); await new Promise(r => setTimeout(r, 900)); }
  const sig = selfieSig($('selfie'));
  A.beep(1600, 0.12);
  stopSelfie();
  S.sig = sig; save();
  $('regState').textContent = '등록 완료'; $('regState').classList.add('ok');
  toHost({ t: 'sig', sig });
  startCamera([$('cam')]); // 후면 카메라 재연결
};

// ── 게임 시작/종료 ──
export const BUILD = '2.1.8';
// AR 지원 여부 진단 (설정 화면에 표시)
async function xrDiag() {
  const app = document.referrer.startsWith('android-app://') ? '앱(TWA)' : '브라우저';
  let r;
  if (!window.isSecureContext) r = '보안 주소(https) 아님';
  else if (!navigator.xr) r = 'WebXR 없음 — 이 환경은 AR 미지원';
  else { try { r = (await navigator.xr.isSessionSupported('immersive-ar')) ? '실제 공간 AR 지원 ✔' : 'AR 미지원 (ARCore·Google Play 서비스 AR 확인)'; } catch (e) { r = 'AR 차단됨: ' + (e.message || e.name); } }
  const last = localStorage.getItem('bl-xr-err');
  $('xrDiag').textContent = `버전 ${BUILD} · AR 진단: ${r} · ${app} · Chrome ${(navigator.userAgent.match(/Chrome\/(\d+)/) || [])[1] || '?'}` + (last ? ` · 마지막 AR 오류: ${last}` : '');
}
function leaveXRUi() {
  $('game').classList.remove('xr'); xrPending = null;
  startCamera([$('cam'), $('menuCam'), $('briefCam'), $('resCam')]); AR.video = $('cam'); resize();
}
let xrPending = null;
// 실제 공간 AR 시작: 카메라를 ARCore에 넘기고 바닥 인식 후 작전 개시
let xrFrames = 0, xrWatch = null, xrErrors = 0, xrMon = null, xrLastErr = '';
// 그래픽 루프 안에서 난 오류 (루프는 계속 돎) — 화면에 표시하고 기록
self.__loopErr = e => {
  xrLastErr = (e && e.message) || String(e); showErr('오류: ' + xrLastErr);
  try { localStorage.setItem('bl-xr-err', xrLastErr); } catch (_) {}
  if (XR.active && ++xrErrors > 20) fallbackClassic('AR 처리 중 오류가 반복되어 일반 모드로 전환합니다');
};
// AR 중 1초마다: 진단 표시 + 화면이 멈췄는지 감시
function xrMonitor() {
  if (!XR.active) { clearInterval(xrMon); return; }
  const st = XR.stat, el = $('xrLive');
  if (el) el.textContent = `진단 v${BUILD} · 프레임 ${st.frames} · 위치추적 ${st.poses}/${st.frames} · 바닥감지 ${st.hits} · 깊이 ${XR.depthOK ? 'O' : 'X'}` + (xrLastErr ? ' · 오류: ' + xrLastErr : '');
  const tip = $('xrTip');
  if (tip) tip.textContent = st.frames > 30 && st.poses < st.frames * 0.3 ? '위치 추적이 안 되고 있어요 — 밝은 곳에서 무늬가 있는 바닥·벽을 천천히 비춰 주세요' : '';
  if (st.frames > 0 && performance.now() - st.lastT > 4000 && !document.hidden) {
    clearInterval(xrMon);
    try { localStorage.setItem('bl-xr-err', 'AR 화면이 멈춤 (프레임 ' + st.frames + ')' + (xrLastErr ? ' ' + xrLastErr : '')); } catch (e) {}
    fallbackClassic('AR 화면이 멈춰 일반 모드로 전환합니다');
  }
}
async function launchXR(mode, arg) {
  // 이미 전체화면이면 AR 화면 전환과 충돌할 수 있어 해제
  try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {}
  stopCamera(); AR.video = null;
  $('game').classList.add('xr');
  let timedOut = false;
  // 요청 대기 중에도 '일반 모드로 하기'를 누를 수 있게 안내 패널 표시
  const req = { mode, arg }; xrPending = req; HUD_scan(true);
  try {
    const start = startXR($('game'), () => { // 사용자가 AR을 종료(뒤로 가기 등)
      clearTimeout(xrWatch);
      leaveXRUi();
      if (screen === 'game') { stopMode(); show('menu'); }
    });
    // 크롬의 AR 허용 창 / ARCore 설치 창에 응답할 시간을 충분히 준다 (60초)
    showErr('AR 허용 창이나 "Google Play 서비스 AR" 설치 창이 뜨면 허용·설치를 눌러 주세요', true);
    await Promise.race([start, new Promise((_, rej) => setTimeout(() => { timedOut = true; rej(new Error('AR 시작 시간 초과')); }, 60000))]);
    $('errBox').classList.add('hidden');
    if (xrPending !== req) { endXR(); return true; } // 기다리는 동안 일반 모드를 고름
  } catch (e) {
    console.warn('AR 시작 실패', e);
    if (xrPending !== req) return true; // 이미 일반 모드로 진행 중
    xrPending = null; HUD_scan(false);
    if (timedOut) endXR();
    $('game').classList.remove('xr');
    const why = (e.name && e.name !== 'Error' ? e.name + ': ' : '') + (e.message || e);
    try { localStorage.setItem('bl-xr-err', why); } catch (e2) {}
    showErr('실제 공간 AR을 시작하지 못해 일반 모드로 진행합니다 (' + why + ')');
    return false;
  }
  try { localStorage.removeItem('bl-xr-err'); } catch (e) {}
  $('pauseMenu').classList.add('hidden');
  xrPending = { mode, arg }; xrFrames = 0; xrErrors = 0;
  HUD_scan(true);
  // 감시: 5초 동안 AR 화면(추적 프레임)이 하나도 안 오면 일반 모드로
  clearInterval(xrMon); xrMon = setInterval(xrMonitor, 1000);
  clearTimeout(xrWatch);
  xrWatch = setTimeout(() => { if (XR.active && xrFrames < 3) { try { localStorage.setItem('bl-xr-err', 'AR 화면이 열리지 않음 — 앱 안의 브라우저가 아니라 크롬 앱에서 직접 열어 주세요'); } catch (e) {} fallbackClassic('AR 화면이 열리지 않았습니다. 크롬 앱에서 직접 열어야 AR이 됩니다. 일반 모드로 진행합니다'); } }, 12000);
  return true;
}
// AR 실패 시 일반(자이로) 모드로 바로 이어서 시작
async function fallbackClassic(msg) {
  const m = xrPending || lastMode; clearTimeout(xrWatch);
  if (msg) showErr(msg);
  // AR 종료가 응답 없어도 2초 후 강제로 진행 (먹통 방지)
  await Promise.race([endXR(), new Promise(r => setTimeout(r, 2000))]);
  if (XR.active) forceCleanupXR();
  $('game').classList.remove('xr'); xrPending = null; HUD_scan(false);
  if (screen !== 'game' || !m) return;
  stopMode();
  await startClassic(m.mode, m.arg);
}
function showErr(msg, info) {
  const el = $('errBox'); if (!el) return;
  try { const host = (XR.active || xrPending) ? $('game') : document.body; if (host && el.parentNode !== host) host.appendChild(el); } catch (e) {}
  el.textContent = msg; el.classList.remove('hidden'); el.classList.toggle('info', !!info);
  clearTimeout(showErr.t); if (!info) showErr.t = setTimeout(() => el.classList.add('hidden'), 9000);
}
window.addEventListener('error', e => showErr('오류: ' + (e.message || e.error)));
window.addEventListener('unhandledrejection', e => showErr('오류: ' + (e.reason?.message || e.reason)));
$('xrSkip').onclick = () => fallbackClassic('일반 모드로 진행합니다');
function HUD_scan(on) {
  $('xrScan').classList.toggle('hidden', !on);
}
async function launch(mode, arg) {
  show('game');
  const otherHumans = mode === 'versus' && arg?.players?.some(p => !p.bot && p.id !== Net.myId);
  if (XR.supported && +S.xr && !otherHumans && !XR.session) {
    // 매번 선택: AR 버튼 탭이 곧 AR 시작 허가(사용자 동작)가 된다
    const useAR = await new Promise(res => {
      const last = localStorage.getItem('bl-xr-err');
      $('xcErr').textContent = last ? '지난번 AR 실패 원인: ' + last : ''; $('xcErr').classList.toggle('hidden', !last);
      $('xrChoice').classList.remove('hidden');
      $('xcAR').onclick = () => { $('xrChoice').classList.add('hidden'); res(true); };
      $('xcNormal').onclick = () => { $('xrChoice').classList.add('hidden'); res(false); };
    });
    if (useAR && await launchXR(mode, arg)) { G.app = App; lastMode = { mode, arg }; return; }
  }
  await startClassic(mode, arg);
}
async function startClassic(mode, arg) {
  // 전면 카메라 사용 후 후면 스트림이 끊겼으면 재연결
  if (AR.track && AR.track.readyState === 'ended') { AR.stream = null; }
  await startCamera([$('cam')]);
  AR.video = $('cam');
  resize();
  $('pauseMenu').classList.add('hidden');
  startMode(mode, arg);
  G.app = App; lastMode = { mode, arg };
}
let lastMode = null;
function result(r) {
  stopMode();
  S.xp += r.xp || 0;
  let unlockMsg = '';
  if (r.mode === 'story' && r.win && r.chapter > S.progress) {
    S.progress = r.chapter;
    const un = Object.values(WEAPONS).filter(w => w.unlock === r.chapter).map(w => w.name);
    if (un.length) unlockMsg = `신규 무기 해금: ${un.join(', ')}`;
  }
  save();
  const t = $('resTitle'); t.textContent = r.title || (r.win ? '승리' : '패배'); t.className = r.win ? 'win' : 'lose';
  const mm = Math.floor(r.time / 60), ss = Math.floor(r.time % 60);
  let html = '';
  if (r.versus) {
    html = `<table><tr><th>플레이어</th><th>${r.ffa ? '' : '팀'}</th><th>킬</th><th>데스</th></tr>` +
      r.table.map(p => `<tr><td>${esc(p.name)}${p.id === Net.myId ? ' (나)' : ''}</td><td style="color:${r.ffa ? '#fff' : p.team === 'A' ? 'var(--a)' : 'var(--b)'}">${r.ffa ? '' : p.team === 'A' ? '알파' : '브라보'}</td><td>${p.kills}</td><td>${p.deaths}</td></tr>`).join('') + '</table>';
    html += `<div><small>명중률</small><b>${r.acc}%</b></div><div><small>헤드샷</small><b>${r.heads}</b></div><div><small>경험치</small><b>+${r.xp}</b></div>`;
  } else {
    html = [['처치', r.kills], ['명중률', r.acc + '%'], ['헤드샷', r.heads], ['시간', `${mm}:${String(ss).padStart(2, '0')}`], ['경험치', '+' + r.xp], ['계급', rankOf(S.xp)]]
      .map(([l, v]) => `<div><small>${l}</small><b>${v}</b></div>`).join('');
    if (r.reason) html += `<div style="flex-basis:100%;color:var(--b)">${esc(r.reason)}</div>`;
  }
  if (unlockMsg) html += `<div style="flex-basis:100%;color:var(--acc2)">${esc(unlockMsg)}</div>`;
  $('resStats').innerHTML = html;
  const next = $('btnResNext');
  if (r.mode === 'story') {
    const nextCh = r.win ? CHAPTERS.find(c => c.id === r.chapter + 1) : CHAPTERS.find(c => c.id === r.chapter);
    next.textContent = r.win ? (nextCh ? '다음 작전' : '엔딩 — 메뉴로') : '재도전';
    next.onclick = () => { A.uiClick(); if (nextCh) briefing(nextCh.id); else show('menu'); };
    if (r.win && !nextCh) $('resStats').insertAdjacentHTML('beforeend', '<div style="flex-basis:100%;font-size:15px;color:#cfd8de">흑사단은 무너졌다. 하지만 미라지 기술의 설계도는 아직 어딘가에 있다… — 레이븐 1, 수고했다.</div>');
  } else if (r.mode === 'versus') {
    next.textContent = '로비로';
    next.onclick = () => { A.uiClick(); show('versus'); if (Net.peer) { for (const p of Net.players) if (!p.host) p.ready = false; openLobby(Net.code); if (Net.isHost) broadcastLobby(); } else renderVsEntry(); };
  } else {
    next.textContent = '스토리 시작';
    next.onclick = () => { A.uiClick(); renderChapters(); show('story'); };
  }
  $('btnResMenu').onclick = () => { A.uiClick(); if (Net.peer && r.mode === 'versus') leaveRoom(); show('menu'); };
  show('result');
}

// ── 터치 조작 ──
const fires = new Set();
for (const id of ['fireL', 'fireR']) {
  const b = $(id);
  b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); fires.add(e.pointerId); b.classList.add('on'); Gun.trigger(true); });
  const up = e => { fires.delete(e.pointerId); b.classList.remove('on'); if (!fires.size) Gun.trigger(false); };
  b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
}
// 오른쪽 사격 버튼은 누른 채 드래그하면 미세 조준 (CoD 모바일 방식)
let fireDrag = null;
$('fireR').addEventListener('pointermove', e => {
  if (!fires.has(e.pointerId)) return;
  if (fireDrag && fireDrag.id === e.pointerId) look(e.clientX - fireDrag.x, e.clientY - fireDrag.y);
  fireDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
$('fireR').addEventListener('pointerup', () => { fireDrag = null; });
function look(dx, dy) {
  const k = 0.0035 * S.sens / (AR.zoom || 1);
  AR.dragYaw -= dx * k; AR.dragPitch = Math.max(-1.2, Math.min(1.2, AR.dragPitch - dy * k));
}
const lp = $('lookPad'); let lpId = null, lx = 0, ly = 0;
lp.addEventListener('pointerdown', e => { if (lpId !== null) return; lpId = e.pointerId; lx = e.clientX; ly = e.clientY; lp.setPointerCapture(e.pointerId); });
lp.addEventListener('pointermove', e => { if (e.pointerId !== lpId) return; look(e.clientX - lx, e.clientY - ly); lx = e.clientX; ly = e.clientY; });
const lpUp = e => { if (e.pointerId === lpId) lpId = null; };
lp.addEventListener('pointerup', lpUp); lp.addEventListener('pointercancel', lpUp);

const tap = (id, fn) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); fn(); });
tap('btnAds', () => { Gun.setAds(!Gun.ads); $('btnAds').classList.toggle('on', Gun.ads); });
tap('btnReload', () => Gun.reload());
tap('btnSwap', () => { Gun.swap(); $('btnAds').classList.remove('on'); });
tap('btnNade', () => nade());
document.querySelector('.hud-br').style.pointerEvents = 'auto';
document.querySelector('.hud-br').addEventListener('pointerdown', e => { e.stopPropagation(); Gun.cycleMode(); });
const act = $('btnAct');
act.addEventListener('pointerdown', e => { e.preventDefault(); act.setPointerCapture(e.pointerId); App.actHeld = true; act.classList.add('on'); });
const actUp = () => { App.actHeld = false; act.classList.remove('on'); };
act.addEventListener('pointerup', actUp); act.addEventListener('pointercancel', actUp);

$('btnPause').onclick = () => { if (G.mode === 'versus') { $('pauseMenu').classList.toggle('hidden'); return; } G.paused = true; Gun.trigger(false); $('pauseMenu').classList.remove('hidden'); };
$('btnResume').onclick = () => { G.paused = false; $('pauseMenu').classList.add('hidden'); };
$('btnRecenter').onclick = () => { recenter(); A.beep(1200, 0.08); };
$('btnQuit').onclick = () => {
  $('pauseMenu').classList.add('hidden'); G.paused = false;
  if (G.mode === 'versus') { stopMode(); leaveRoom(); show('menu'); return; }
  stopMode(); show('menu');
};

// 데스크톱 테스트용 키보드/마우스
addEventListener('keydown', e => {
  if (screen !== 'game' || e.repeat) return;
  if (e.code === 'Space') { App._kb = true; Gun.trigger(true); }
  if (e.code === 'KeyR') Gun.reload();
  if (e.code === 'KeyQ') Gun.swap();
  if (e.code === 'KeyG') nade();
  if (e.code === 'KeyE') App.actHeld = true;
  if (e.code === 'KeyB') Gun.cycleMode();
  if (e.code === 'ShiftLeft') Gun.setAds(!Gun.ads);
});
addEventListener('keyup', e => { if (e.code === 'Space') { App._kb = false; Gun.trigger(false); } if (e.code === 'KeyE') App.actHeld = false; });
lp.addEventListener('contextmenu', e => { e.preventDefault(); Gun.setAds(!Gun.ads); });
lp.addEventListener('mousedown', e => { if (e.button === 0 && e.shiftKey) Gun.trigger(true); });
addEventListener('mouseup', () => { if (!fires.size && screen === 'game' && !App._kb) Gun.trigger(false); });

// 탭 전환 시 일시정지
document.addEventListener('visibilitychange', () => { if (document.hidden && screen === 'game' && G.mode !== 'versus') { G.paused = true; Gun.trigger(false); $('pauseMenu').classList.remove('hidden'); } });

// ── 루프 ──
let prev = performance.now();
function loop(now, frame) {
  try { loopInner(now, frame); }
  catch (e) {
    console.error(e); showErr('오류: ' + e.message);
    if (XR.active && ++xrErrors > 20) fallbackClassic('AR 처리 중 오류가 반복되어 일반 모드로 전환합니다');
  }
}
function loopInner(now, frame) {
  const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
  if (screen !== 'game') return;
  const t = now / 1000;
  updateOrientation(W.cam, dt);
  if (XR.active) { if (frame) xrFrames++; xrFrame(frame, dt); }
  if (xrPending) {
    if (!floorReady()) { render(t); return; }
    // 바닥 인식 완료 → 작전 개시
    const { mode, arg } = xrPending; xrPending = null; XR.scanning = false; HUD_scan(false);
    if (XR.reticle) XR.reticle.visible = false;
    A.beep(1400, 0.12);
    startMode(mode, arg);
  }
  if (!G.running) { render(t); return; } // 작전 시작 전·전환 중에는 그리기만
  if (!G.paused) { Gun.update(dt, t); updateMode(dt, t); updateFx(dt); }
  render(t);
}

if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.Capacitor?.isNativePlatform?.()) {
  const hadCtl = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  // 새 버전이 설치되면 (게임 중이 아닐 때) 자동으로 새로고침
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadCtl && screen !== 'game') location.reload(); });
}
window.__BL = { G, Gun, AR, W, Net, Det, launch, S }; // 디버그용
