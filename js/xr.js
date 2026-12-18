// 실제 공간 AR: WebXR immersive-ar (안드로이드 크롬 + ARCore)
//  · 6DoF 추적: 걸어가면 적과의 거리·원근이 실제처럼 변한다
//  · 바닥 인식(hit-test): 적이 실제 바닥 위에 서고, 그림자가 바닥에 떨어진다
//  · 깊이 인식(depth-sensing): 실제 벽·가구·기둥 뒤의 적은 가려지고, 총알도 막힌다
import * as THREE from 'three';
import { XR, depthAt } from './ar.js';
import { W, setFloor, updateOccluder } from './scene.js';

let viewerSpace = null, hitSource = null, onEnd = null, scanT = 0, floorSeenT = 0;
const tmpQ = new THREE.Quaternion(), up = new THREE.Vector3(), tmpV = new THREE.Vector3();

export async function checkXR() {
  try { XR.supported = !!navigator.xr && await navigator.xr.isSessionSupported('immersive-ar'); }
  catch (e) { XR.supported = false; }
  return XR.supported;
}

// overlay: HUD(HTML)를 AR 화면 위에 띄울 요소
export async function startXR(overlay, endCb) {
  // 단계별 시도: 전체 기능 → 깊이 인식 제외 → 최소 기능 (기기·크롬 버전마다 지원 범위가 다름)
  const tries = [
    { requiredFeatures: ['local'], optionalFeatures: ['hit-test', 'depth-sensing', 'dom-overlay'], domOverlay: { root: overlay },
      depthSensing: { usagePreference: ['cpu-optimized', 'gpu-optimized'], dataFormatPreference: ['luminance-alpha', 'float32', 'unsigned-short'] } },
    { requiredFeatures: ['local'], optionalFeatures: ['hit-test', 'dom-overlay'], domOverlay: { root: overlay } },
    { optionalFeatures: ['dom-overlay', 'hit-test'], domOverlay: { root: overlay } },
  ];
  let session = null; XR.errors = [];
  for (const o of tries) {
    try { session = await navigator.xr.requestSession('immersive-ar', o); break; }
    catch (e) { XR.errors.push((e.name || 'Error') + ': ' + (e.message || e)); }
  }
  if (!session) throw new Error(XR.errors.join(' / '));
  XR.session = session; onEnd = endCb;
  W.cam.near = W.vCam.near = 0.02; W.cam.far = W.vCam.far = 400;
  try {
    W.r.xr.enabled = true;
    W.r.xr.setReferenceSpaceType(session.enabledFeatures && !session.enabledFeatures.includes('local') ? 'viewer' : 'local');
    await W.r.xr.setSession(session);
  } catch (e) { onEnd = null; try { await session.end(); } catch (e2) {} cleanup(); throw e; }
  XR.active = true; XR.floorY = null; XR.depth = null; XR.depthOK = false; XR.scale = 0.55;
  XR.scanning = true; scanT = 0; floorSeenT = 0; XR.stat = { frames: 0, poses: 0, noPose: 0, hits: 0, lastT: performance.now() };
  try { viewerSpace = await session.requestReferenceSpace('viewer'); hitSource = await session.requestHitTestSource({ space: viewerSpace }); }
  catch (e) { hitSource = null; }
  if (!XR.reticle) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.2, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3ce08a, transparent: true, opacity: 0.9, depthWrite: false }));
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.03, 16).rotateX(-Math.PI / 2), ring.material);
    g.add(ring, dot); g.visible = false; XR.reticle = g; W.scene.add(g);
  }
  session.addEventListener('end', () => {
    const cb = onEnd; cleanup();
    cb?.();
  });
  return session;
}

function cleanup() {
  XR.active = false; XR.session = null; XR.scanning = false; XR.depth = null; XR.depthOK = false; XR.scale = 1;
  try { hitSource?.cancel(); } catch (e) {}
  hitSource = null; viewerSpace = null; onEnd = null;
  if (XR.reticle) XR.reticle.visible = false;
  W.r.xr.enabled = false;
  W.cam.near = 0.05; W.vCam.near = 0.01; W.vCam.far = 10;
  W.cam.position.set(0, 0, 0); W.vCam.position.set(0, 0, 0); W.vCam.quaternion.identity();
  setFloor(-1.45);
  if (W.occ) W.occ.visible = false;
}
export function forceCleanupXR() { onEnd = null; cleanup(); }
export async function endXR() {
  const s = XR.session; if (!s) return;
  onEnd = null;
  try { await s.end(); } catch (e) { cleanup(); }
}

// 매 프레임 (setAnimationLoop의 frame)
export function xrFrame(frame, dt) {
  if (!XR.active || !frame) return;
  const st = XR.stat; st.frames++; st.lastT = performance.now();
  if (XR.scanning) scanT += dt;
  const ref = W.r.xr.getReferenceSpace();
  const pose = frame.getViewerPose(ref);
  if (!pose) { st.noPose++; return; }
  st.poses++;
  // 게임 로직이 이번 프레임의 실제 위치를 쓰도록 카메라를 먼저 갱신
  const p = pose.transform.position, o = pose.transform.orientation;
  W.cam.position.set(p.x, p.y, p.z); W.cam.quaternion.set(o.x, o.y, o.z, o.w); W.cam.updateMatrixWorld();

  // ── 바닥 인식 ──
  if (hitSource) {
    const res = frame.getHitTestResults(hitSource);
    let shown = false;
    if (res.length) { st.hits++;
      const hp = res[0].getPose(ref);
      if (hp) {
        const q = hp.transform.orientation; tmpQ.set(q.x, q.y, q.z, q.w);
        up.set(0, 1, 0).applyQuaternion(tmpQ);
        const y = hp.transform.position.y, below = p.y - y;
        if (up.y > 0.9) {
          if (XR.scanning && XR.reticle) { XR.reticle.position.set(hp.transform.position.x, y + 0.005, hp.transform.position.z); XR.reticle.visible = true; shown = true; }
          // 폰보다 0.8~2.3m 아래의 수평면 = 바닥 (책상·의자 위는 제외, 더 낮은 면이 보이면 갱신)
          if (below > 0.8 && below < 2.3) {
            if (XR.floorY === null || y < XR.floorY - 0.04) { XR.floorY = y; setFloor(y); }
            else if (Math.abs(y - XR.floorY) < 0.06) { XR.floorY += (y - XR.floorY) * 0.05; setFloor(XR.floorY); }
            floorSeenT += dt;
          }
        }
      }
    }
    if (!shown && XR.reticle) XR.reticle.visible = false;
  }
  if (XR.scanning) {
    // 바닥 못 찾으면 12초 후 폰 높이 기준 추정치로 진행
    if (XR.floorY === null && scanT > 12) { XR.floorY = p.y - 1.4; setFloor(XR.floorY); floorSeenT = 1; }
  }

  // ── 깊이(실제 사물까지 거리) ──
  const view = pose.views[0];
  let di = null;
  try { di = frame.getDepthInformation?.(view); } catch (e) { di = null; }
  if (di && di.data) {
    const float = XR.session.depthDataFormat === 'float32';
    const data = float ? new Float32Array(di.data.slice(0)) : new Uint16Array(di.data.slice(0));
    XR.depth = { w: di.width, h: di.height, data, raw: di.rawValueToMeters, M: new Float32Array(di.normDepthBufferFromNormView.matrix), float };
    XR.depthOK = true;
  }
  const bl = XR.session.renderState.baseLayer;
  updateOccluder(bl?.framebufferWidth || innerWidth, bl?.framebufferHeight || innerHeight);
}
export const floorReady = () => XR.floorY !== null && (floorSeenT > 0.8 || scanT > 12);

// ── 실제 사물 판정 ──
const v3 = new THREE.Vector3(), inv = new THREE.Matrix4();
// 월드 좌표 p가 플레이어 시점에서 실제 사물 뒤에 가려져 있는가 (화면 밖이면 알 수 없음 → false)
export function realOccluded(p, margin = 0.3) {
  if (!XR.depthOK) return false;
  v3.copy(p).project(W.cam);
  if (v3.z > 1 || Math.abs(v3.x) > 1 || Math.abs(v3.y) > 1) return false;
  const d = depthAt((v3.x + 1) / 2, (1 - v3.y) / 2);
  if (d <= 0.05) return false;
  inv.copy(W.cam.matrixWorld).invert();
  const z = -tmpV.copy(p).applyMatrix4(inv).z;
  return d < z - margin;
}
// 카메라에서 dir 방향으로 쏜 총알이 실제 사물에 맞는 지점 (없으면 null)
export function realHit(origin, dir, maxDist = 60) {
  if (!XR.depthOK) return null;
  const far = tmpV.copy(origin).addScaledVector(dir, 5);
  v3.copy(far).project(W.cam);
  if (Math.abs(v3.x) > 1 || Math.abs(v3.y) > 1) return null;
  const d = depthAt((v3.x + 1) / 2, (1 - v3.y) / 2);
  if (d <= 0.05 || d > maxDist) return null;
  // 깊이는 시선축 거리 → 광선 거리로 환산
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(W.cam.quaternion);
  const cos = Math.max(0.2, dir.dot(fwd));
  const dist = d / cos;
  return { point: origin.clone().addScaledVector(dir, dist), dist };
}
