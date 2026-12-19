// 총기별 총성 합성기 (사전 렌더링)
// 총성의 구성요소(음향 연구 기준):
//  1) 초음속 탄의 N파 충격음 — 지속시간이 탄 크기에 비례(수백 µs 미만)
//  2) 머즐 블라스트 — 화약가스 폭발. 수 ms의 강한 충격 + 총열·약실 공명
//  3) 저역 충격(썸프)·가스 팽창 붐 — 장약이 클수록 크고 길다
//  4) 기계 작동음 — 작동 방식마다 고유 (AR 버퍼 스프링 울림, AK 강철 노리쇠, MP5 롤러 지연, 벨트 급탄 등)
//  5) 원거리 반사(슬랩백·롤링 에코)
//
// 무기별 특성
//  M4A1  (5.56mm, 가스직동식): 높고 날카로운 '빡'. 짧은 꼬리. 버퍼 스프링의 금속성 '띠잉'
//  AK-47 (7.62×39, 롱스트로크 피스톤): 더 낮고 둔하며 길게 끌리는 '쾅'. 무거운 강철 노리쇠 '철컥'
//  MP5   (9mm, 롤러 지연 블로우백): 약한 크랙, 높고 가벼운 '탁탁'. 롤러 노리쇠의 빠른 이중 기계음
//  M870  (12게이지): 크랙 거의 없음. 깊고 넓은 '쿠웅' + 긴 울림
//  L115  (.338 라푸아, 머즐 브레이크): 가장 강한 크랙, 브레이크로 거칠고 찢어지는 폭음, 멀리 굴러가는 메아리
//  M249  (5.56mm 벨트): M4보다 약간 묵직, 링크 벨트 덜그럭거림
//  P226  (9mm 권총): 짧고 날카로운 '팡', 슬라이드 경쾌한 딸깍
//  데저트 이글 (.50AE): 권총답지 않은 깊은 '쾅', 묵직한 슬라이드 금속음

const SR = 48000;

const SPEC = {
  rifle:   { gain: 0.9,  dur: 0.9, crack: { us: 150, a: 1.0, siz: 0.35 }, bands: [[1150, 1.2, 1], [2700, 1.6, 0.65], [5200, 2, 0.25]], bdec: 0.042, lp: 9500,
             thump: [135, 45, 0.085, 0.8], boom: [900, 0.17, 0.42], mech: 'twang', echo: [[0.11, 0.18], [0.23, 0.08]], drive: 2.3, rev: 0.9 },
  ak:      { gain: 1.0,  dur: 1.1, crack: { us: 190, a: 0.8, siz: 0.25 }, bands: [[640, 1, 1], [1450, 1.2, 0.55], [3100, 1.6, 0.2]], bdec: 0.07, lp: 6200,
             thump: [110, 36, 0.13, 1.05], boom: [650, 0.32, 0.62], mech: 'clank', echo: [[0.13, 0.25], [0.29, 0.12], [0.46, 0.05]], drive: 2.9, rev: 1.05 },
  smg:     { gain: 0.62, dur: 0.6, crack: { us: 90, a: 0.25, siz: 0.12 }, bands: [[1750, 1.4, 1], [3500, 2, 0.55], [6000, 2.5, 0.2]], bdec: 0.028, lp: 12000,
             thump: [185, 70, 0.05, 0.45], boom: [1200, 0.08, 0.22], mech: 'roller', echo: [[0.09, 0.12]], drive: 1.8, rev: 0.65 },
  shotgun: { gain: 1.1,  dur: 1.5, crack: null, bands: [[420, 0.8, 1], [950, 1, 0.65], [2000, 1.3, 0.3]], bdec: 0.12, lp: 4800,
             thump: [85, 28, 0.26, 1.35], boom: [480, 0.62, 0.95], mech: null, echo: [[0.16, 0.35], [0.34, 0.2], [0.58, 0.1], [0.85, 0.05]], drive: 3.1, rev: 1.3 },
  sniper:  { gain: 1.2,  dur: 1.8, crack: { us: 300, a: 1.4, siz: 0.65 }, bands: [[780, 1, 1], [2400, 1.2, 0.95], [4600, 1.6, 0.5]], bdec: 0.085, lp: 9500,
             thump: [72, 26, 0.26, 1.35], boom: [580, 0.75, 1.0], mech: null, echo: [[0.2, 0.4], [0.42, 0.26], [0.7, 0.16], [1.05, 0.08]], drive: 3.2, rev: 1.6 },
  lmg:     { gain: 0.95, dur: 0.95, crack: { us: 160, a: 0.95, siz: 0.3 }, bands: [[1000, 1.1, 1], [2300, 1.4, 0.62], [4400, 2, 0.22]], bdec: 0.05, lp: 8500,
             thump: [120, 40, 0.1, 0.9], boom: [800, 0.2, 0.5], mech: 'belt', echo: [[0.12, 0.2], [0.26, 0.09]], drive: 2.5, rev: 1.0 },
  pistol:  { gain: 0.6,  dur: 0.6, crack: { us: 100, a: 0.3, siz: 0.15 }, bands: [[1500, 1.3, 1], [3100, 1.8, 0.5], [5600, 2.4, 0.2]], bdec: 0.024, lp: 11000,
             thump: [165, 60, 0.06, 0.5], boom: [1100, 0.1, 0.25], mech: 'slide', echo: [[0.1, 0.12]], drive: 1.8, rev: 0.75 },
  deagle:  { gain: 1.05, dur: 1.2, crack: { us: 140, a: 0.55, siz: 0.25 }, bands: [[700, 0.9, 1], [1800, 1.2, 0.6], [3600, 1.8, 0.25]], bdec: 0.06, lp: 7000,
             thump: [95, 34, 0.18, 1.2], boom: [650, 0.45, 0.75], mech: 'heavyslide', echo: [[0.14, 0.3], [0.31, 0.14], [0.5, 0.06]], drive: 2.8, rev: 1.2 },
};
export const GUN_KINDS = Object.keys(SPEC);
export const specOf = k => SPEC[k] || SPEC.rifle;

// ── 최소 DSP ──
function biquad(x, type, f, q) {
  const w = 2 * Math.PI * Math.min(f, SR * 0.45) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; }
  else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
  else { b0 = al; b1 = 0; b2 = -al; }
  const a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}
const noiseArr = n => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = Math.random() * 2 - 1; return a; };
const J = (v, k = 0.06) => v * (1 + (Math.random() * 2 - 1) * k); // 발사마다 미세 변화

function addDecayNoise(out, at, dur, dec, amp, filt) {
  const n = Math.floor(dur * SR); let x = noiseArr(n);
  for (const [t, f, q] of filt) x = biquad(x, t, f, q);
  const o = Math.floor(at * SR), att = 0.0004 * SR;
  for (let i = 0; i < n && o + i < out.length; i++) out[o + i] += x[i] * amp * (i < att ? i / att : Math.exp(-(i - att) / (dec * SR)));
}
function addPartials(out, at, parts, dec, amp, drop = 0.03) { // 금속 공명 (비조화 배음)
  const o = Math.floor(at * SR), n = Math.floor(dec * 6 * SR);
  for (const [f, a, d] of parts) {
    let ph = 0;
    for (let i = 0; i < n && o + i < out.length; i++) {
      const t = i / SR, fr = f * (1 - drop * Math.min(1, t / 0.05));
      ph += 2 * Math.PI * fr / SR;
      out[o + i] += Math.sin(ph) * amp * a * Math.exp(-t / (dec * d));
    }
  }
}
function addClick(out, at, f, amp, q = 3, dur = 0.004) { addDecayNoise(out, at, dur * 3, dur, amp, [['bp', f, q]]); }

function mech(out, kind) {
  switch (kind) {
    case 'twang': // AR 계열: 노리쇠 뭉치 '척' + 버퍼 스프링 '띠잉'
      addClick(out, 0.028, 3800, 0.35, 2);
      addPartials(out, 0.034, [[J(1080, 0.03), 1, 1], [J(1730, 0.03), 0.55, 0.7], [J(2690, 0.03), 0.35, 0.5], [J(3900), 0.15, 0.35]], 0.075, 0.13, 0.06);
      addClick(out, 0.062, 2600, 0.22, 2.5);
      break;
    case 'clank': // AK: 무거운 강철 노리쇠 왕복 '철컥'
      addClick(out, 0.045, 1500, 0.4, 1.6, 0.006);
      addPartials(out, 0.048, [[J(520, 0.03), 1, 1], [J(860, 0.03), 0.6, 0.7], [J(1420, 0.03), 0.35, 0.5]], 0.05, 0.16, 0.02);
      addClick(out, 0.082, 1200, 0.3, 1.4, 0.006);
      addPartials(out, 0.084, [[J(610), 0.8, 1], [J(1010), 0.4, 0.6]], 0.035, 0.1);
      break;
    case 'roller': // MP5: 롤러 지연 노리쇠의 빠른 이중 '탁-탁'
      addClick(out, 0.018, 3600, 0.32, 3, 0.003);
      addPartials(out, 0.02, [[J(4300), 1, 1], [J(2900), 0.6, 0.8]], 0.018, 0.08);
      addClick(out, 0.041, 3000, 0.3, 3, 0.003);
      addClick(out, 0.047, 4500, 0.18, 4, 0.002);
      break;
    case 'belt': // M249: 벨트 링크 덜그럭 + 급탄 덮개 금속음
      for (let i = 0; i < 7; i++) addClick(out, 0.02 + Math.random() * 0.06, 2600 + Math.random() * 2600, 0.12 + Math.random() * 0.1, 4, 0.002);
      addPartials(out, 0.04, [[J(720), 1, 1], [J(1190), 0.5, 0.7]], 0.04, 0.1);
      break;
    case 'slide': // 권총 슬라이드 '딸깍'
      addClick(out, 0.022, 3200, 0.3, 2.5, 0.003);
      addPartials(out, 0.024, [[J(2400), 1, 1], [J(3700), 0.5, 0.6]], 0.025, 0.08);
      addClick(out, 0.045, 2700, 0.22, 2.5, 0.003);
      break;
    case 'heavyslide': // 데저트 이글: 묵직한 슬라이드·회전 노리쇠
      addClick(out, 0.035, 2000, 0.38, 2, 0.005);
      addPartials(out, 0.038, [[J(700), 1, 1], [J(1150), 0.6, 0.7], [J(1980), 0.3, 0.5]], 0.05, 0.14);
      addClick(out, 0.07, 2400, 0.3, 2.2, 0.004);
      break;
  }
}

export function renderShot(kind) {
  const s = specOf(kind), n = Math.floor(s.dur * SR);
  const out = new Float32Array(n);
  // 1) 초음속 N파 + 직후 고역 지글거림
  if (s.crack) {
    const m = Math.max(3, Math.round(J(s.crack.us) * 1e-6 * SR));
    for (let i = 0; i < m; i++) out[i] += s.crack.a * (1 - 2 * i / (m - 1)) * 1.6;
    addDecayNoise(out, 0.0002, 0.03, 0.004, s.crack.siz, [['hp', 4200, 0.7]]);
  }
  // 2) 머즐 블라스트: 공명 대역들 + 광대역
  const bd = J(s.bdec, 0.08), t0 = 0.0003;
  for (const [f, q, a] of s.bands) addDecayNoise(out, t0, bd * 8, bd, a * 1.4, [['bp', J(f), q]]);
  addDecayNoise(out, t0, bd * 6, bd * 0.6, 0.55, [['lp', s.lp, 0.7]]);
  // 3) 저역 썸프 (사인 하강)
  {
    const [f0, f1, dec, a] = s.thump, len = Math.floor(dec * 6 * SR);
    let ph = 0;
    for (let i = 0; i < len && i < n; i++) {
      const t = i / SR, f = f1 + (J(f0, 0.04) - f1) * Math.exp(-t / (dec * 0.5));
      ph += 2 * Math.PI * f / SR;
      out[i] += Math.sin(ph) * a * Math.exp(-t / dec) * Math.min(1, i / 24);
    }
  }
  // 4) 가스 팽창 붐 (저역 잡음, 느린 감쇠)
  { const [lp, dec, a] = s.boom; addDecayNoise(out, 0.002, dec * 5, J(dec, 0.1), a, [['lp', J(lp, 0.08), 0.8], ['lp', lp * 1.4, 0.6]]); }
  // 5) 기계음
  if (s.mech) mech(out, s.mech);
  // 6) 원거리 반사
  for (const [t, a] of s.echo) addDecayNoise(out, J(t, 0.1), 0.5, 0.06 + t * 0.12, a * 0.5, [['lp', 1600 - t * 900, 0.7], ['hp', 120, 0.7]]);
  // 포화 (실제 녹음의 클리핑 질감) + 정규화
  let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(out[i]));
  const d = s.drive, td = Math.tanh(d), pre = pk || 1;
  for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] / pre * d) / td;
  pk = 0;
  for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(out[i]));
  for (let i = 0; i < n; i++) out[i] *= 0.95 / pk;
  // 끝부분 페이드
  const fl = Math.floor(0.05 * SR); for (let i = 0; i < fl; i++) out[n - 1 - i] *= i / fl;
  return out;
}

// 무기마다 변형 3개씩 미리 만들어 둠
export function buildBank(ctx) {
  const bank = {};
  for (const k of GUN_KINDS) {
    bank[k] = [];
    for (let v = 0; v < 3; v++) {
      const data = renderShot(k);
      const b = ctx.createBuffer(1, data.length, SR);
      b.copyToChannel(data, 0);
      bank[k].push(b);
    }
  }
  return bank;
}
