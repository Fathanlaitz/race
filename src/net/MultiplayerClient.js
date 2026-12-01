export class MultiplayerClient {
  constructor({ onWelcome, onJoinError, onLobbyUpdate, onRaceStart, onReturnLobby, onSnapshot, onLeave, onStatusChange }) {
    this.onWelcome = onWelcome;
    this.onJoinError = onJoinError;
    this.onLobbyUpdate = onLobbyUpdate;
    this.onRaceStart = onRaceStart;
    this.onReturnLobby = onReturnLobby;
    this.onSnapshot = onSnapshot;
    this.onLeave = onLeave;
    this.onStatusChange = onStatusChange;

    this.ws = null;
    this.playerId = null;
    this.hostId = null;
    this.roomCode = '';
    this.connected = false;
    this.lastSend = 0;
  }

  connect({ mode = 'create', name, room = '', teamId, circuitId, totalLaps }) {
    this.disconnect();
    const cleanRoom = String(room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    this.roomCode = cleanRoom;

    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const wsUrl = `${proto}://${window.location.host}/ws`;

    this.onStatusChange?.('connecting', this.roomCode || '...');

    try {
      this.ws = new WebSocket(wsUrl);
    } catch {
      this.onStatusChange?.('offline', this.roomCode || 'SOLO');
      return;
    }

    this.ws.addEventListener('open', () => {
      this.connected = true;
      this.ws.send(JSON.stringify({
        type: mode === 'join' ? 'join' : 'create',
        name,
        room: cleanRoom,
        teamId,
        circuitId,
        totalLaps
      }));
      this.onStatusChange?.('online', this.roomCode || '...');
    });

    this.ws.addEventListener('message', (event) => {
      let data;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }

      if (data.type === 'welcome') {
        this.playerId = data.id;
        this.hostId = data.hostId;
        this.roomCode = data.room;
        this.onStatusChange?.('online', this.roomCode);
        this.onWelcome?.(data);
      } else if (data.type === 'join_error') {
        this.onJoinError?.(data.message || 'Unable to join lobby.');
        this.disconnect();
      } else if (data.type === 'lobby_update') {
        this.hostId = data.hostId;
        this.onLobbyUpdate?.(data);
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

    this.ws.addEventListener('close', () => {
      this.connected = false;
      this.onStatusChange?.('offline', this.roomCode || 'SOLO');
    });

    this.ws.addEventListener('error', () => {
      this.connected = false;
      this.onStatusChange?.('offline', this.roomCode || 'SOLO');
    });
  }

  sendReady(ready, teamId) {
    if (!this.connected || !this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify({ type: 'ready', ready, teamId }));
  }

  sendTeam(teamId) {
    if (!this.connected || !this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify({ type: 'team', teamId }));
  }

  sendRoomSettings({ circuitId, totalLaps }) {
    if (!this.connected || !this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify({ type: 'room_settings', circuitId, totalLaps }));
  }

  sendStartRace() {
    if (!this.connected || !this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify({ type: 'start_race' }));
  }

  sendReturnLobby() {
    if (!this.connected || !this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify({ type: 'return_lobby' }));
  }

  sendState(state) {
    if (!this.connected || !this.ws || this.ws.readyState !== 1) return;
    const now = performance.now();
    if (now - this.lastSend < 50) return;
    this.lastSend = now;

    this.ws.send(JSON.stringify({
      type: 'state',
      x: Math.round(state.x * 100) / 100,
      y: Math.round((state.y || 0) * 100) / 100,
      z: Math.round(state.z * 100) / 100,
      heading: Math.round(state.heading * 1000) / 1000,
      speed: Math.round(state.speed * 10) / 10,
      steer: Math.round(state.steer * 100) / 100,
      braking: state.braking,
      lap: state.lap,
      progress: Math.round(state.progress * 1000) / 1000,
      finished: state.finished,
      finishTime: state.finishTime,
      teamId: state.teamId
    }));
  }

  disconnect() {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.connected = false;
    this.playerId = null;
    this.hostId = null;
  }
}
