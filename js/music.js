// BLACKLINE AR 주제곡 "Black Line" — 오리지널 작곡, 실시간 합성
// D 단조, 88 BPM, 16마디 루프
//  A 섹션(1~8마디): 현악 스피카토 오스티나토 + 저음 브라스 화음 + 전투 북
//  B 섹션(9~16마디): 호른 주제 선율 + 합창 + 군대 스네어 롤 + 심벌 스웰
// 메뉴·로비에서만 재생, 게임 중엔 정지

const BPM = 88, SPB = 60 / BPM, S16 = SPB / 4;
const N = (name) => { // 'D4' → Hz
  const m = name.match(/^([A-G])(#|b)?(\d)$/);
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return 440 * Math.pow(2, (base + (+m[3] + 1) * 12 - 69) / 12);
};
// 코드 진행 (마디당 1개): Dm Bb Gm A | Dm F C A
const CHORDS = [
  ['D2', ['D3', 'F3', 'A3']], ['Bb1', ['Bb2', 'D3', 'F3']], ['G1', ['G2', 'Bb2', 'D3']], ['A1', ['A2', 'C#3', 'E3']],
  ['D2', ['D3', 'F3', 'A3']], ['F1', ['F2', 'A2', 'C3']], ['C2', ['C3', 'E3', 'G3']], ['A1', ['A2', 'C#3', 'E3']],
];
// 주제 선율 [음, 박자]
const MELODY = [
  [['A4', 2], ['D5', 1.5], ['E5', 0.5]],
  [['F5', 3], ['E5', 0.5], ['D5', 0.5]],
  [['G5', 2], ['F5', 1], ['D5', 1]],
  [['E5', 3], ['C#5', 1]],
  [['D5', 1.5], ['E5', 0.5], ['F5', 2]],
  [['A5', 2], ['G5', 1], ['F5', 1]],
  [['G5', 1.5], ['F5', 0.5], ['E5', 1], ['C5', 1]],
  [['C#5', 2], ['E5', 2]],
];
const OST = [0, 0, 7, 0, 0, 7, 12, 7]; // 8분음표 오스티나토(반음 간격)

let ctx, out, rev, comp, gain, vol = 0.55, timer = null, nextT = 0, step = 0, playing = false;

function setup(c) {
  ctx = c;
  gain = ctx.createGain(); gain.gain.value = 0;
  comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
  out = ctx.createGain(); out.gain.value = 1;
  rev = ctx.createConvolver(); rev.buffer = hallIR(3.6);
  const rs = ctx.createGain(); rs.gain.value = 0.5;
  out.connect(comp); out.connect(rs); rs.connect(rev); rev.connect(comp);
  comp.connect(gain); gain.connect(ctx.destination);
}
function hallIR(sec) {
  const sr = ctx.sampleRate, len = sr * sec, b = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < len; i++) { const t = i / sr; d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t / sec, 2) * Math.exp(-t * 1.1) * (t < 0.02 ? t / 0.02 : 1); } }
  return b;
}
let nbuf;
function noiseSrc() {
  if (!nbuf) { nbuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = nbuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = ctx.createBufferSource(); s.buffer = nbuf; return s;
}
function env(g, t, a, peak, hold, rel) {
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a);
  g.gain.setValueAtTime(peak, t + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
}

// ── 악기 ──
function strings(t, f, len = S16 * 1.6, amp = 0.09) { // 스피카토 현악
  const g = ctx.createGain(), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(2600, t); lp.frequency.exponentialRampToValueAtTime(900, t + len); lp.Q.value = 1.2;
  for (const d of [-7, 0, 6]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = d; o.connect(lp); o.start(t); o.stop(t + len + 0.3); }
  lp.connect(g); g.connect(out); env(g, t, 0.008, amp, 0.02, len);
}
function brassChord(t, notes, len, amp = 0.045) { // 저음 브라스 화음 (크레센도)
  for (const n of notes) {
    const f = N(n), g = ctx.createGain(), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2;
    lp.frequency.setValueAtTime(300, t); lp.frequency.linearRampToValueAtTime(1500, t + len * 0.7); lp.frequency.linearRampToValueAtTime(700, t + len);
    for (const [ty, d] of [['sawtooth', -5], ['sawtooth', 5], ['square', 0]]) { const o = ctx.createOscillator(); o.type = ty; o.frequency.value = f; o.detune.value = d; o.connect(lp); o.start(t); o.stop(t + len + 0.6); }
    lp.connect(g); g.connect(out);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(amp * 0.6, t + 0.25); g.gain.linearRampToValueAtTime(amp, t + len * 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.5);
  }
}
function horn(t, f, len, amp = 0.07) { // 주제 선율 호른 (비브라토)
  const g = ctx.createGain(), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.5;
  lp.frequency.setValueAtTime(500, t); lp.frequency.linearRampToValueAtTime(2800, t + 0.12); lp.frequency.linearRampToValueAtTime(1800, t + len);
  const vib = ctx.createOscillator(), vg = ctx.createGain(); vib.frequency.value = 5.2; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(6, t + Math.min(len, 0.6));
  vib.connect(vg);
  for (const [ty, d, m] of [['sawtooth', -4, 1], ['sawtooth', 4, 1], ['square', 0, 0.5], ['sawtooth', 0, 0.5]]) {
    const o = ctx.createOscillator(); o.type = ty; o.frequency.value = ty === 'sawtooth' && m === 0.5 ? f / 2 : f; o.detune.value = d; vg.connect(o.detune);
    const og = ctx.createGain(); og.gain.value = m; o.connect(og); og.connect(lp); o.start(t); o.stop(t + len + 0.5);
  }
  vib.start(t); vib.stop(t + len + 0.5);
  lp.connect(g); g.connect(out); env(g, t, 0.07, amp, Math.max(0.01, len - 0.15), 0.35);
}
function choir(t, notes, len, amp = 0.03) { // 합창 '아—' (포먼트 필터)
  for (const n of notes) {
    const f = N(n) * 2, g = ctx.createGain(); g.connect(out);
    const srcs = [-9, 0, 8].map(d => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = d; o.start(t); o.stop(t + len + 1); return o; });
    for (const [ff, q, a] of [[800, 8, 1], [1150, 9, 0.6], [2900, 12, 0.25]]) {
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = ff; bp.Q.value = q;
      const bg = ctx.createGain(); bg.gain.value = a; srcs.forEach(s => s.connect(bp)); bp.connect(bg); bg.connect(g);
    }
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(amp, t + 0.7); g.gain.setValueAtTime(amp, t + len - 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.8);
  }
}
function taiko(t, amp = 0.55, f0 = 95) { // 전투 북
  const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.35);
  o.connect(g); g.connect(out); env(g, t, 0.004, amp, 0.02, 0.7); o.start(t); o.stop(t + 0.9);
  const n = noiseSrc(), lp = ctx.createBiquadFilter(), ng = ctx.createGain(); lp.type = 'lowpass'; lp.frequency.value = 500;
  n.connect(lp); lp.connect(ng); ng.connect(out); env(ng, t, 0.002, amp * 0.5, 0.005, 0.12); n.start(t, Math.random()); n.stop(t + 0.3);
}
function snare(t, amp = 0.08) {
  const n = noiseSrc(), bp = ctx.createBiquadFilter(), g = ctx.createGain(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 0.8;
  n.connect(bp); bp.connect(g); g.connect(out); env(g, t, 0.002, amp, 0.005, 0.11); n.start(t, Math.random()); n.stop(t + 0.2);
  const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.value = 190; o.connect(og); og.connect(out); env(og, t, 0.002, amp * 0.6, 0.005, 0.06); o.start(t); o.stop(t + 0.1);
}
function swell(t, len, amp = 0.09) { // 역재생 심벌 스웰
  const n = noiseSrc(), hp = ctx.createBiquadFilter(), g = ctx.createGain(); hp.type = 'highpass'; hp.frequency.value = 5000;
  n.connect(hp); hp.connect(g); g.connect(out);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(amp, t + len); g.gain.linearRampToValueAtTime(0, t + len + 0.02);
  n.start(t); n.stop(t + len + 0.05);
}
function crash(t, amp = 0.1) {
  const n = noiseSrc(), hp = ctx.createBiquadFilter(), g = ctx.createGain(); hp.type = 'highpass'; hp.frequency.value = 4500;
  n.connect(hp); hp.connect(g); g.connect(out); env(g, t, 0.003, amp, 0.05, 2.2); n.start(t); n.stop(t + 2.5);
}

// ── 시퀀서 (16분음표 단위) ──
function schedule(t, st) {
  const bar = Math.floor(st / 16) % 16, s = st % 16, sec = bar < 8 ? 'A' : 'B', ci = bar % 8;
  const [root, tri] = CHORDS[ci], rf = N(root);
  // 현악 오스티나토 (8분음표)
  if (s % 2 === 0) { const k = OST[s / 2]; strings(t, rf * 2 * Math.pow(2, k / 12), S16 * 1.6, sec === 'B' ? 0.08 : 0.07); if (sec === 'B') strings(t, rf * 4 * Math.pow(2, k / 12), S16 * 1.2, 0.035); }
  // 마디 첫 박
  if (s === 0) {
    brassChord(t, tri, SPB * 4 * 0.98, sec === 'B' ? 0.05 : 0.04);
    if (sec === 'B') choir(t, tri.map(n => n.replace(/\d/, d => +d + 1)), SPB * 4);
    if (bar === 0 || bar === 8) crash(t, bar === 8 ? 0.12 : 0.07);
  }
  // 전투 북
  if (s === 0) taiko(t, 0.6);
  if (s === 8) taiko(t, 0.42, 110);
  if (s === 6 && sec === 'B') taiko(t, 0.25, 130);
  if ((ci === 3 || ci === 7) && s >= 12) taiko(t, 0.2 + (s - 12) * 0.08, 120 + s * 3); // 필인
  // 스네어 (B: 행진 롤)
  if (sec === 'B') { if (s === 4 || s === 12) snare(t, 0.09); else if (ci % 2 === 1 && s > 12) snare(t, 0.04); }
  else if (s === 12 && ci % 2 === 1) snare(t, 0.05);
  // 주제 선율
  if (sec === 'B' && s === 0) {
    let off = 0;
    for (const [n, beats] of MELODY[ci]) { horn(t + off * SPB, N(n), beats * SPB * 0.96, 0.065); off += beats; }
  }
  // 섹션 전환 스웰
  if (bar === 7 && s === 0) swell(t, SPB * 4, 0.08);
  if (bar === 15 && s === 8) swell(t, SPB * 2, 0.06);
}

export const Music = {
  start(c) {
    if (!c) return;
    if (!ctx) setup(c);
    if (playing) return;
    playing = true;
    gain.gain.cancelScheduledValues(ctx.currentTime);
    gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(vol, ctx.currentTime + 2);
    nextT = ctx.currentTime + 0.1;
    if (!timer) timer = setInterval(tick, 40);
  },
  stop(fade = 0.8) {
    if (!ctx || !playing) return;
    playing = false;
    gain.gain.cancelScheduledValues(ctx.currentTime);
    gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0, ctx.currentTime + fade);
    setTimeout(() => { if (!playing) { clearInterval(timer); timer = null; step = 0; } }, fade * 1000 + 50);
  },
  setVolume(v) { vol = v; if (gain && playing) gain.gain.setTargetAtTime(v, ctx.currentTime, 0.1); },
  get playing() { return playing; },
};
function tick() {
  if (!ctx) return;
  while (nextT < ctx.currentTime + 0.25) {
    if (playing) schedule(nextT, step);
    nextT += S16; step++;
  }
}

// 오프라인 렌더(미리듣기·테스트용)
export function renderOffline(c, bars = 16) {
  setup(c); gain.gain.value = vol;
  for (let st = 0; st < bars * 16; st++) schedule(0.1 + st * S16, st);
}
