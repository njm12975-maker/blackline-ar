// 카메라(현실 맵) + 자이로 방향 추적
import * as THREE from 'three';

export const AR = {
  stream: null, track: null, video: null,
  hfov: 64,          // 후면 카메라 가로 화각(도) — 대부분의 폰 1x 렌즈 근사치
  zoom: 1,
  gyro: false,
  yawOffset: 0, dragYaw: 0, dragPitch: 0,
  q: new THREE.Quaternion(), target: new THREE.Quaternion(),
  ori: null,
};

export function stopCamera() { AR.stream?.getTracks().forEach(t => t.stop()); AR.stream = null; AR.track = null; }
export async function startCamera(videoEls) {
  if (!AR.stream) {
    try {
      AR.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }
      });
    } catch (e) {
      console.warn('카메라 실패', e);
      return false;
    }
    AR.track = AR.stream.getVideoTracks()[0];
  }
  for (const v of videoEls) if (v && v.srcObject !== AR.stream) { v.srcObject = AR.stream; v.play().catch(() => {}); }
  return true;
}

let selfieStream = null;
export async function startSelfie(v) {
  try {
    selfieStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 } } });
    v.srcObject = selfieStream; await v.play().catch(() => {});
    return true;
  } catch (e) { return false; }
}
export function stopSelfie() { selfieStream?.getTracks().forEach(t => t.stop()); selfieStream = null; }

// ── 자이로 ──
export async function requestMotion() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== 'granted') return false;
    }
  } catch (e) { return false; }
  window.addEventListener('deviceorientation', e => {
    if (e.alpha == null && e.beta == null) return;
    AR.ori = e; AR.gyro = true;
  }, true);
  return true;
}

const zee = new THREE.Vector3(0, 0, 1), euler = new THREE.Euler(), q0 = new THREE.Quaternion(),
  q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)), qy = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
const D = Math.PI / 180;
function screenAngle() {
  return ((screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0) * D;
}
function rawGyroQuat(out) {
  const o = AR.ori;
  euler.set((o.beta || 0) * D, (o.alpha || 0) * D, -(o.gamma || 0) * D, 'YXZ');
  out.setFromEuler(euler); out.multiply(q1); out.multiply(q0.setFromAxisAngle(zee, -screenAngle()));
  return out;
}

export function updateOrientation(camera, dt) {
  if (XR.active) return; // 실제 공간 AR: 위치·방향은 ARCore가 직접 갱신
  if (AR.gyro && AR.ori) {
    rawGyroQuat(AR.target);
    qy.setFromAxisAngle(up, AR.yawOffset + AR.dragYaw);
    AR.target.premultiply(qy);
    if (AR.dragPitch) { q0.setFromAxisAngle(new THREE.Vector3(1, 0, 0), AR.dragPitch); AR.target.multiply(q0); }
  } else {
    euler.set(AR.dragPitch, AR.dragYaw, 0, 'YXZ');
    AR.target.setFromEuler(euler);
  }
  // 손떨림 완화용 보간 (반응성 유지)
  AR.q.slerp(AR.target, Math.min(1, dt * 30));
  camera.quaternion.copy(AR.q);
}

// 현재 바라보는 방향을 정면(-Z)으로 재설정
export function recenter() {
  if (XR.active) return;
  AR.dragYaw = 0; AR.dragPitch = 0;
  if (AR.gyro && AR.ori) {
    const t = rawGyroQuat(new THREE.Quaternion());
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(t);
    AR.yawOffset = -Math.atan2(-fwd.x, -fwd.z);
  } else AR.yawOffset = 0;
  AR.q.identity();
}

export function heading(camera) { // 라디안, 0 = 정면
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  return Math.atan2(-f.x, -f.z);
}

// ── 화각 / 줌 / 좌표 변환 ──
export function videoDims() {
  const v = AR.video;
  return { vw: v?.videoWidth || 1280, vh: v?.videoHeight || 720 };
}
export function coverScale() {
  const { vw, vh } = videoDims();
  return Math.max(innerWidth / vw, innerHeight / vh);
}
export function fovs() {
  const { vw } = videoDims();
  const s = coverScale();
  const visW = innerWidth / (s * vw); // 화면에 보이는 비디오 가로 비율
  let h = 2 * Math.atan(Math.tan(AR.hfov * D / 2) * Math.min(1, visW));
  if (AR.zoom > 1) h = 2 * Math.atan(Math.tan(h / 2) / AR.zoom);
  const v = 2 * Math.atan(Math.tan(h / 2) * innerHeight / innerWidth);
  return { h, v };
}
export function setZoom(z) {
  AR.zoom = z;
  if (AR.video) AR.video.style.transform = z > 1 ? `scale(${z})` : '';
}
// 비디오 픽셀 → 화면 픽셀
export function v2s(x, y) {
  const { vw, vh } = videoDims(), s = coverScale() * AR.zoom;
  return [(x - vw / 2) * s + innerWidth / 2, (y - vh / 2) * s + innerHeight / 2];
}
export function s2v(x, y) {
  const { vw, vh } = videoDims(), s = coverScale() * AR.zoom;
  return [(x - innerWidth / 2) / s + vw / 2, (y - innerHeight / 2) / s + vh / 2];
}

export async function lockLandscape() {
  try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch (e) {}
  try { await screen.orientation?.lock?.('landscape'); } catch (e) {}
}
export function vibrate(p) { try { navigator.vibrate?.(p); } catch (e) {} }

// ── 실제 공간 AR(WebXR + ARCore) 공유 상태 ──
// active: 6DoF 추적 중 / floorY: 인식된 실제 바닥 높이 / depth: 실제 사물까지의 거리 지도(깊이 API)
export const XR = { stat: { frames: 0, poses: 0, noPose: 0, hits: 0, lastT: 0 },
  supported: false, active: false, session: null, floorY: null, scanning: false, reticle: null,
  depth: null, // { w, h, data(Uint16Array|Float32Array), raw, M(Float32Array 16), float }
  depthOK: false, scale: 1,
};
// 정규화된 화면 좌표(0~1, 좌상단 원점)의 실제 깊이(m). 모르면 0
export function depthAt(nx, ny) {
  const d = XR.depth; if (!d || nx < 0 || nx > 1 || ny < 0 || ny > 1) return 0;
  const M = d.M;
  const u = M[0] * nx + M[4] * ny + M[12], v = M[1] * nx + M[5] * ny + M[13];
  const x = Math.min(d.w - 1, Math.max(0, Math.floor(u * d.w))), y = Math.min(d.h - 1, Math.max(0, Math.floor(v * d.h)));
  return d.data[y * d.w + x] * d.raw;
}
