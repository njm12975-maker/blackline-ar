// HUD: 체력/탄약/레이더/킬피드/히트마커/피격 방향/사람 인식 박스
import { v2s } from './ar.js';
import * as A from './audio.js';

const $ = id => document.getElementById(id);
export const H = {};
export function initHud() {
  for (const id of ['hpFill', 'hpTxt', 'apFill', 'weapName', 'ammoMag', 'ammoRes', 'fireMode', 'nades', 'cross', 'hitmark', 'dmgDirs', 'dmgVignette',
    'killfeed', 'center-msg', 'toast', 'objective', 'scoreBar', 'timer', 'radar', 'fx', 'tutBox', 'progressRing', 'btnAct'])
    H[id] = $(id);
  H.rctx = H.radar.getContext('2d');
  H.fctx = H.fx.getContext('2d');
  resizeFx(); addEventListener('resize', resizeFx);
}
function resizeFx() { const d = Math.min(devicePixelRatio, 2); H.fx.width = innerWidth * d; H.fx.height = innerHeight * d; H.fctx.setTransform(d, 0, 0, d, 0, 0); }

let last = {};
export function setHp(hp, max = 100, armor = 0) {
  if (last.hp === hp && last.ar === armor) return; last.hp = hp; last.ar = armor;
  H.hpFill.style.width = Math.max(0, hp / max * 100) + '%';
  H.hpFill.classList.toggle('low', hp / max < 0.3);
  H.hpTxt.textContent = Math.max(0, Math.ceil(hp));
  H.apFill.style.width = armor + '%';
  H.dmgVignette.style.opacity = hp / max < 0.3 ? 0.45 + Math.sin(performance.now() / 200) * 0.1 : 0;
}
export function setAmmo(gun) {
  const s = gun.s, k = `${s.id}|${s.mag}|${s.res}|${gun.modeName}|${gun.nades}|${gun.reloading}`;
  if (last.ammo === k) return; last.ammo = k;
  H.weapName.textContent = s.w.name + (gun.reloading ? ' · 재장전' : '');
  H.ammoMag.textContent = s.mag; H.ammoMag.classList.toggle('low', s.mag <= Math.ceil(s.w.mag * 0.25));
  H.ammoRes.textContent = s.res > 999 ? '∞' : s.res;
  H.fireMode.textContent = gun.modeName;
  H.nades.textContent = '◆'.repeat(gun.nades) || '—';
}
export function setCross(spreadPx, state) {
  H.cross.style.setProperty('--s', (8 + spreadPx) + 'px');
  H.cross.className = state || '';
}
export function hitmarker(head, kill) {
  const h = H.hitmark; h.className = ''; void h.offsetWidth;
  h.className = 'on' + (head ? ' head' : '') + (kill ? ' kill' : '');
}
export function damageDir(angle) { // 라디안, 0 = 정면, + = 왼쪽
  const d = document.createElement('div'); d.className = 'ddir';
  d.style.transform = `rotate(${-angle}rad)`;
  H.dmgDirs.appendChild(d); setTimeout(() => d.remove(), 1200);
  H.dmgVignette.style.opacity = 0.7; setTimeout(() => { H.dmgVignette.style.opacity = 0; }, 160);
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function killfeed(a, weapon, b, ta = 'a', tb = 'b', head = false) {
  const d = document.createElement('div');
  d.innerHTML = `<span class="k${ta}">${esc(a)}</span><span class="kw">${esc(weapon)}${head ? ' ⌖' : ''}</span><span class="k${tb}">${esc(b)}</span>`;
  H.killfeed.prepend(d); setTimeout(() => d.remove(), 5000);
  while (H.killfeed.children.length > 5) H.killfeed.lastChild.remove();
}
let msgT;
export function centerMsg(text, sub = '', ms = 1800) {
  H['center-msg'].innerHTML = esc(text) + (sub ? `<small>${esc(sub)}</small>` : '');
  clearTimeout(msgT); if (ms) msgT = setTimeout(() => { H['center-msg'].innerHTML = ''; }, ms);
}
let toastT;
export function toast(text, ms = 1400) {
  H.toast.textContent = text; clearTimeout(toastT); toastT = setTimeout(() => { H.toast.textContent = ''; }, ms);
}
export function objective(html) { H.objective.innerHTML = html; }
export function tut(html) { H.tutBox.style.display = html ? 'block' : 'none'; typeInto(H.tutBox, html || ''); }

// ── 타자기 자막 ('띠리리리' 전자음) ──
const typing = new WeakMap();
export function typeInto(el, html, speed = 26, onDone) {
  const prev = typing.get(el); if (prev) clearInterval(prev);
  if (!html) { el.innerHTML = ''; return; }
  // 태그는 한 번에, 글자는 하나씩
  const tokens = html.match(/<[^>]+>|&[a-z#0-9]+;|[\s\S]/g) || [];
  let i = 0, out = '';
  el.innerHTML = '<span class="caret"></span>';
  const id = setInterval(() => {
    let n = 0;
    while (i < tokens.length && n < 1) {
      const t = tokens[i++]; out += t;
      if (t[0] !== '<' && t.trim()) { n++; A.blip(t); }
    }
    el.innerHTML = out + (i < tokens.length ? '<span class="caret"></span>' : '');
    if (i >= tokens.length) { clearInterval(id); typing.delete(el); onDone?.(); }
  }, speed);
  typing.set(el, id);
}
const cq = []; let cBusy = false, cHide;
export function comms(text, who = '오버로드') {
  cq.push([text, who]); if (cq.length > 3) cq.shift();
  if (!cBusy) nextComms();
}
function nextComms() {
  const m = cq.shift(); const box = document.getElementById('comms');
  if (!m) { cBusy = false; cHide = setTimeout(() => { box.classList.remove('on'); A.commsClose(); }, 2600); return; }
  cBusy = true; clearTimeout(cHide);
  if (!box.classList.contains('on')) { box.classList.add('on'); A.commsOpen(); }
  box.querySelector('b').textContent = m[1];
  typeInto(box.querySelector('p'), esc(m[0]), 30, () => setTimeout(nextComms, 900 + m[0].length * 25));
}
export function clearComms() { cq.length = 0; cBusy = false; clearTimeout(cHide); const b = document.getElementById('comms'); if (b) { b.classList.remove('on'); typeInto(b.querySelector('p'), ''); } }
export function timer(sec) {
  sec = Math.max(0, Math.ceil(sec));
  H.timer.textContent = String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}
export function scoreBar(html) { H.scoreBar.innerHTML = html; }
export function progress(k, label = '') {
  H.progressRing.style.display = k == null ? 'none' : 'block';
  if (k != null) { H.progressRing.querySelector('circle').style.strokeDashoffset = 276.5 * (1 - k); H.progressRing.querySelector('span').textContent = label; }
}

// 레이더 (CoD 스타일 미니맵: 위쪽 = 바라보는 방향)
export function radar(camYaw, blips, range = 30) {
  const g = H.rctx, R = 100;
  g.clearRect(0, 0, 200, 200);
  g.save(); g.translate(R, R);
  g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 1.5;
  for (const r of [33, 66]) { g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }
  // 시야 부채꼴
  g.fillStyle = 'rgba(255,255,255,.08)'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 98, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); g.fill();
  const sweep = (performance.now() / 1000 * 2) % (Math.PI * 2);
  const gr = g.createConicGradient ? g.createConicGradient(sweep - Math.PI / 2, 0, 0) : null;
  if (gr) { gr.addColorStop(0, 'rgba(255,90,31,.25)'); gr.addColorStop(0.12, 'rgba(255,90,31,0)'); gr.addColorStop(1, 'rgba(255,90,31,0)'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 98, 0, 7); g.fill(); }
  for (const b of blips) {
    const ang = b.yaw - camYaw, d = Math.min(1, b.dist / range) * 92;
    const x = -Math.sin(ang) * d, y = -Math.cos(ang) * d;
    g.fillStyle = b.color || '#ff4646';
    g.beginPath();
    if (b.shape === 'sq') g.rect(x - 7, y - 7, 14, 14); else g.arc(x, y, b.big ? 9 : 6, 0, 7);
    g.fill();
    if (b.dist > range) { g.strokeStyle = b.color; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 9, 0, 7); g.stroke(); }
  }
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.fill();
  g.restore();
}

// 화면 가장자리 적 위치 표시(화면 밖 적) + 대전 모드 사람 박스
export function clearFx() { H.fctx.clearRect(0, 0, innerWidth, innerHeight); }
export function edgeArrow(angle, color = '#ff4646') {
  const g = H.fctx, cx = innerWidth / 2, cy = innerHeight / 2, r = Math.min(cx, cy) - 40;
  const x = cx - Math.sin(angle) * r, y = cy - Math.cos(angle) * r * 0.85;
  g.save(); g.translate(x, y); g.rotate(-angle); g.fillStyle = color; g.globalAlpha = 0.8;
  g.beginPath(); g.moveTo(0, -14); g.lineTo(10, 6); g.lineTo(-10, 6); g.fill(); g.restore();
}
export function worldLabel(x, y, text, color = '#fff') {
  const g = H.fctx; g.font = '600 13px Rajdhani, sans-serif'; g.textAlign = 'center';
  g.fillStyle = 'rgba(0,0,0,.55)'; const w = g.measureText(text).width + 10; g.fillRect(x - w / 2, y - 14, w, 18);
  g.fillStyle = color; g.fillText(text, x, y);
}
export function hpBar(x, y, k, color = '#ff4646') {
  const g = H.fctx; g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(x - 22, y, 44, 5); g.fillStyle = color; g.fillRect(x - 22, y, 44 * Math.max(0, k), 5);
}
export function personBox(box, { color = '#ff4646', label = '', locked = false } = {}) {
  const [x0, y0] = v2s(box[0], box[1]), [x1, y1] = v2s(box[0] + box[2], box[1] + box[3]);
  const g = H.fctx, L = Math.min(22, (x1 - x0) / 4);
  g.strokeStyle = color; g.lineWidth = locked ? 3 : 2; g.globalAlpha = locked ? 1 : 0.75;
  g.beginPath();
  for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) { g.moveTo(x + dx * L, y); g.lineTo(x, y); g.lineTo(x, y + dy * L); }
  g.stroke(); g.globalAlpha = 1;
  if (label) worldLabel((x0 + x1) / 2, y0 - 6, label, color);
  // 머리 영역 표시
  if (locked) { g.strokeStyle = 'rgba(255,211,77,.6)'; g.lineWidth = 1; g.strokeRect(x0 + (x1 - x0) * 0.3, y0, (x1 - x0) * 0.4, (y1 - y0) * 0.17); }
}
