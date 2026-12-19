// BLACKLINE AR — 사운드 엔진
// 외부 음원 없이 WebAudio로 실시간 합성합니다.
// 총성 = 초음속 크랙 + 화약 폭발(바디) + 저역 충격(썸프) + 기계음 + 야외 잔향(슬랩백)

let ctx, master, comp, revSend, rev, noiseBuf, volume = 0.9;
const R = (a, b) => a + Math.random() * (b - a);

export function initAudio() {
  if (ctx) { ctx.resume(); return ctx; }
  ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 6;
  comp.attack.value = 0.001; comp.release.value = 0.12;
  master = ctx.createGain(); master.gain.value = volume;
  master.connect(comp); comp.connect(ctx.destination);

  // 야외 잔향: 초기 반사(건물 벽) + 긴 꼬리
  rev = ctx.createConvolver();
  rev.buffer = makeIR(2.4);
  revSend = ctx.createGain(); revSend.gain.value = 0.55;
  const revLP = ctx.createBiquadFilter(); revLP.type = 'lowpass'; revLP.frequency.value = 3200;
  revSend.connect(rev); rev.connect(revLP); revLP.connect(master);

  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // iOS 무음 해제
  const o = ctx.createOscillator(), g = ctx.createGain(); g.gain.value = 0;
  o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.05);
  return ctx;
}
export function setVolume(v) { volume = v; if (master) master.gain.value = v; }
export const now = () => ctx ? ctx.currentTime : 0;

function makeIR(sec) {
  const sr = ctx.sampleRate, len = sr * sec;
  const b = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    // 초기 반사 몇 개 (주변 건물에서 되돌아오는 슬랩)
    const taps = [0.023, 0.041, 0.067, 0.11, 0.16, 0.23, 0.31];
    taps.forEach((t, i) => {
      const at = Math.floor((t + R(-0.004, 0.004)) * sr);
      const amp = 0.7 / (i + 1.3) * (c ? R(0.7, 1) : R(0.7, 1));
      for (let k = 0; k < 220; k++) d[at + k] += (Math.random() * 2 - 1) * amp * Math.exp(-k / 50);
    });
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      d[i] += (Math.random() * 2 - 1) * Math.pow(1 - t / sec, 3.2) * 0.32 * Math.exp(-t * 1.4);
    }
  }
  return b;
}

function noise(t, dur, { type = 'bandpass', f = 1000, q = 1, gain = 1, attack = 0.0005, decay = dur, dest, f2, curve = 'exp', rate = 1 } = {}) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = rate;
  const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
  if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  else g.gain.linearRampToValueAtTime(0, t + decay);
  s.connect(fl); fl.connect(g); g.connect(dest || master);
  s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  return g;
}
function tone(t, dur, { f = 440, f2, type = 'sine', gain = 0.5, attack = 0.001, dest } = {}) {
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(dest || master); o.start(t); o.stop(t + dur + 0.05);
}
let shaper;
function grit() {
  if (shaper) return shaper;
  shaper = ctx.createWaveShaper();
  const n = 1024, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = i / n * 2 - 1; c[i] = Math.tanh(x * 3.2); }
  shaper.curve = c; shaper.oversample = '2x';
  const g = ctx.createGain(); g.gain.value = 0.6; shaper.connect(g); g.connect(master);
  const s = ctx.createGain(); s.gain.value = 0.5; shaper.connect(s); s.connect(revSend);
  return shaper;
}

// 총성: gunsfx.js에서 총기별로 미리 합성한 버퍼를 재생
import { buildBank, specOf } from './gunsfx.js';
let bank = null;
export const GUN_SFX = { rifle: 1, ak: 1, smg: 1, shotgun: 1, sniper: 1, lmg: 1, pistol: 1, deagle: 1 };
function playShot(kind, { gain = 1, delay = 0, lp = 0, pan = 0, rev = 1 } = {}) {
  if (!bank) bank = buildBank(ctx);
  const vs = bank[kind] || bank.rifle, sp = specOf(kind);
  const src = ctx.createBufferSource(); src.buffer = vs[Math.floor(Math.random() * vs.length)];
  src.playbackRate.value = R(0.97, 1.03);
  let node = src;
  if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; node.connect(f); node = f; }
  const g = ctx.createGain(); g.gain.value = sp.gain * gain; node.connect(g);
  const pn = ctx.createStereoPanner(); pn.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(pn); pn.connect(master);
  const s = ctx.createGain(); s.gain.value = 0.45 * sp.rev * rev; g.connect(s); s.connect(revSend);
  src.start(ctx.currentTime + 0.002 + delay);
}

// 플레이어 본인 총성 (가까움, 풀레인지)
export function gunshot(kind = 'rifle') {
  if (!ctx) return;
  playShot(kind);
  punch(kind);
}
// 쏘는 사람 귀에 느껴지는 몸통 충격(서브 베이스 킥) + 실내 벽 반사 — 폰 스피커에서도 묵직하게
const PUNCH = { // [시작Hz, 끝Hz, 길이, 세기, 실내반사]
  pistol: [150, 55, 0.09, 0.55, 0.35], deagle: [120, 40, 0.16, 0.95, 0.5], smg: [170, 65, 0.06, 0.4, 0.25],
  rifle: [140, 48, 0.1, 0.65, 0.4], ak: [120, 42, 0.13, 0.8, 0.45], lmg: [130, 45, 0.11, 0.7, 0.4],
  shotgun: [95, 32, 0.24, 1.1, 0.6], sniper: [105, 30, 0.26, 1.2, 0.65],
};
function punch(kind) {
  const [f0, f1, d, a, room] = PUNCH[kind] || PUNCH.rifle, t = ctx.currentTime + 0.002;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + d);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(a, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  const sh = ctx.createWaveShaper(); const c = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 128 - 1; c[i] = Math.tanh(x * 2.2); } sh.curve = c;
  o.connect(g); g.connect(sh); sh.connect(master); o.start(t); o.stop(t + d + 0.02);
  // 짧은 고역 '딱' (공이·격발 순간)
  noise(t, 0.012, { type: 'highpass', f: 2500, gain: 0.35 * a, decay: 0.01 });
  // 실내 벽 반사 2회 (방·복도에서 쏘는 느낌)
  for (const [dl, k] of [[0.028, 1], [0.061, 0.5]]) noise(t + dl, 0.05, { type: 'bandpass', f: 900, q: 0.8, gain: room * 0.35 * k, decay: 0.045 });
}

// 적/상대 총성 — 거리 지연(음속), 고역 감쇠, 방향
export function remoteShot(kind = 'rifle', dist = 15, pan = 0) {
  if (!ctx) return;
  const att = Math.min(1, 6 / Math.max(dist, 3));
  playShot(kind, { gain: 0.25 + att * 0.6, delay: Math.min(dist / 343, 0.25), lp: 2500 + 9000 * att, pan, rev: 1.6 - att * 0.6 });
}

// 총알이 귀 옆을 스치는 소리
export function whizz(pan = 0) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const pn = ctx.createStereoPanner(); pn.pan.value = pan; pn.connect(master);
  noise(t, 0.12, { type: 'bandpass', f: 5200, f2: 1600, q: 4, gain: 0.7, attack: 0.02, decay: 0.12, dest: pn });
  tone(t, 0.1, { f: 2600, f2: 900, gain: 0.08, dest: pn });
}

export function casing(delay = 0.45) {
  if (!ctx) return;
  const t = ctx.currentTime + delay + R(0, 0.12);
  for (let i = 0; i < 3; i++) {
    const tt = t + i * R(0.06, 0.13);
    const a = 0.06 / (i + 1);
    tone(tt, 0.09, { f: R(5200, 7400), gain: a });
    tone(tt, 0.06, { f: R(3100, 4200), gain: a * 0.6 });
  }
}
export function shellDrop() { // 산탄총 탄피
  if (!ctx) return;
  const t = ctx.currentTime + 0.5;
  noise(t, 0.05, { type: 'bandpass', f: 900, q: 2, gain: 0.25, decay: 0.05 });
  noise(t + 0.12, 0.04, { type: 'bandpass', f: 1100, q: 2, gain: 0.12, decay: 0.04 });
}

function clank(t, f = 2400, g = 0.35) {
  noise(t, 0.04, { type: 'bandpass', f, q: 2.5, gain: g, decay: 0.04 });
  tone(t, 0.07, { f: f * 0.78, type: 'triangle', gain: g * 0.18 });
  tone(t, 0.05, { f: f * 1.63, gain: g * 0.08 });
}
export function dryFire() { if (ctx) clank(ctx.currentTime, 3800, 0.25); }

// 재장전 시퀀스 (무기 종류별)
export function reload(kind, dur) {
  if (!ctx) return;
  const t = ctx.currentTime;
  if (kind === 'shotgun') {
    const n = Math.max(1, Math.round(dur / 0.45));
    for (let i = 0; i < n; i++) { clank(t + 0.2 + i * 0.45, 1400, 0.3); noise(t + 0.25 + i * 0.45, 0.06, { type: 'lowpass', f: 700, gain: 0.3, decay: 0.06 }); }
    pump(t + dur - 0.35);
    return;
  }
  if (kind === 'sniper') {
    clank(t + 0.15, 2000, 0.3); clank(t + 0.3, 1600, 0.3);
    clank(t + dur * 0.55, 1900, 0.4);
    clank(t + dur - 0.4, 2600, 0.35); clank(t + dur - 0.22, 2200, 0.4);
    return;
  }
  // 탄창식
  clank(t + 0.12, 1800, 0.35);                       // 탄창 멈치
  noise(t + 0.18, 0.12, { type: 'bandpass', f: 1200, q: 1, gain: 0.18, decay: 0.12 }); // 탄창 빠짐
  noise(t + dur * 0.5, 0.06, { type: 'bandpass', f: 900, q: 1.5, gain: 0.22, decay: 0.06 }); // 새 탄창 접촉
  clank(t + dur * 0.58, 2100, 0.5);                  // 탄창 결합
  clank(t + dur - 0.28, 2700, 0.4);                  // 장전손잡이 당김
  clank(t + dur - 0.14, 3200, 0.5);                  // 노리쇠 전진
}
export function pump(t) {
  t = t ?? ctx.currentTime;
  noise(t, 0.09, { type: 'bandpass', f: 1100, q: 1.2, gain: 0.45, decay: 0.09, f2: 700 });
  clank(t + 0.08, 1500, 0.45);
  noise(t + 0.16, 0.08, { type: 'bandpass', f: 1300, q: 1.2, gain: 0.45, decay: 0.08, f2: 1900 });
  clank(t + 0.24, 2000, 0.5);
}
export function boltCycle() {
  const t = ctx.currentTime + 0.25;
  clank(t, 2000, 0.35); clank(t + 0.15, 1600, 0.35); clank(t + 0.32, 2300, 0.35); clank(t + 0.45, 2700, 0.4);
}
export function swapSfx() {
  if (!ctx) return;
  const t = ctx.currentTime;
  noise(t, 0.12, { type: 'bandpass', f: 600, q: 0.8, gain: 0.2, decay: 0.12 });
  clank(t + 0.18, 2200, 0.3);
}
export function adsSfx() { if (ctx) noise(ctx.currentTime, 0.08, { type: 'bandpass', f: 500, q: 0.7, gain: 0.12, decay: 0.08 }); }

// 명중 피드백
export function hitTick(head = false, kill = false) {
  if (!ctx) return;
  const t = ctx.currentTime;
  noise(t, 0.03, { type: 'highpass', f: 3000, gain: 0.35, decay: 0.03 });
  tone(t, 0.05, { f: 1500, f2: 900, type: 'square', gain: 0.06 });
  if (head) { tone(t + 0.01, 0.35, { f: 2600, gain: 0.18 }); tone(t + 0.01, 0.3, { f: 3900, gain: 0.07 }); }
  if (kill) { tone(t + 0.04, 0.18, { f: 700, f2: 500, type: 'triangle', gain: 0.25 }); }
}
export function impactFlesh(dist = 10) {
  if (!ctx) return;
  const t = ctx.currentTime + Math.min(dist / 343, 0.2), a = Math.min(1, 5 / dist);
  noise(t, 0.07, { type: 'lowpass', f: 700, gain: 0.7 * a, decay: 0.07 });
  tone(t, 0.08, { f: 160, f2: 60, gain: 0.4 * a });
}
export function impactMetal(dist = 10) {
  if (!ctx) return;
  const t = ctx.currentTime + Math.min(dist / 343, 0.2), a = Math.min(1, 6 / dist);
  tone(t, 0.25, { f: R(1800, 2600), gain: 0.18 * a }); tone(t, 0.2, { f: R(3200, 4800), gain: 0.08 * a });
  noise(t, 0.03, { type: 'highpass', f: 2500, gain: 0.4 * a, decay: 0.03 });
}
export function ricochet() {
  if (!ctx) return;
  const t = ctx.currentTime + R(0, 0.1);
  tone(t, 0.35, { f: R(2400, 3600), f2: R(700, 1100), gain: 0.12 });
  noise(t, 0.3, { type: 'bandpass', f: 3000, f2: 900, q: 6, gain: 0.15, decay: 0.3 });
}

export function explosion(dist = 8) {
  if (!ctx) return;
  const t = ctx.currentTime + Math.min(dist / 343, 0.2), a = Math.min(1.2, 8 / Math.max(dist, 2));
  const send = ctx.createGain(); send.gain.value = 1.4; send.connect(revSend);
  const dry = ctx.createGain(); dry.gain.value = a; dry.connect(master); dry.connect(send);
  const g = grit();
  noise(t, 0.02, { type: 'highpass', f: 1500, gain: 1.8, decay: 0.02, dest: dry });
  noise(t, 1.6, { type: 'lowpass', f: 2200, f2: 90, gain: 2.4, attack: 0.004, decay: 1.6, dest: dry });
  noise(t, 0.5, { type: 'bandpass', f: 400, q: 0.6, gain: 2 * a, decay: 0.5, dest: g });
  tone(t, 0.9, { f: 75, f2: 22, gain: 1.4, dest: dry });
  tone(t, 0.4, { f: 140, f2: 40, type: 'triangle', gain: 0.5, dest: dry });
  for (let i = 0; i < 14; i++) // 파편/잔해 떨어지는 소리
    noise(t + R(0.15, 1.4), 0.03, { type: 'bandpass', f: R(1500, 5000), q: 3, gain: R(0.03, 0.1) * a, decay: 0.03 });
}
export function pinPull() { if (ctx) { const t = ctx.currentTime; clank(t, 3400, 0.25); tone(t + 0.12, 0.2, { f: 4200, gain: 0.05 }); } }
export function nadeBounce() { if (ctx) { clank(ctx.currentTime, 900, 0.3); } }

export function hurt() {
  if (!ctx) return;
  const t = ctx.currentTime;
  noise(t, 0.12, { type: 'lowpass', f: 500, gain: 0.8, decay: 0.12 });
  tone(t, 0.15, { f: 110, f2: 50, gain: 0.6 });
}
let hbT = 0;
export function heartbeat() {
  if (!ctx || ctx.currentTime < hbT) return;
  const t = ctx.currentTime; hbT = t + 0.85;
  tone(t, 0.12, { f: 60, f2: 35, gain: 0.6 }); tone(t + 0.22, 0.1, { f: 55, f2: 32, gain: 0.45 });
}
export function beep(f = 880, d = 0.08, g = 0.15) { if (ctx) tone(ctx.currentTime, d, { f, gain: g, type: 'square' }); }
export function uiClick() { if (ctx) { tone(ctx.currentTime, 0.04, { f: 1800, gain: 0.05, type: 'square' }); } }
export function radio() { // 무전 노이즈
  if (!ctx) return;
  const t = ctx.currentTime;
  noise(t, 0.18, { type: 'bandpass', f: 2200, q: 0.8, gain: 0.12, decay: 0.18, curve: 'lin' });
  tone(t, 0.06, { f: 1400, gain: 0.05, type: 'square' });
}
export function droneHum() { // 드론 루프 — {stop, set(dist,pan)}
  if (!ctx) return null;
  const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 180;
  const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 186;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
  const g = ctx.createGain(); g.gain.value = 0;
  const pn = ctx.createStereoPanner();
  o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(pn); pn.connect(master);
  o.start(); o2.start();
  return {
    set(dist, pan) { g.gain.setTargetAtTime(Math.min(0.08, 0.5 / Math.max(dist, 1)), ctx.currentTime, 0.1); pn.pan.setTargetAtTime(pan, ctx.currentTime, 0.1); },
    stop() { g.gain.setTargetAtTime(0, ctx.currentTime, 0.05); setTimeout(() => { o.stop(); o2.stop(); }, 300); }
  };
}

// 무전 자막: 음성 대신 자막이 타자기처럼 나오며 '띠리리리' 전자음
let commsOn = true, onSay = null;
export function setVoice(v) { commsOn = v; }      // 설정: 무전 전자음 켜기/끄기
export function setSayHandler(fn) { onSay = fn; }
export function say(text, who) { onSay?.(text, who); }
let lastBlip = 0;
export function blip(ch) { // 글자 하나 = 짧은 전자음
  if (!ctx || !commsOn) return;
  const t = ctx.currentTime;
  if (t - lastBlip < 0.028) return; lastBlip = t;
  const pitches = [1880, 2100, 2350, 1980];
  const f = pitches[(ch ? ch.charCodeAt(0) : Math.random() * 4 | 0) % pitches.length];
  tone(t, 0.022, { f, type: 'square', gain: 0.035, attack: 0.001 });
}
export function commsOpen() { // 무전 연결 '삐빅'
  if (!ctx || !commsOn) return;
  const t = ctx.currentTime;
  tone(t, 0.05, { f: 1400, type: 'square', gain: 0.05 }); tone(t + 0.06, 0.07, { f: 2200, type: 'square', gain: 0.05 });
  noise(t, 0.12, { type: 'bandpass', f: 2600, q: 0.9, gain: 0.05, decay: 0.12, curve: 'lin' });
}
export function commsClose() {
  if (!ctx || !commsOn) return;
  const t = ctx.currentTime;
  tone(t, 0.05, { f: 2200, type: 'square', gain: 0.04 }); tone(t + 0.055, 0.06, { f: 1300, type: 'square', gain: 0.04 });
  noise(t + 0.02, 0.1, { type: 'bandpass', f: 2200, q: 0.8, gain: 0.04, decay: 0.1, curve: 'lin' });
}
export const audioCtx = () => ctx;
