import Peer from 'peerjs';
import { F1_CIRCUITS } from '../data/f1Circuits.js';

const PEER_PREFIX = 'race-f1-fathan-';
const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' }
];

function randomRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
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
    this.hostConn = null;
    this.isHost = false;
    this.playerId = null;
    this.hostId = null;
    this.roomCode = '';
    this.connected = false;
    this.lastSend = 0;

    this.room = null;
    this.broadcastTimer = null;
    this.broadcastWorker = null;
    this.joinTimeout = null;
    this.nextGuestNum = 2;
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
      this.hostId = 'p1';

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
        peerId: peer.id,
        name,
        teamId: teamId || 'ferrari',
        ready: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vz: 0,
        heading: 0,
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
      this.room.players.set('p1', { conn: null, state: hostState });

      this.onStatusChange?.('online', code);
      this.onWelcome?.({
        id: 'p1',
        ...this._serializeHostRoom()
      });

      this._startHostTickLoop();
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer || !this.room) return;
      const guestId = `p${this.nextGuestNum++}`;

      conn.on('data', (data) => {
        if (!data || typeof data !== 'object' || !this.room) return;
        this._handleHostIncoming(guestId, conn, data);
      });

      const handleDisconnect = () => {
        if (!this.room || !this.room.players.has(guestId)) return;
        this.room.players.delete(guestId);
        delete this.room.votes[guestId];
        const players = this._serializeHostRoom().players;
        this._broadcastToGuests({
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

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (err?.type === 'unavailable-id' && attempt < 4) {
        try { peer.destroy(); } catch { /* ignore */ }
        this._startAsHost({ name, teamId, circuitId, totalLaps, attempt: attempt + 1 });
        return;
      }
      this.connected = false;
      this.onStatusChange?.('offline', 'SOLO');
    });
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

  _broadcastToGuests(payload, excludeId = null, dropIfCongested = false) {
    if (!this.room) return;
    for (const [id, entry] of this.room.players.entries()) {
      if (id === 'p1' || id === excludeId) continue;
      if (entry.conn && entry.conn.open) {
        if (dropIfCongested && (entry.conn.dataChannel?.bufferedAmount || 0) > 24576) {
          continue;
        }
        try {
          entry.conn.send(payload);
        } catch {
          // ignore
        }
      }
    }
  }

  _handleHostIncoming(guestId, conn, data) {
    if (data.type === 'join') {
      // BLOCK MID-RACE / MID-VOTING JOINS!
      if (this.room.phase !== 'lobby') {
        try {
          conn.send({
            type: 'join_error',
            message: 'Race is already in progress! Wait until the Host returns to the lobby.'
          });
        } catch { /* ignore */ }
        setTimeout(() => {
          try { conn.close(); } catch { /* ignore */ }
        }, 120);
        return;
      }

      const state = {
        id: guestId,
        peerId: String(data.peerId || conn.peer || ''),
        name: String(data.name || `Driver-${guestId}`).slice(0, 14),
        teamId: String(data.teamId || 'mercedes'),
        ready: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vz: 0,
        heading: 0,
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
      this.room.players.set(guestId, { conn, state });

      const roomData = this._serializeHostRoom();
      conn.send({ type: 'welcome', id: guestId, ...roomData });

      const updateMsg = { type: 'lobby_update', ...roomData };
      this._broadcastToGuests(updateMsg, guestId);
      this.onLobbyUpdate?.(roomData);
    } else if (data.type === 'ready') {
      const entry = this.room.players.get(guestId);
      if (!entry) return;
      entry.state.ready = Boolean(data.ready);
      if (data.teamId) entry.state.teamId = String(data.teamId);
      const roomData = this._serializeHostRoom();
      this._broadcastToGuests({ type: 'lobby_update', ...roomData });
      this.onLobbyUpdate?.(roomData);
    } else if (data.type === 'team') {
      const entry = this.room.players.get(guestId);
      if (!entry) return;
      entry.state.teamId = String(data.teamId || 'mercedes');
      const roomData = this._serializeHostRoom();
      this._broadcastToGuests({ type: 'lobby_update', ...roomData });
      this.onLobbyUpdate?.(roomData);
    } else if (data.type === 'vote') {
      if (this.room.phase !== 'voting') return;
      const cid = String(data.circuitId || 'monza');
      this.room.votes[guestId] = cid;
      const timeLeft = Math.max(0, Math.ceil((this.room.voteEndTime - Date.now()) / 1000));
      const payload = { type: 'vote_update', votes: { ...this.room.votes }, timeLeft };
      this._broadcastToGuests(payload);
      this.onVoteUpdate?.(payload);
    } else if (data.type === 'state') {
      const entry = this.room.players.get(guestId);
      if (!entry) return;
      const s = entry.state;
      s.x = Number(data.x) || 0;
      s.y = Number(data.y) || 0;
      s.z = Number(data.z) || 0;
      s.vx = Number(data.vx) || 0;
      s.vz = Number(data.vz) || 0;
      s.heading = Number(data.heading) || 0;
      s.speed = Number(data.speed) || 0;
      s.steer = Number(data.steer) || 0;
      s.braking = Boolean(data.braking);
      s.nitroActive = Boolean(data.nitroActive);
      s.lap = Number(data.lap) || 1;
      s.progress = Number(data.progress) || 0;
      s.raceProgress = Number(data.raceProgress) || 0;
      s.finished = Boolean(data.finished);
      s.finishTime = data.finishTime != null ? Number(data.finishTime) : null;
      if (data.teamId) s.teamId = String(data.teamId);
    }
  }

  _finalizeVoting() {
    if (!this.room || this.room.phase !== 'voting') return;
    // Count votes per circuit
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

    // Pick winner; if tied (or 0 votes), broadcast candidate pool so all clients run the random roulette animation!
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

    let slot = 0;
    const gridOrder = [];
    for (const [id, entry] of this.room.players.entries()) {
      entry.state.lap = 1;
      entry.state.progress = 0;
      entry.state.raceProgress = -0.01 * (slot + 1);
      entry.state.finished = false;
      entry.state.finishTime = null;
      gridOrder.push({ id, slot: slot++ });
    }

    const payload = {
      type: 'race_start',
      winnerCircuitId: winnerId,
      isTie,
      tieReason,
      tieCandidates,
      gridOrder,
      ...this._serializeHostRoom()
    };
    this._broadcastToGuests(payload);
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
          this._broadcastToGuests(payload);
          this.onVoteUpdate?.(payload);
        }
        if (remMs <= 0) {
          this._finalizeVoting();
        }
        return;
      }

      if (this.room.phase === 'racing') {
        const players = this._serializeHostRoom().players;
        this._broadcastToGuests({ type: 'snapshot', players }, null, true);
        this.onSnapshot?.(players);
      }
    };

    try {
      const blob = new Blob(['setInterval(() => postMessage(1), 50);'], { type: 'application/javascript' });
      this.broadcastWorker = new Worker(URL.createObjectURL(blob));
      this.broadcastWorker.onmessage = tick;
    } catch {
      this.broadcastTimer = setInterval(tick, 50);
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
  _joinAsGuest({ name, roomCode, teamId }) {
    this.roomCode = roomCode;
    this.isHost = false;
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
      failJoin(`Lobby "${roomCode}" not found or timed out. Check the Room Code.`);
    }, 9000);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      const conn = peer.connect(`${PEER_PREFIX}${roomCode}`, { reliable: true });
      this.hostConn = conn;

      conn.on('open', () => {
        if (this.peer !== peer) return;
        this.connected = true;
        conn.send({ type: 'join', name, teamId: teamId || 'mercedes', peerId: peer.id });
      });

      conn.on('data', (data) => {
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
          this.hostId = data.hostId;
          this.roomCode = data.room;
          this.onStatusChange?.('online', this.roomCode);
          this.onWelcome?.(data);
        } else if (data.type === 'lobby_update') {
          this.hostId = data.hostId;
          this.onLobbyUpdate?.(data);
        } else if (data.type === 'vote_start') {
          this.onVoteStart?.(data);
        } else if (data.type === 'vote_update') {
          this.onVoteUpdate?.(data);
        } else if (data.type === 'race_start') {
          this.hostId = data.hostId;
          this.onRaceStart?.(data);
        } else if (data.type === 'return_lobby') {
          this.hostId = data.hostId;
          this.onReturnLobby?.(data);
        } else if (data.type === 'snapshot') {
          this.onSnapshot?.(data.players);
        } else if (data.type === 'leave') {
          if (data.hostId !== undefined) this.hostId = data.hostId;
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
      if (entry.conn && entry.conn.open) {
        entry.conn.send({
          type: 'kicked',
          message: 'You were kicked from the lobby by the Host.'
        });
      }
    } catch { /* ignore */ }

    const connToClose = entry.conn;
    this.room.players.delete(targetId);
    delete this.room.votes[targetId];

    setTimeout(() => {
      try { connToClose?.close(); } catch { /* ignore */ }
    }, 80);

    const players = this._serializeHostRoom().players;
    this._broadcastToGuests({ type: 'leave', id: targetId, hostId: this.room.hostId, players });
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
      this._broadcastToGuests({ type: 'lobby_update', ...roomData });
      this.onLobbyUpdate?.(roomData);
    } else if (this.hostConn?.open) {
      this.hostConn.send({ type: 'ready', ready: Boolean(ready), teamId });
    }
  }

  sendTeam(teamId) {
    if (!this.connected) return;
    if (this.isHost && this.room) {
      const entry = this.room.players.get('p1');
      if (!entry) return;
      entry.state.teamId = String(teamId);
      const roomData = this._serializeHostRoom();
      this._broadcastToGuests({ type: 'lobby_update', ...roomData });
      this.onLobbyUpdate?.(roomData);
    } else if (this.hostConn?.open) {
      this.hostConn.send({ type: 'team', teamId });
    }
  }

  sendRoomSettings({ totalLaps }) {
    if (!this.connected || !this.isHost || !this.room) return;
    if (totalLaps !== undefined) {
      this.room.totalLaps = Math.max(1, Math.min(50, Number(totalLaps) || 3));
    }
    const roomData = this._serializeHostRoom();
    this._broadcastToGuests({ type: 'lobby_update', ...roomData });
    this.onLobbyUpdate?.(roomData);
  }

  // Host clicks START RACE -> enters 15-second real-time Circuit Voting!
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
    this._broadcastToGuests(payload);
    this.onVoteStart?.(payload);
  }

  sendVote(circuitId) {
    if (!this.connected) return;
    if (this.isHost && this.room && this.room.phase === 'voting') {
      this.room.votes['p1'] = String(circuitId);
      const timeLeft = Math.max(0, Math.ceil((this.room.voteEndTime - Date.now()) / 1000));
      const payload = { type: 'vote_update', votes: { ...this.room.votes }, timeLeft };
      this._broadcastToGuests(payload);
      this.onVoteUpdate?.(payload);
    } else if (this.hostConn?.open) {
      this.hostConn.send({ type: 'vote', circuitId: String(circuitId) });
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
    this._broadcastToGuests(payload);
    this.onReturnLobby?.(payload);
  }

  sendState(state) {
    if (!this.connected) return;
    const compact = {
      type: 'state',
      x: Math.round(state.x * 100) / 100,
      y: Math.round((state.y || 0) * 100) / 100,
      z: Math.round(state.z * 100) / 100,
      vx: Math.round((state.vx || 0) * 10) / 10,
      vz: Math.round((state.vz || 0) * 10) / 10,
      heading: Math.round(state.heading * 1000) / 1000,
      speed: Math.round(state.speed * 10) / 10,
      steer: Math.round(state.steer * 100) / 100,
      braking: Boolean(state.braking),
      nitroActive: Boolean(state.nitroActive),
      lap: state.lap,
      progress: Math.round(state.progress * 1000) / 1000,
      raceProgress: Math.round((state.raceProgress || 0) * 10000) / 10000,
      finished: Boolean(state.finished),
      finishTime: state.finishTime,
      teamId: state.teamId
    };

    if (this.isHost && this.room) {
      const entry = this.room.players.get('p1');
      if (entry) Object.assign(entry.state, compact);
      return;
    }

    const now = performance.now();
    if (now - this.lastSend < 55 && !state.finished) return;
    if (!state.finished && (this.hostConn?.dataChannel?.bufferedAmount || 0) > 24576) return;
    this.lastSend = now;

    if (this.hostConn?.open) {
      try {
        this.hostConn.send(compact);
      } catch {
        // ignore
      }
    }
  }

  disconnect() {
    if (this.joinTimeout) {
      clearTimeout(this.joinTimeout);
      this.joinTimeout = null;
    }
    this._stopHostTickLoop();
    if (this.hostConn) {
      try { this.hostConn.close(); } catch { /* ignore */ }
      this.hostConn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch { /* ignore */ }
      this.peer = null;
    }
    this.room = null;
    this.isHost = false;
    this.connected = false;
    this.playerId = null;
    this.hostId = null;
  }
}
