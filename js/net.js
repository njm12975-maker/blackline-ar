// 대전 모드 네트워크: 중계 서버(MQTT/WSS) 기반, 방장이 판정하는 스타 구조 (최대 8명)
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const Net = {
  peer: null, isHost: false, code: '', conns: new Map(), hostConn: null,
  myId: '', players: [], cfg: { size: '2v2', mode: 'tdm', goal: 20 },
  handlers: {}, max: 8,
  on(type, fn) { this.handlers[type] = fn; },
  emit(type, msg, from) { this.handlers[type]?.(msg, from); },
};

// 기기 고유 ID: 같은 폰이 재접속·중복 접속해도 한 명으로 취급
export const DEV = (() => { try { let d = localStorage.getItem('bl-dev'); if (!d) { d = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('bl-dev', d); } return d; } catch (e) { return Math.random().toString(36).slice(2); } })();
function newCode() { let s = ''; for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]; return s; }

// ── 중계 서버(MQTT over WSS) ──
// 휴대폰끼리 직접 연결(P2P)은 통신사 LTE/5G 망에서 자주 막히므로, 공개 중계 서버를 거쳐 주고받는다.
// 방장 1명 ↔ 참가자들 별(star) 구조는 그대로. ?mqtt=wss://주소 로 다른 서버 지정 가능
const BROKERS = (() => {
  const own = new URLSearchParams(location.search).get('mqtt');
  return own ? [own] : ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
})();
const TOPIC = code => 'blackline-ar/v2/' + code + '/';
const rid = () => Math.random().toString(36).slice(2, 10);
let mq = null, base = '';
function connectBroker(url, opts = {}) {
  return new Promise((resolve, reject) => {
    if (!window.mqtt) return reject(new Error('통신 모듈 로드 실패'));
    const c = window.mqtt.connect(url, { clientId: 'bl_' + rid(), clean: true, keepalive: 20, reconnectPeriod: 2000, connectTimeout: 7000, ...opts });
    const to = setTimeout(() => { c.end(true); reject(new Error('서버 연결 시간 초과')); }, 8000);
    c.once('connect', () => { clearTimeout(to); resolve(c); });
    c.once('error', e => { clearTimeout(to); c.end(true); reject(e); });
  });
}
const pub = (topic, obj, o = {}) => { try { mq?.publish(topic, typeof obj === 'string' ? obj : JSON.stringify(obj), { qos: 0, ...o }); } catch (e) {} };
const parse = b => { try { return JSON.parse(b.toString()); } catch (e) { return null; } };

export function hostRoom(me) {
  return (async () => {
    let lastErr;
    for (const url of BROKERS) {
      const code = newCode(), b = TOPIC(code);
      try {
        const c = await connectBroker(url, { will: { topic: b + 'room', payload: '', retain: true, qos: 1 } });
        mq = c; base = b; Net.code = code; Net.isHost = true; Net.myId = 'h-' + code; Net.peer = c;
        Net.players = [{ id: Net.myId, name: me.name, team: 'A', ready: true, sig: me.sig || null, host: true, dev: DEV }];
        c.subscribe(b + 'host', { qos: 0 });
        pub(b + 'room', { open: 1, t: Date.now() }, { retain: true, qos: 1 });
        c.on('message', (topic, payload) => {
          if (topic !== base + 'host') return;
          const w = parse(payload); if (!w || !w.f || !w.m) return;
          let conn = Net.conns.get(w.f);
          if (!conn) {
            if (w.m.t !== 'hello') return;
            const id = w.f;
            conn = { peer: id, open: true, send: m => pub(base + 'to/' + id, m), close() { this.open = false; } };
          }
          hostRecv(w.m, w.f, conn);
        });
        startBeat();
        return code;
      } catch (e) { lastErr = e; }
    }
    throw new Error('중계 서버에 연결할 수 없습니다 — 인터넷 연결을 확인하세요' + (lastErr?.message ? ' (' + lastErr.message + ')' : ''));
  })();
}

// 방이 열려 있는 서버 찾기 (방장이 남긴 고정 메시지 확인)
function findRoom(url, code) {
  return connectBroker(url).then(c => new Promise(resolve => {
    const b = TOPIC(code);
    const to = setTimeout(() => { c.end(true); resolve(null); }, 3500);
    c.on('message', (topic, payload) => {
      if (topic !== b + 'room') return;
      const r = parse(payload);
      clearTimeout(to);
      if (r && r.open) resolve(c); else { c.end(true); resolve(null); }
    });
    c.subscribe(b + 'room', { qos: 1 });
  })).catch(() => null);
}

export function joinRoom(code, me) {
  return (async () => {
    code = code.toUpperCase().trim();
    if (Net.peer) leaveRoom(); // 이전 접속 정리 (중복 참가 방지)
    let c = null;
    for (const url of BROKERS) { c = await findRoom(url, code); if (c) break; }
    if (!c) throw new Error('방을 찾을 수 없습니다 — 코드를 확인하거나 방장이 방을 다시 만들어 주세요');
    const b = TOPIC(code), id = 'g-' + rid();
    mq = c; base = b; Net.peer = c; Net.isHost = false; Net.myId = id; Net.code = code;
    const hc = { open: true, send: m => pub(b + 'host', { f: id, m }), close() { this.open = false; } };
    Net.hostConn = hc;
    return await new Promise((resolve, reject) => {
      let done = false;
      const to = setTimeout(() => { if (!done) { done = true; leaveRoom(); reject(new Error('방장이 응답하지 않습니다 — 다시 시도하세요')); } }, 15000);
      c.on('message', (topic, payload) => {
        if (topic !== b + 'all' && topic !== b + 'to/' + id) return;
        const msg = parse(payload); if (!msg || Net.hostConn !== hc) return;
        hostSeen = Date.now();
        if (msg.t === 'ping') return;
        if (msg.t === 'welcome' && !done) { done = true; clearTimeout(to); startBeat(); resolve(code); }
        if (msg.t === 'reject' && !done) { done = true; clearTimeout(to); leaveRoom(); reject(new Error(msg.why)); return; }
        if (msg.t === 'lobby') { Net.players = msg.players; Net.cfg = msg.cfg; }
        if (done) Net.emit(msg.t, msg);
      });
      c.subscribe([b + 'all', b + 'to/' + id], { qos: 0 }, () => hc.send({ t: 'hello', name: me.name, sig: me.sig || null, dev: DEV }));
      // 방장이 방을 닫으면(고정 메시지 삭제) 알림
      c.on('message', (topic, payload) => { if (topic === b + 'room' && !payload.length && Net.hostConn === hc) Net.emit('hostlost', {}); });
    });
  })();
}

function dropPlayer(id) {
  if (!Net.conns.has(id)) return;
  Net.conns.delete(id);
  const pl = Net.players.find(p => p.id === id);
  Net.players = Net.players.filter(p => p.id !== id);
  broadcastLobby();
  Net.emit('left', { id, name: pl?.name });
}
// ── 연결 확인(하트비트): 응답 없는 참가자는 자동 퇴장, 방장이 사라지면 게스트에게 알림 ──
const lastSeen = new Map();
let beat = null, hostSeen = 0;
function startBeat() {
  clearInterval(beat);
  beat = setInterval(() => {
    const now = Date.now();
    if (Net.isHost) {
      sendAll({ t: 'ping' });
      for (const id of [...Net.conns.keys()]) {
        const c = Net.conns.get(id);
        if (!c?.open || now - (lastSeen.get(id) || now) > 8000) { try { c?.close(); } catch (e) {} dropPlayer(id); }
      }
    } else if (Net.hostConn) {
      try { Net.hostConn.open && Net.hostConn.send({ t: 'pong' }); } catch (e) {}
      if (now - hostSeen > 10000) { Net.emit('hostlost', {}); clearInterval(beat); }
    }
  }, 2000);
}
function hostRecv(msg, from, conn) {
  lastSeen.set(from, Date.now());
  if (msg.t === 'pong') return;
  if (msg.t === 'bye') { try { conn.close(); } catch (e) {} dropPlayer(from); return; }
  if (msg.t === 'hello') {
    if (Net.conns.has(from) || Net.players.some(p => p.id === from)) return; // 같은 연결의 중복 인사 무시
    if (msg.dev && msg.dev === DEV) { conn.send({ t: 'reject', why: '방장과 같은 기기에서는 참가할 수 없습니다' }); setTimeout(() => conn.close(), 300); return; }
    // 같은 기기의 이전 접속(끊겼지만 아직 남아 있는 것)은 교체
    for (const old of Net.players.filter(p => msg.dev && p.dev === msg.dev)) {
      const oc = Net.conns.get(old.id); Net.conns.delete(old.id); try { oc?.close(); } catch (e) {}
      Net.players = Net.players.filter(p => p !== old);
    }
    if (Net.players.length >= Net.max || Net.inGame) { conn.send({ t: 'reject', why: Net.inGame ? '이미 게임이 진행 중입니다' : '방이 가득 찼습니다' }); setTimeout(() => conn.close(), 300); return; }
    Net.conns.set(from, conn);
    Net.players.push({ id: from, name: (msg.name || '플레이어').slice(0, 12), team: autoTeam(), ready: false, sig: msg.sig || null, dev: msg.dev || null });
    conn.send({ t: 'welcome', id: from });
    broadcastLobby();
    Net.emit('joined', { id: from, name: msg.name });
    return;
  }
  Net.emit('host:' + msg.t, msg, from);
}
export function autoTeam() {
  const a = Net.players.filter(p => p.team === 'A').length, b = Net.players.filter(p => p.team === 'B').length;
  return a <= b ? 'A' : 'B';
}
export function broadcastLobby() {
  if (!Net.isHost) return;
  const msg = { t: 'lobby', players: Net.players, cfg: Net.cfg, code: Net.code };
  sendAll(msg); Net.emit('lobby', msg);
}
export function sendAll(msg) {
  if (Net.isHost && mq) pub(base + 'all', msg); // 중계 서버로 한 번에 전체 전송
}
export function sendTo(id, msg) {
  if (id === Net.myId) { Net.emit(msg.t, msg); return; }
  const c = Net.conns.get(id); try { c?.open && c.send(msg); } catch (e) {}
}
// 방장: 모두에게(자신 포함) / 게스트: 방장에게
export function send(msg) {
  if (Net.isHost) { sendAll(msg); Net.emit(msg.t, msg); }
  else if (Net.hostConn?.open) Net.hostConn.send(msg);
}
// 게스트 → 방장 요청 (방장 자신이면 로컬 처리)
export function toHost(msg) {
  if (Net.isHost) Net.emit('host:' + msg.t, msg, Net.myId);
  else if (Net.hostConn?.open) Net.hostConn.send(msg);
}

export function leaveRoom() {
  clearInterval(beat); beat = null; lastSeen.clear();
  try { if (!Net.isHost && Net.hostConn?.open) Net.hostConn.send({ t: 'bye' }); } catch (e) {}
  if (Net.isHost && mq) pub(base + 'room', '', { retain: true, qos: 1 }); // 방 닫기
  const c = mq; mq = null; setTimeout(() => { try { c?.end(); } catch (e) {} }, 300);
  Net.peer = null; Net.conns.clear(); Net.hostConn = null; Net.players = []; Net.isHost = false; Net.inGame = false;
}
export const me = () => Net.players.find(p => p.id === Net.myId);
