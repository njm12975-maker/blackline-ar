// 대전 모드 네트워크: PeerJS(WebRTC) 기반, 방장이 중계·판정하는 스타 구조 (최대 8명)
const PREFIX = 'blackline-ar-v1-';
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
function makePeer(id) {
  // 기본 PeerJS 공개 시그널링 서버 + 구글 STUN. ?peer=host:port 로 자체 서버 지정 가능
  const own = new URLSearchParams(location.search).get('peer');
  const srv = own ? { host: own.split(':')[0], port: +(own.split(':')[1] || 443), path: '/', secure: location.protocol === 'https:' && !own.startsWith('localhost') } : {};
  return new Peer(id, { debug: 1, ...srv, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] } });
}

export function hostRoom(me) {
  return new Promise((resolve, reject) => {
    if (!window.Peer) return reject(new Error('PeerJS 로드 실패'));
    const tryOpen = (attempt) => {
      Net.code = newCode();
      const p = makePeer(PREFIX + Net.code);
      p.on('open', id => {
        Net.peer = p; Net.isHost = true; Net.myId = id;
        Net.players = [{ id, name: me.name, team: 'A', ready: true, sig: me.sig || null, host: true, dev: DEV }];
        p.on('connection', conn => acceptConn(conn));
        startBeat();
        resolve(Net.code);
      });
      p.on('error', err => {
        if (err.type === 'unavailable-id' && attempt < 4) { p.destroy(); tryOpen(attempt + 1); }
        else if (!Net.peer) reject(err);
        else Net.emit('error', err);
      });
      p.on('disconnected', () => { try { p.reconnect(); } catch (e) {} });
    };
    tryOpen(0);
  });
}

function acceptConn(conn) {
  conn.on('open', () => {
    conn.on('data', d => hostRecv(d, conn.peer, conn));
    conn.on('close', () => dropPlayer(conn.peer));
    conn.on('error', () => dropPlayer(conn.peer));
  });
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
  for (const c of Net.conns.values()) { try { c.open && c.send(msg); } catch (e) {} }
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

export function joinRoom(code, me) {
  return new Promise((resolve, reject) => {
    if (!window.Peer) return reject(new Error('PeerJS 로드 실패'));
    code = code.toUpperCase().trim();
    if (Net.peer) leaveRoom(); // 이전 접속 정리 (중복 참가 방지)
    const p = makePeer();
    let done = false;
    const to = setTimeout(() => { if (!done) { done = true; reject(new Error('연결 시간 초과 — 코드를 확인하세요')); p.destroy(); } }, 15000);
    p.on('open', id => {
      Net.peer = p; Net.isHost = false; Net.myId = id; Net.code = code;
      const c = p.connect(PREFIX + code, { reliable: true });
      Net.hostConn = c;
      c.on('open', () => { c.send({ t: 'hello', name: me.name, sig: me.sig || null, dev: DEV }); });
      c.on('data', msg => {
        hostSeen = Date.now();
        if (msg.t === 'ping') return;
        if (msg.t === 'welcome' && !done) { done = true; clearTimeout(to); startBeat(); resolve(code); }
        if (msg.t === 'reject' && !done) { done = true; clearTimeout(to); reject(new Error(msg.why)); }
        if (msg.t === 'lobby') { Net.players = msg.players; Net.cfg = msg.cfg; }
        Net.emit(msg.t, msg);
      });
      c.on('close', () => { if (Net.hostConn === c) Net.emit('hostlost', {}); });
    });
    p.on('error', err => {
      if (!done) { done = true; clearTimeout(to); reject(new Error(err.type === 'peer-unavailable' ? '방을 찾을 수 없습니다' : '연결 오류: ' + err.type)); }
      else Net.emit('error', err);
    });
  });
}

export function leaveRoom() {
  clearInterval(beat); beat = null; lastSeen.clear();
  try { if (!Net.isHost && Net.hostConn?.open) Net.hostConn.send({ t: 'bye' }); } catch (e) {}
  const pr = Net.peer; setTimeout(() => { try { pr?.destroy(); } catch (e) {} }, 150);
  Net.peer = null; Net.conns.clear(); Net.hostConn = null; Net.players = []; Net.isHost = false; Net.inGame = false;
}
export const me = () => Net.players.find(p => p.id === Net.myId);
