// 대전 모드용 실제 사람 인식 (TensorFlow.js COCO-SSD) + 옷 색상 서명으로 누구인지 식별
import { AR, s2v, videoDims } from './ar.js';

export const Det = { model: null, loading: false, persons: [], busy: false, last: 0, fps: 0, err: null };

export async function loadDetector(onStatus) {
  if (Det.model || Det.loading) return Det.model;
  Det.loading = true;
  try {
    onStatus?.('AI 인식 엔진 로딩 중…');
    await waitFor(() => window.tf && window.cocoSsd);
    try { await tf.setBackend('webgl'); } catch (e) {}
    await tf.ready();
    // 앱/폴더에 내장된 모델 우선, 없으면 인터넷에서
    try { Det.model = await cocoSsd.load({ base: 'lite_mobilenet_v2', modelUrl: new URL('lib/model/model.json', location.href).href }); }
    catch (e) { Det.model = await cocoSsd.load({ base: 'lite_mobilenet_v2' }); }
    // 워밍업
    const c = document.createElement('canvas'); c.width = 300; c.height = 300;
    await Det.model.detect(c);
    onStatus?.('AI 인식 준비 완료');
  } catch (e) {
    console.error(e); Det.err = e; onStatus?.('AI 인식 엔진을 불러오지 못했습니다 (네트워크 확인)');
  }
  Det.loading = false;
  return Det.model;
}
const waitFor = (f, ms = 15000) => new Promise((res, rej) => { const t0 = Date.now(); const i = setInterval(() => { if (f()) { clearInterval(i); res(); } else if (Date.now() - t0 > ms) { clearInterval(i); rej(new Error('timeout')); } }, 100); });

// 매 프레임 호출 — 내부적으로 ~10fps로 추론
export function tickDetector(t) {
  if (!Det.model || Det.busy || !AR.video || AR.video.readyState < 2) return;
  if (t - Det.last < 0.09) return;
  Det.busy = true; const t0 = performance.now();
  Det.model.detect(AR.video, 8, 0.45).then(res => {
    const now = res.filter(r => r.class === 'person').map(r => ({ box: r.bbox, score: r.score }));
    // 이전 프레임과 매칭해 박스 흔들림 완화
    for (const p of now) {
      let best = null, bi = 0.3;
      for (const q of Det.persons) { const i = iou(p.box, q.box); if (i > bi) { bi = i; best = q; } }
      if (best) { p.box = p.box.map((v, k) => best.box[k] * 0.4 + v * 0.6); p.id = best.id; p.who = best.who; p.whoT = best.whoT; }
      else p.id = Math.random().toString(36).slice(2, 7);
    }
    Det.persons = now;
    Det.fps = 1000 / (performance.now() - t0);
  }).catch(() => {}).finally(() => { Det.busy = false; Det.last = t; });
}
function iou(a, b) {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[0] + a[2], b[0] + b[2]), y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  const i = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return i / (a[2] * a[3] + b[2] * b[3] - i);
}

// 조준선 아래 사람 찾기. spreadPx = 화면상 탄퍼짐 반경
export function personAtCrosshair(spreadPx = 0, dx = 0, dy = 0) {
  const [cx, cy] = s2v(innerWidth / 2 + dx, innerHeight / 2 + dy);
  const [ex] = s2v(innerWidth / 2 + spreadPx, innerHeight / 2);
  const m = Math.abs(ex - cx);
  let best = null;
  for (const p of Det.persons) {
    const [x, y, w, h] = p.box;
    const shrink = w * 0.12; // 박스 가장자리 여백(빈 공간) 제외
    if (cx >= x + shrink - m && cx <= x + w - shrink + m && cy >= y - m && cy <= y + h + m) {
      if (!best || w * h > best.box[2] * best.box[3]) best = p;
    }
  }
  if (!best) return null;
  const [x, y, w, h] = best.box;
  const rel = (cy - y) / h;
  const { vw, vh } = videoDims();
  // 머리 영역: 박스 상단 ~17% (사람 전신이 보일 때)
  const fullBody = h > w * 1.6 && y + h < vh * 0.98;
  const zone = rel < (fullBody ? 0.15 : 0.22) && Math.abs(cx - (x + w / 2)) < w * 0.3 ? 'head' : rel > 0.62 && fullBody ? 'limb' : 'body';
  return { p: best, zone, dist: estDist(best.box) };
}
export function estDist(box) {
  const { vw, vh } = videoDims();
  const hf = AR.hfov * Math.PI / 180, vf = 2 * Math.atan(Math.tan(hf / 2) * vh / vw);
  const focal = (vh / 2) / Math.tan(vf / 2);
  const cut = box[1] < 4 || box[1] + box[3] > vh - 4; // 화면 밖으로 잘린 경우
  const realH = cut ? 1.0 : 1.7;
  return Math.max(1, Math.min(80, realH * focal / box[3]));
}

// ── 옷 색상 서명 ──
const sc = document.createElement('canvas'); sc.width = 24; sc.height = 24;
const sg = sc.getContext('2d', { willReadFrequently: true });
export function signature(src, sx, sy, sw, sh) {
  sg.drawImage(src, sx, sy, sw, sh, 0, 0, 24, 24);
  const d = sg.getImageData(0, 0, 24, 24).data;
  const H = new Float32Array(28); let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), v = mx, s = mx ? (mx - mn) / mx : 0;
    if (s < 0.22 || v < 0.15) { H[24 + Math.min(3, Math.floor(v * 4))] += 1; }  // 무채색: 밝기 4단계
    else {
      let h; const dd = mx - mn;
      if (mx === r) h = ((g - b) / dd + 6) % 6; else if (mx === g) h = (b - r) / dd + 2; else h = (r - g) / dd + 4;
      const hb = Math.floor(h / 6 * 12) % 12;
      H[hb * 2 + (v > 0.55 ? 1 : 0)] += 1;
    }
    n++;
  }
  for (let i = 0; i < H.length; i++) H[i] /= n;
  return Array.from(H, v => Math.round(v * 1000) / 1000);
}
export function similarity(a, b) { // 바타차리야 계수 0..1
  if (!a || !b) return 0;
  let s = 0; for (let i = 0; i < a.length; i++) s += Math.sqrt(a[i] * b[i]); return s;
}
// 감지된 사람의 상반신 영역 서명
export function torsoSig(p) {
  const [x, y, w, h] = p.box;
  const fullBody = h > w * 1.6;
  const ty = y + h * (fullBody ? 0.22 : 0.35), th = h * (fullBody ? 0.28 : 0.4);
  return signature(AR.video, x + w * 0.28, ty, w * 0.44, Math.max(4, th));
}
// 셀카(전면 카메라)로 본인 상반신 서명 등록
export function selfieSig(video) {
  const w = video.videoWidth, h = video.videoHeight;
  return signature(video, w * 0.22, h * 0.6, w * 0.56, h * 0.38);
}
// 후보 플레이어 중 가장 닮은 사람
export function identify(p, candidates) {
  const sig = torsoSig(p);
  let best = null, bs = 0, second = 0;
  for (const c of candidates) {
    const s = similarity(sig, c.sig);
    if (s > bs) { second = bs; bs = s; best = c; } else if (s > second) second = s;
  }
  return { who: best, score: bs, margin: bs - second };
}
