import Peer from 'peerjs';
import { F1_CIRCUITS } from '../data/f1Circuits.js';

export const MAX_PLAYERS = 8;

const PEER_PREFIX = 'race-f1-fathan-';
const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  // Free public OpenRelay TURN servers so Mobile 4G/5G <-> Wi-Fi & strict NATs always connect!
  {
    urls: 'turn:openrelay.metered.ca:80',
    username: 'openrelayproject',
    credential: 'openrelayproject'
  },
  {
    urls: 'turn:openrelay.metered.ca:443',
    username: 'openrelayproject',
    credential: 'openrelayproject'
  },
  {
    urls: 'turn:openrelay.metered.ca:443?transport=tcp',
    username: 'openrelayproject',
    credential: 'openrelayproject'
  }
];

const MSG_STATE = 1;
const MSG_SNAPSHOT = 2;
const STATE_BYTES = 48;
const SNAP_HEADER_BYTES = 8;
const SNAP_PLAYER_BYTES = 44;

function randomRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function isNewerSeq(seq, lastSeq) {
  if (lastSeq < 0) return true;
  const diff = (seq - lastSeq + 65536) & 65535;
  return diff > 0 && diff < 32768;
}

function toDataView(data) {
  if (data instanceof ArrayBuffer) return new DataView(data);
  if (ArrayBuffer.isView(data)) return new DataView(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

function encodeGuestState(numId, seq, state) {
  const buf = new ArrayBuffer(STATE_BYTES);
  const dv = new DataView(buf);
  const flags = (state.braking ? 1 : 0) | (state.nitroActive ? 2 : 0) | (state.finished ? 4 : 0);
  dv.setUint8(0, MSG_STATE);
  dv.setUint8(1, flags);
  dv.setUint16(2, seq & 65535, true);
  dv.setUint16(4, Math.max(1, state.lap || 1), true);
  dv.setUint16(6, numId & 65535, true);
  dv.setFloat32(8, state.x || 0, true);
  dv.setFloat32(12, state.y || 0, true);
  dv.setFloat32(16, state.z || 0, true);
  dv.setFloat32(20, state.vx || 0, true);
  dv.setFloat32(24, state.vz || 0, true);
  dv.setFloat32(28, state.heading || 0, true);
  dv.setFloat32(32, state.angularVel || 0, true);
  dv.setFloat32(36, state.speed || 0, true);
  dv.setFloat32(40, state.steer || 0, true);
  dv.setFloat32(44, state.raceProgress || 0, true);
  return buf;
}

function decodeGuestState(dv) {
  if (dv.byteLength < STATE_BYTES || dv.getUint8(0) !== MSG_STATE) return null;
  const flags = dv.getUint8(1);
  return {
    braking: (flags & 1) !== 0,
    nitroActive: (flags & 2) !== 0,
    finished: (flags & 4) !== 0,
    seq: dv.getUint16(2, true),
    lap: dv.getUint16(4, true),
    numId: dv.getUint16(6, true),
    x: dv.getFloat32(8, true),
    y: dv.getFloat32(12, true),
    z: dv.getFloat32(16, true),
    vx: dv.getFloat32(20, true),
    vz: dv.getFloat32(24, true),
    heading: dv.getFloat32(28, true),
    angularVel: dv.getFloat32(32, true),
    speed: dv.getFloat32(36, true),
    steer: dv.getFloat32(40, true),
    raceProgress: dv.getFloat32(44, true)
  };
}

function encodeHostSnapshot(players, seq, hostTimeSec) {
  const count = Math.min(255, players.length);
  const buf = new ArrayBuffer(SNAP_HEADER_BYTES + count * SNAP_PLAYER_BYTES);
  const dv = new DataView(buf);
  dv.setUint8(0, MSG_SNAPSHOT);
  dv.setUint8(1, count);
  dv.setUint16(2, seq & 65535, true);
  dv.setFloat32(4, hostTimeSec, true);

  let off = SNAP_HEADER_BYTES;
  for (let i = 0; i < count; i++) {
    const s = players[i];
    const flags = (s.braking ? 1 : 0) | (s.nitroActive ? 2 : 0) | (s.finished ? 4 : 0);
    dv.setUint16(off, s.numId & 65535, true);
    dv.setUint8(off + 2, flags);
    dv.setUint8(off + 3, Math.min(255, Math.max(1, s.lap || 1)));
    dv.setFloat32(off + 4, s.x || 0, true);
    dv.setFloat32(off + 8, s.y || 0, true);
    dv.setFloat32(off + 12, s.z || 0, true);
    dv.setFloat32(off + 16, s.vx || 0, true);
    dv.setFloat32(off + 20, s.vz || 0, true);
    dv.setFloat32(off + 24, s.heading || 0, true);
    dv.setFloat32(off + 28, s.angularVel || 0, true);
    dv.setFloat32(off + 32, s.speed || 0, true);
    dv.setFloat32(off + 36, s.steer || 0, true);
    dv.setFloat32(off + 40, s.raceProgress || 0, true);
    off += SNAP_PLAYER_BYTES;
  }
  return buf;
}

function decodeHostSnapshot(dv) {
  if (dv.byteLength < SNAP_HEADER_BYTES || dv.getUint8(0) !== MSG_SNAPSHOT) return null;
  const count = dv.getUint8(1);
  if (dv.byteLength < SNAP_HEADER_BYTES + count * SNAP_PLAYER_BYTES) return null;
  const seq = dv.getUint16(2, true);
  const hostTimeSec = dv.getFloat32(4, true);

  const items = new Array(count);
  let off = SNAP_HEADER_BYTES;
  for (let i = 0; i < count; i++) {
    const numId = dv.getUint16(off, true);
    const flags = dv.getUint8(off + 2);
    const lap = dv.getUint8(off + 3);
    items[i] = {
      numId,
      braking: (flags & 1) !== 0,
      nitroActive: (flags & 2) !== 0,
      finished: (flags & 4) !== 0,
      lap,
      x: dv.getFloat32(off + 4, true),
      y: dv.getFloat32(off + 8, true),
      z: dv.getFloat32(off + 12, true),
      vx: dv.getFloat32(off + 16, true),
      vz: dv.getFloat32(off + 20, true),
      heading: dv.getFloat32(off + 24, true),
      angularVel: dv.getFloat32(off + 28, true),
      speed: dv.getFloat32(off + 32, true),
      steer: dv.getFloat32(off + 36, true),
      raceProgress: dv.getFloat32(off + 40, true)
    };
    off += SNAP_PLAYER_BYTES;
  }
  return { seq, hostTimeSec, items };
}

export class MultiplayerClient {
  constructor({
    onWelcome,
    onJoinError,
    onKicked,
    onLobbyUpdate,
    onVoteStart,
    onVoteUpdate,
    onRaceStart,
    onReturnLobby,
    onSnapshot,
    onLeave,
    onStatusChange
  }) {
    this.onWelcome = onWelcome;
    this.onJoinError = onJoinError;
    this.onKicked = onKicked;
    this.onLobbyUpdate = onLobbyUpdate;
    this.onVoteStart = onVoteStart;
    this.onVoteUpdate = onVoteUpdate;
    this.onRaceStart = onRaceStart;
    this.onReturnLobby = onReturnLobby;
    this.onSnapshot = onSnapshot;
    this.onLeave = onLeave;
    this.onStatusChange = onStatusChange;

    this.peer = null;
    this.hostCtrlConn = null; // Reliable control channel (lobby, voting, kick, finish)
    this.hostPosConn = null;  // Unreliable UDP-like binary channel (30 Hz car positions!)
    this.isHost = false;
    this.playerId = null;
    this.myNumId = 1;
    this.hostId = null;
    this.roomCode = '';
    this.connected = false;

    this.lastSend = 0;
    this.sendSeq = 0;
    this.lastSnapSeq = -1;
    this._sentFinishForRace = false;
    this.guestRosterByNum = new Map();

    this.room = null;
    this.broadcastTimer = null;
    this.broadcastWorker = null;
    this.joinTimeout = null;
    this.hostReconnectTimer = null;
    this.nextGuestNum = 2;
    this.hostStartMs = performance.now();
    this.hostSnapSeq = 0;

    // Auto-reconnect Host signaling when returning from WhatsApp/Discord or another tab!
    this._onVisibilityChange = () => {
      if (!document.hidden && this.isHost && this.peer && this.peer.disconnected && !this.peer.destroyed) {
        try { this.peer.reconnect(); } catch { /* ignore */ }
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this._onVisibilityChange);
    }
  }

  connect({ mode = 'create', name, room = '', teamId, circuitId, totalLaps }) {
    this.disconnect();
    const cleanRoom = String(room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    const driverName = String(name || 'Driver').slice(0, 14);

    if (mode === 'create') {
      this._startAsHost({ name: driverName, teamId, circuitId, totalLaps, attempt: 0 });
    } else {
      this._joinAsGuest({ name: driverName, roomCode: cleanRoom, teamId });
    }
  }

  // ==================== HOST MODE ====================
  _startAsHost({ name, teamId, circuitId, totalLaps, attempt }) {
    const code = randomRoomCode();
    this.roomCode = code;
    this.isHost = true;
    this.onStatusChange?.('connecting', code);

    const peer = new Peer(`${PEER_PREFIX}${code}`, {
      config: { iceServers: ICE_SERVERS }
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.connected = true;
      this.playerId = 'p1';
      this.myNumId = 1;
      this.hostId = 'p1';
      this.hostStartMs = performance.now();
      this.hostSnapSeq = 0;

      this.room = {
        code,
        phase: 'lobby', // 'lobby' | 'voting' | 'racing'
        hostId: 'p1',
        circuitId: circuitId || 'monza',
        totalLaps: Math.max(1, Math.min(50, Number(totalLaps) || 3)),
        votes: {},
        voteEndTime: 0,
        lastBroadcastSec: 15,
        players: new Map()
      };

      const hostState = {
        id: 'p1',
        numId: 1,
        name,
        teamId: teamId || 'ferrari',
        ready: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vz: 0,
        heading: 0,
        angularVel: 0,
        speed: 0,
        steer: 0,
        braking: false,
        nitroActive: false,
        lap: 1,
        progress: 0,
        raceProgress: 0,
        finished: false,
        finishTime: null
      };
      this.room.players.set('p1', { ctrlConn: null, posConn: null, lastSeq: -1, state: hostState });

      this.onStatusChange?.('online', code);
      this.onWelcome?.({
        id: 'p1',
        numId: 1,
        ...this._serializeHostRoom()
      });

      this._startHostTickLoop();
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer || !this.room) return;

      // Secondary unreliable binary position channel opened by an already-joined guest!
      if (conn.metadata?.channel === 'pos') {
        const pid = conn.metadata.playerId;
        const entry = this.room.players.get(pid);
        if (!entry) {
          try { conn.close(); } catch { /* ignore */ }
          return;
        }
        entry.posConn = conn;
        conn.on('data', (raw) => {
          if (!this.room) return;
          const dv = toDataView(raw);
          if (!dv) return;
          const decoded = decodeGuestState(dv);
          if (!decoded) return;
          if (!isNewerSeq(decoded.seq, entry.lastSeq)) return;
          entry.lastSeq = decoded.seq;
          this._applyDecodedGuestState(entry.state, decoded);
        });
        conn.on('close', () => {
          if (entry.posConn === conn) entry.posConn = null;
        });
        conn.on('error', () => {
          if (entry.posConn === conn) entry.posConn = null;
        });
        return;
      }

      // Primary reliable control channel
      const guestNum = this.nextGuestNum++;
      const guestId = `p${guestNum}`;

      conn.on('data', (data) => {
        if (!this.room) return;
        const dv = toDataView(data);
        if (dv) {
          const entry = this.room.players.get(guestId);
          if (!entry) return;
          const decoded = decodeGuestState(dv);
          if (decoded && isNewerSeq(decoded.seq, entry.lastSeq)) {
            entry.lastSeq = decoded.seq;
            this._applyDecodedGuestState(entry.state, decoded);
          }
          return;
        }
        if (!data || typeof data !== 'object') return;
        this._handleHostIncoming(guestId, guestNum, conn, data);
      });

      const handleDisconnect = () => {
        if (!this.room || !this.room.players.has(guestId)) return;
        const entry = this.room.players.get(guestId);
        try { entry?.posConn?.close(); } catch { /* ignore */ }
        this.room.players.delete(guestId);
        delete this.room.votes[guestId];
        const players = this._serializeHostRoom().players;
        this._broadcastControl({
          type: 'leave',
          id: guestId,
          hostId: this.room.hostId,
          players
        });
        this.onLeave?.({ id: guestId, hostId: this.room.hostId, players });
      };

      conn.on('close', handleDisconnect);
      conn.on('error', handleDisconnect);
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer || peer.destroyed) return;
      // Keep Host room discoverable even if signaling socket blips or Host switches apps briefly!
      if (this.hostReconnectTimer) clearTimeout(this.hostReconnectTimer);
      this.hostReconnectTimer = setTimeout(() => {
        if (this.peer === peer && peer.disconnected && !peer.destroyed) {
          try { peer.reconnect(); } catch { /* ignore */ }
        }
      }, 1000);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (err?.type === 'unavailable-id' && attempt < 4) {
        try { peer.destroy(); } catch { /* ignore */ }
        this._startAsHost({ name, teamId, circuitId, totalLaps, attempt: attempt + 1 });
        return;
      }
      if (err?.type === 'network' || err?.type === 'server-error' || err?.type === 'socket-error') {
        if (this.connected && !peer.destroyed) {
          setTimeout(() => {
            if (this.peer === peer && peer.disconnected && !peer.destroyed) {
              try { peer.reconnect(); } catch { /* ignore */ }
            }
          }, 1500);
          return;
        }
      }
      this.connected = false;
      this.onStatusChange?.('offline', 'SOLO');
    });
  }

  _applyDecodedGuestState(s, d) {
    s.x = d.x;
    s.y = d.y;
    s.z = d.z;
    s.vx = d.vx;
    s.vz = d.vz;
    s.heading = d.heading;
    s.angularVel = d.angularVel;
    s.speed = d.speed;
    s.steer = d.steer;
    s.braking = d.braking;
    s.nitroActive = d.nitroActive;
    s.lap = d.lap;
    s.raceProgress = d.raceProgress;
    if (d.finished) s.finished = true;
  }

  _serializeHostRoom() {
    const players = [];
    for (const [, entry] of this.room.players.entries()) {
      players.push({ ...entry.state });
    }
    return {
      room: this.room.code,
      phase: this.room.phase,
      hostId: this.room.hostId,
      circuitId: this.room.circuitId,
      totalLaps: this.room.totalLaps,
      votes: { ...this.room.votes },
      players
    };
  }

  _broadcastControl(payload, excludeId = null) {
    if (!this.room) return;
    for (const [id, entry] of this.room.players.entries()) {
      if (id === 'p1' || id === excludeId) continue;
      if (entry.ctrlConn && entry.ctrlConn.open) {
        try {
          entry.ctrlConn.send(payload);
        } catch {
          // ignore
        }
      }
    }
  }

  _broadcastBinarySnapshot(buf) {
    if (!this.room) return;
    for (const [id, entry] of this.room.players.entries()) {
      if (id === 'p1') continue;
      // Prefer unreliable UDP-like posConn (0 head-of-line blocking!); fallback to ctrlConn if still connecting
      const conn = (entry.posConn && entry.posConn.open) ? entry.posConn : entry.ctrlConn;
      if (!conn || !conn.open) continue;
      if ((conn.dataChannel?.bufferedAmount || 0) > 16384) continue;
      try {
        conn.send(buf);
      } catch {
        // ignore
      }
    }
  }

  _handleHostIncoming(guestId, guestNum, conn, data) {
    if (data.type === 'join') {
      if (this.room.phase !== 'lobby') {
        try {
          conn.send({
            type: 'join_error',
            message: 'Race is already in progress! Wait until the Host returns to the lobby.'
          });
        } catch { /* ignore */ }
        setTimeout(() => { try { conn.close(); } catch { /* ignore */ } }, 120);
        return;
      }

      if (this.room.players.size >= MAX_PLAYERS) {
        try {
          conn.send({
            type: 'join_error',
            message: `Lobby is full (${MAX_PLAYERS}/${MAX_PLAYERS} drivers)!`
          });
        } catch { /* ignore */ }
        setTimeout(() => { try { conn.close(); } catch { /* ignore */ } }, 120);
        return;
      }

      const state = {
        id: guestId,
        numId: guestNum,
        name: String(data.name || `Driver-${guestId}`).slice(0, 14),
        teamId: String(data.teamId || 'mercedes'),
        ready: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vz: 0,
        heading: 0,
        angularVel: 0,
        speed: 0,
        steer: 0,
        braking: false,
        nitroActive: false,
        lap: 1,
        progress: 0,
        raceProgress: 0,
        finished: false,
        finishTime: null
      };
      this.room.players.set(guestId, { ctrlConn: conn, posConn: null, lastSeq: -1, state });

      const roomData = this._serializeHostRoom();
      conn.send({ type: 'welcome', id: guestId, numId: guestNum, ...roomData });

      const updateMsg = { type: 'lobby_update', ...roomData };
      this._broadcastControl(updateMsg, guestId);
      this.onLobbyUpdate?.(roomData);
    } else if (data.type === 'ready') {
      const entry = this.room.players.get(guestId);
      if (!entry) return;
      entry.state.ready = Boolean(data.ready);
      if (data.teamId) entry.state.teamId = String(data.teamId);
      const roomData = this._serializeHostRoom();
      this._broadcastControl({ type: 'lobby_update', ...roomData });
      this.onLobbyUpdate?.(roomData);
    } else if (data.type === 'team') {
      const entry = this.room.players.get(guestId);
      if (!entry) return;
      entry.state.teamId = String(data.teamId || 'mercedes');
      const roomData = this._serializeHostRoom();
      this._broadcastControl({ type: 'lobby_update', ...roomData });
      this.onLobbyUpdate?.(roomData);
    } else if (data.type === 'vote') {
      if (this.room.phase !== 'voting') return;
      const cid = String(data.circuitId || 'monza');
      this.room.votes[guestId] = cid;
      const timeLeft = Math.max(0, Math.ceil((this.room.voteEndTime - Date.now()) / 1000));
      const payload = { type: 'vote_update', votes: { ...this.room.votes }, timeLeft };
      this._broadcastControl(payload);
      this.onVoteUpdate?.(payload);
    } else if (data.type === 'finish') {
      const entry = this.room.players.get(guestId);
      if (!entry) return;
      entry.state.finished = true;
      entry.state.finishTime = Number(data.finishTime) || 0;
      entry.state.lap = Number(data.lap) || this.room.totalLaps;
      entry.state.raceProgress = this.room.totalLaps + 1;
      const players = this._serializeHostRoom().players;
      this._broadcastControl({ type: 'player_finish', players });
      this.onSnapshot?.(players, (performance.now() - this.hostStartMs) * 0.001);
    }
  }

  _finalizeVoting() {
    if (!this.room || this.room.phase !== 'voting') return;
    const counts = new Map();
    for (const cid of Object.values(this.room.votes)) {
      counts.set(cid, (counts.get(cid) || 0) + 1);
    }

    let maxVotes = 0;
    let leaders = [];
    for (const [cid, count] of counts.entries()) {
      if (count > maxVotes) {
        maxVotes = count;
        leaders = [cid];
      } else if (count === maxVotes) {
        leaders.push(cid);
      }
    }

    let winnerId;
    let isTie = false;
    let tieReason = '';
    let tieCandidates = [];

    if (leaders.length === 1) {
      winnerId = leaders[0];
      tieCandidates = [winnerId];
    } else if (leaders.length > 1) {
      isTie = true;
      tieReason = 'VOTE TIED • RANDOM PICK';
      tieCandidates = [...leaders];
      winnerId = leaders[Math.floor(Math.random() * leaders.length)];
    } else {
      isTie = true;
      tieReason = 'NO VOTES • RANDOM DRAW';
      const pool = [...F1_CIRCUITS].sort(() => Math.random() - 0.5).slice(0, 8).map((c) => c.id);
      tieCandidates = pool;
      winnerId = pool[Math.floor(Math.random() * pool.length)];
    }

    this.room.circuitId = winnerId;
    this.room.phase = 'racing';
    this.hostStartMs = performance.now();
    this.hostSnapSeq = 0;

    let slot = 0;
    const gridOrder = [];
    for (const [id, entry] of this.room.players.entries()) {
      entry.lastSeq = -1;
      entry.state.lap = 1;
      entry.state.progress = 0;
      entry.state.raceProgress = -0.01 * (slot + 1);
      entry.state.finished = false;
      entry.state.finishTime = null;
      gridOrder.push({ id, slot: slot++ });
    }

    // Synchronized tense F1 lights-out hold duration (2.4s..5.0s) so all players react to the exact same green light!
    const lightsHoldSec = Number((2.4 + Math.random() * 2.6).toFixed(2));

    const payload = {
      type: 'race_start',
      winnerCircuitId: winnerId,
      isTie,
      tieReason,
      tieCandidates,
      gridOrder,
      lightsHoldSec,
      ...this._serializeHostRoom()
    };
    this._broadcastControl(payload);
    this.onRaceStart?.(payload);
  }

  _startHostTickLoop() {
    this._stopHostTickLoop();
    const tick = () => {
      if (!this.room) return;

      if (this.room.phase === 'voting') {
        const remMs = this.room.voteEndTime - Date.now();
        const sec = Math.max(0, Math.ceil(remMs / 1000));
        if (sec !== this.room.lastBroadcastSec) {
          this.room.lastBroadcastSec = sec;
          const payload = { type: 'vote_update', votes: { ...this.room.votes }, timeLeft: sec };
          this._broadcastControl(payload);
          this.onVoteUpdate?.(payload);
        }
        if (remMs <= 0) {
          this._finalizeVoting();
        }
        return;
      }

      if (this.room.phase === 'racing') {
        const players = [];
        for (const [, entry] of this.room.players.entries()) {
          players.push(entry.state);
        }
        const hostTimeSec = (performance.now() - this.hostStartMs) * 0.001;
        const seq = (this.hostSnapSeq++) & 65535;
        if (players.length > 1) {
          const bin = encodeHostSnapshot(players, seq, hostTimeSec);
          this._broadcastBinarySnapshot(bin);
        }
        this.onSnapshot?.(players.map((s) => ({ ...s })), hostTimeSec);
      }
    };

    // 30 Hz (33ms) ultra-low-latency Web Worker broadcast tick!
    try {
      const blob = new Blob(['setInterval(() => postMessage(1), 33);'], { type: 'application/javascript' });
      this.broadcastWorker = new Worker(URL.createObjectURL(blob));
      this.broadcastWorker.onmessage = tick;
    } catch {
      this.broadcastTimer = setInterval(tick, 33);
    }
  }

  _stopHostTickLoop() {
    if (this.broadcastWorker) {
      this.broadcastWorker.terminate();
      this.broadcastWorker = null;
    }
    if (this.broadcastTimer) {
      clearInterval(this.broadcastTimer);
      this.broadcastTimer = null;
    }
  }

  // ==================== GUEST MODE ====================
  _syncGuestRoster(players) {
    if (!players) return;
    this.guestRosterByNum.clear();
    for (const p of players) {
      if (p.numId != null) {
        this.guestRosterByNum.set(p.numId, { ...p });
      }
    }
  }

  _handleGuestBinarySnapshot(raw) {
    const dv = toDataView(raw);
    if (!dv) return;
    const decoded = decodeHostSnapshot(dv);
    if (!decoded) return;
    if (!isNewerSeq(decoded.seq, this.lastSnapSeq)) return;
    this.lastSnapSeq = decoded.seq;

    const players = [];
    for (const item of decoded.items) {
      const meta = this.guestRosterByNum.get(item.numId);
      if (!meta) continue;
      meta.x = item.x;
      meta.y = item.y;
      meta.z = item.z;
      meta.vx = item.vx;
      meta.vz = item.vz;
      meta.heading = item.heading;
      meta.angularVel = item.angularVel;
      meta.speed = item.speed;
      meta.steer = item.steer;
      meta.braking = item.braking;
      meta.nitroActive = item.nitroActive;
      meta.lap = item.lap;
      meta.raceProgress = item.raceProgress;
      if (item.finished) meta.finished = true;
      players.push({ ...meta });
    }
    if (players.length > 0) {
      this.onSnapshot?.(players, decoded.hostTimeSec);
    }
  }

  _openGuestUnreliablePosChannel(peer, roomCode, playerId) {
    if (this.hostPosConn) {
      try { this.hostPosConn.close(); } catch { /* ignore */ }
      this.hostPosConn = null;
    }
    try {
      const posConn = peer.connect(`${PEER_PREFIX}${roomCode}`, {
        reliable: false,
        serialization: 'raw',
        metadata: { channel: 'pos', playerId }
      });
      this.hostPosConn = posConn;
      posConn.on('data', (raw) => {
        if (this.peer !== peer) return;
        this._handleGuestBinarySnapshot(raw);
      });
      posConn.on('close', () => {
        if (this.hostPosConn === posConn) this.hostPosConn = null;
      });
      posConn.on('error', () => {
        if (this.hostPosConn === posConn) this.hostPosConn = null;
      });
    } catch {
      this.hostPosConn = null;
    }
  }

  _joinAsGuest({ name, roomCode, teamId }) {
    this.roomCode = roomCode;
    this.isHost = false;
    this.lastSnapSeq = -1;
    this.sendSeq = 0;
    this.onStatusChange?.('connecting', roomCode);

    const peer = new Peer({
      config: { iceServers: ICE_SERVERS }
    });
    this.peer = peer;

    let settled = false;
    const failJoin = (msg) => {
      if (settled) return;
      settled = true;
      if (this.joinTimeout) clearTimeout(this.joinTimeout);
      this.onJoinError?.(msg);
      this.disconnect();
    };

    this.joinTimeout = setTimeout(() => {
      failJoin(`Lobby "${roomCode}" not found or timed out. Make sure the Host is in the lobby and check the Room Code.`);
    }, 18000);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      const conn = peer.connect(`${PEER_PREFIX}${roomCode}`, {
        reliable: true,
        metadata: { channel: 'ctrl' }
      });
      this.hostCtrlConn = conn;

      conn.on('open', () => {
        if (this.peer !== peer) return;
        this.connected = true;
        conn.send({ type: 'join', name, teamId: teamId || 'mercedes' });
      });

      conn.on('data', (data) => {
        // Binary snapshot fallback if unreliable posConn is still opening
        const dv = toDataView(data);
        if (dv) {
          this._handleGuestBinarySnapshot(data);
          return;
        }
        if (!data || typeof data !== 'object') return;
        if (data.type === 'join_error') {
          failJoin(data.message || 'Cannot join lobby.');
        } else if (data.type === 'kicked') {
          this.onKicked?.(data.message || 'You were kicked from the lobby by the Host.');
          this.disconnect();
        } else if (data.type === 'welcome') {
          settled = true;
          if (this.joinTimeout) clearTimeout(this.joinTimeout);
          this.playerId = data.id;
          this.myNumId = data.numId || 2;
          this.hostId = data.hostId;
          this.roomCode = data.room;
          this._syncGuestRoster(data.players);
          this._openGuestUnreliablePosChannel(peer, roomCode, data.id);
          this.onStatusChange?.('online', this.roomCode);
          this.onWelcome?.(data);
        } else if (data.type === 'lobby_update') {
          this.hostId = data.hostId;
          this._syncGuestRoster(data.players);
          this.onLobbyUpdate?.(data);
        } else if (data.type === 'vote_start') {
          this._syncGuestRoster(data.players);
          this.onVoteStart?.(data);
        } else if (data.type === 'vote_update') {
          this.onVoteUpdate?.(data);
        } else if (data.type === 'race_start') {
          this.hostId = data.hostId;
          this.lastSnapSeq = -1;
          this.sendSeq = 0;
          this._sentFinishForRace = false;
          this._syncGuestRoster(data.players);
          if (!this.hostPosConn || !this.hostPosConn.open) {
            this._openGuestUnreliablePosChannel(peer, roomCode, this.playerId);
          }
          this.onRaceStart?.(data);
        } else if (data.type === 'return_lobby') {
          this.hostId = data.hostId;
          this._syncGuestRoster(data.players);
          this.onReturnLobby?.(data);
        } else if (data.type === 'player_finish') {
          this._syncGuestRoster(data.players);
          this.onSnapshot?.(data.players, null);
        } else if (data.type === 'leave') {
          if (data.hostId !== undefined) this.hostId = data.hostId;
          this._syncGuestRoster(data.players);
          this.onLeave?.(data);
        }
      });

      conn.on('close', () => {
        if (!settled) {
          failJoin(`Lobby "${roomCode}" closed or not found.`);
        } else {
          this.connected = false;
          this.onStatusChange?.('offline', this.roomCode || 'SOLO');
        }
      });

      conn.on('error', () => {
        if (!settled) failJoin(`Unable to connect to lobby "${roomCode}".`);
      });
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (!settled) {
        if (err?.type === 'peer-unavailable') {
          failJoin(`Lobby "${roomCode}" not found. Check the code or click Create Lobby.`);
        } else {
          failJoin('Unable to connect to multiplayer network. Check your internet connection.');
        }
      }
    });
  }

  // ==================== PUBLIC ACTIONS ====================
  kickPlayer(targetId) {
    if (!this.connected || !this.isHost || !this.room) return;
    if (targetId === 'p1') return;
    const entry = this.room.players.get(targetId);
    if (!entry) return;

    try {
      if (entry.ctrlConn && entry.ctrlConn.open) {
        entry.ctrlConn.send({
          type: 'kicked',
          message: 'You were kicked from the lobby by the Host.'
        });
      }
    } catch { /* ignore */ }

    const ctrlToClose = entry.ctrlConn;
    const posToClose = entry.posConn;
    this.room.players.delete(targetId);
    delete this.room.votes[targetId];

    setTimeout(() => {
      try { ctrlToClose?.close(); } catch { /* ignore */ }
      try { posToClose?.close(); } catch { /* ignore */ }
    }, 80);

    const players = this._serializeHostRoom().players;
    this._broadcastControl({ type: 'leave', id: targetId, hostId: this.room.hostId, players });
    this.onLeave?.({ id: targetId, hostId: this.room.hostId, players });
  }

  sendReady(ready, teamId) {
    if (!this.connected) return;
    if (this.isHost && this.room) {
      const entry = this.room.players.get('p1');
      if (!entry) return;
      entry.state.ready = Boolean(ready);
      if (teamId) entry.state.teamId = String(teamId);
      const roomData = this._serializeHostRoom();
      this._broadcastControl({ type: 'lobby_update', ...roomData });
      this.onLobbyUpdate?.(roomData);
    } else if (this.hostCtrlConn?.open) {
      this.hostCtrlConn.send({ type: 'ready', ready: Boolean(ready), teamId });
    }
  }

  sendTeam(teamId) {
    if (!this.connected) return;
    if (this.isHost && this.room) {
      const entry = this.room.players.get('p1');
      if (!entry) return;
      entry.state.teamId = String(teamId);
      const roomData = this._serializeHostRoom();
      this._broadcastControl({ type: 'lobby_update', ...roomData });
      this.onLobbyUpdate?.(roomData);
    } else if (this.hostCtrlConn?.open) {
      this.hostCtrlConn.send({ type: 'team', teamId });
    }
  }

  sendRoomSettings({ totalLaps }) {
    if (!this.connected || !this.isHost || !this.room) return;
    if (totalLaps !== undefined) {
      this.room.totalLaps = Math.max(1, Math.min(50, Number(totalLaps) || 3));
    }
    const roomData = this._serializeHostRoom();
    this._broadcastControl({ type: 'lobby_update', ...roomData });
    this.onLobbyUpdate?.(roomData);
  }

  sendStartVoting() {
    if (!this.connected || !this.isHost || !this.room) return;
    for (const [id, entry] of this.room.players.entries()) {
      if (id !== 'p1' && !entry.state.ready) return;
    }

    this.room.phase = 'voting';
    this.room.votes = {};
    this.room.voteEndTime = Date.now() + 15000;
    this.room.lastBroadcastSec = 15;

    const payload = {
      type: 'vote_start',
      timeLeft: 15,
      votes: {},
      ...this._serializeHostRoom()
    };
    this._broadcastControl(payload);
    this.onVoteStart?.(payload);
  }

  sendVote(circuitId) {
    if (!this.connected) return;
    if (this.isHost && this.room && this.room.phase === 'voting') {
      this.room.votes.p1 = String(circuitId);
      const timeLeft = Math.max(0, Math.ceil((this.room.voteEndTime - Date.now()) / 1000));
      const payload = { type: 'vote_update', votes: { ...this.room.votes }, timeLeft };
      this._broadcastControl(payload);
      this.onVoteUpdate?.(payload);
    } else if (this.hostCtrlConn?.open) {
      this.hostCtrlConn.send({ type: 'vote', circuitId: String(circuitId) });
    }
  }

  sendReturnLobby() {
    if (!this.connected || !this.isHost || !this.room) return;
    this.room.phase = 'lobby';
    this.room.votes = {};
    for (const [, entry] of this.room.players.entries()) {
      entry.state.ready = false;
      entry.state.finished = false;
      entry.state.finishTime = null;
      entry.state.raceProgress = 0;
    }
    const payload = { type: 'return_lobby', ...this._serializeHostRoom() };
    this._broadcastControl(payload);
    this.onReturnLobby?.(payload);
  }

  sendState(state) {
    if (!this.connected) return;

    if (this.isHost && this.room) {
      const entry = this.room.players.get('p1');
      if (entry) {
        const s = entry.state;
        s.x = state.x;
        s.y = state.y || 0;
        s.z = state.z;
        s.vx = state.vx || 0;
        s.vz = state.vz || 0;
        s.heading = state.heading;
        s.angularVel = state.angularVel || 0;
        s.speed = state.speed;
        s.steer = state.steer;
        s.braking = Boolean(state.braking);
        s.nitroActive = Boolean(state.nitroActive);
        s.lap = state.lap;
        s.progress = state.progress;
        s.raceProgress = state.raceProgress || 0;
        if (state.finished && !s.finished) {
          s.finished = true;
          s.finishTime = state.finishTime;
          this._broadcastControl({ type: 'player_finish', players: this._serializeHostRoom().players });
        }
      }
      return;
    }

    // Send reliable finish event ONCE on control channel so exact finishTime is NEVER lost
    if (state.finished && !this._sentFinishForRace && this.hostCtrlConn?.open) {
      this._sentFinishForRace = true;
      try {
        this.hostCtrlConn.send({ type: 'finish', finishTime: state.finishTime, lap: state.lap });
      } catch { /* ignore */ }
    }

    // 30 Hz (33ms) ultra-light 48-byte binary state over unreliable UDP-like channel!
    const now = performance.now();
    if (now - this.lastSend < 32) return;
    const conn = (this.hostPosConn && this.hostPosConn.open) ? this.hostPosConn : this.hostCtrlConn;
    if (!conn || !conn.open) return;
    if (!state.finished && (conn.dataChannel?.bufferedAmount || 0) > 16384) return;

    this.lastSend = now;
    const seq = (this.sendSeq++) & 65535;
    const bin = encodeGuestState(this.myNumId, seq, state);
    try {
      conn.send(bin);
    } catch {
      // ignore
    }
  }

  disconnect() {
    if (this.joinTimeout) {
      clearTimeout(this.joinTimeout);
      this.joinTimeout = null;
    }
    if (this.hostReconnectTimer) {
      clearTimeout(this.hostReconnectTimer);
      this.hostReconnectTimer = null;
    }
    this._stopHostTickLoop();
    if (this.hostPosConn) {
      try { this.hostPosConn.close(); } catch { /* ignore */ }
      this.hostPosConn = null;
    }
    if (this.hostCtrlConn) {
      try { this.hostCtrlConn.close(); } catch { /* ignore */ }
      this.hostCtrlConn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch { /* ignore */ }
      this.peer = null;
    }
    this.room = null;
    this.guestRosterByNum.clear();
    this.isHost = false;
    this.connected = false;
    this.playerId = null;
    this.hostId = null;
  }
}
