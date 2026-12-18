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
        Net.players = [{ id, name: me.name, team: 'A', ready: true, sig: me.sig || null, host: true }];
        p.on('connection', conn => acceptConn(conn));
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
function hostRecv(msg, from, conn) {
  if (msg.t === 'hello') {
    if (Net.players.length >= Net.max || Net.inGame) { conn.send({ t: 'reject', why: Net.inGame ? '이미 게임이 진행 중입니다' : '방이 가득 찼습니다' }); setTimeout(() => conn.close(), 300); return; }
    Net.conns.set(from, conn);
    Net.players.push({ id: from, name: (msg.name || '플레이어').slice(0, 12), team: autoTeam(), ready: false, sig: msg.sig || null });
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
    const p = makePeer();
    let done = false;
    const to = setTimeout(() => { if (!done) { done = true; reject(new Error('연결 시간 초과 — 코드를 확인하세요')); p.destroy(); } }, 15000);
    p.on('open', id => {
      Net.peer = p; Net.isHost = false; Net.myId = id; Net.code = code;
      const c = p.connect(PREFIX + code, { reliable: true });
      Net.hostConn = c;
      c.on('open', () => { c.send({ t: 'hello', name: me.name, sig: me.sig || null }); });
      c.on('data', msg => {
        if (msg.t === 'welcome' && !done) { done = true; clearTimeout(to); resolve(code); }
        if (msg.t === 'reject' && !done) { done = true; clearTimeout(to); reject(new Error(msg.why)); }
        if (msg.t === 'lobby') { Net.players = msg.players; Net.cfg = msg.cfg; }
        Net.emit(msg.t, msg);
      });
      c.on('close', () => Net.emit('hostlost', {}));
    });
    p.on('error', err => {
      if (!done) { done = true; clearTimeout(to); reject(new Error(err.type === 'peer-unavailable' ? '방을 찾을 수 없습니다' : '연결 오류: ' + err.type)); }
      else Net.emit('error', err);
    });
  });
}

export function leaveRoom() {
  try { Net.peer?.destroy(); } catch (e) {}
  Net.peer = null; Net.conns.clear(); Net.hostConn = null; Net.players = []; Net.isHost = false; Net.inGame = false;
}
export const me = () => Net.players.find(p => p.id === Net.myId);
