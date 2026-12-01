import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '../dist');
const PORT = process.env.PORT || 3001;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

// Unified HTTP server: serves built Vite production files (dist/) + WebSocket multiplayer on one port
const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  let filePath = path.join(DIST_DIR, urlPath === '/' ? 'index.html' : urlPath);

  // Prevent path traversal outside dist/
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  // Fallback to index.html if file not found (supports ?room=XXXX links cleanly)
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Run "npm run build" first to generate dist/');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

const wss = new WebSocketServer({ server });

// Map<roomCode, { phase, hostId, circuitId, totalLaps, players: Map<id, { ws, state }> }>
const rooms = new Map();
let nextId = 1;

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 40; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `R${Math.floor(100 + Math.random() * 899)}`;
}

function cleanCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function serializeRoom(code, room) {
  const players = [];
  for (const [, c] of room.players.entries()) {
    players.push(c.state);
  }
  return {
    room: code,
    phase: room.phase,
    hostId: room.hostId,
    circuitId: room.circuitId,
    totalLaps: room.totalLaps,
    players
  };
}

function broadcastRoom(code, payload, excludeId = null) {
  const room = rooms.get(code);
  if (!room) return;
  const msg = JSON.stringify(payload);
  for (const [id, client] of room.players.entries()) {
    if (id !== excludeId && client.ws.readyState === 1) {
      client.ws.send(msg);
    }
  }
}

function assignNextHost(room) {
  const first = room.players.keys().next();
  room.hostId = first.done ? null : first.value;
}

wss.on('connection', (ws) => {
  const playerId = `p${nextId++}`;
  let currentRoomCode = null;

  const leaveCurrentRoom = () => {
    if (!currentRoomCode || !rooms.has(currentRoomCode)) return;
    const prev = rooms.get(currentRoomCode);
    prev.players.delete(playerId);
    if (prev.hostId === playerId) assignNextHost(prev);
    broadcastRoom(currentRoomCode, {
      type: 'leave',
      id: playerId,
      hostId: prev.hostId,
      players: serializeRoom(currentRoomCode, prev).players
    });
    if (prev.players.size === 0) rooms.delete(currentRoomCode);
    currentRoomCode = null;
  };

  ws.on('message', (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (data.type === 'create' || data.type === 'join') {
      leaveCurrentRoom();

      let code = cleanCode(data.room);
      let room;

      if (data.type === 'create') {
        if (!code || rooms.has(code)) {
          code = generateRoomCode();
        }
        room = {
          phase: 'lobby',
          hostId: playerId,
          circuitId: String(data.circuitId || 'monza'),
          totalLaps: Math.max(1, Math.min(50, Number(data.totalLaps) || 3)),
          players: new Map()
        };
        rooms.set(code, room);
      } else {
        if (!code || !rooms.has(code)) {
          ws.send(JSON.stringify({
            type: 'join_error',
            message: `Lobby "${code || 'EMPTY'}" not found. Check the code or click Create Lobby.`
          }));
          return;
        }
        room = rooms.get(code);
      }

      currentRoomCode = code;

      const state = {
        id: playerId,
        name: String(data.name || `Driver-${playerId}`).slice(0, 14),
        teamId: String(data.teamId || 'ferrari'),
        ready: false,
        x: 0,
        y: 0,
        z: 0,
        heading: 0,
        speed: 0,
        steer: 0,
        braking: false,
        lap: 1,
        progress: 0,
        finished: false,
        finishTime: null
      };

      room.players.set(playerId, { ws, state });

      ws.send(JSON.stringify({
        type: 'welcome',
        id: playerId,
        ...serializeRoom(code, room)
      }));

      broadcastRoom(code, {
        type: 'lobby_update',
        ...serializeRoom(code, room)
      }, playerId);
    } else if (data.type === 'ready' && currentRoomCode) {
      const room = rooms.get(currentRoomCode);
      const client = room?.players.get(playerId);
      if (!client) return;
      client.state.ready = Boolean(data.ready);
      if (data.teamId) client.state.teamId = String(data.teamId);
      broadcastRoom(currentRoomCode, {
        type: 'lobby_update',
        ...serializeRoom(currentRoomCode, room)
      });
    } else if (data.type === 'team' && currentRoomCode) {
      const room = rooms.get(currentRoomCode);
      const client = room?.players.get(playerId);
      if (!client) return;
      client.state.teamId = String(data.teamId || 'ferrari');
      broadcastRoom(currentRoomCode, {
        type: 'lobby_update',
        ...serializeRoom(currentRoomCode, room)
      });
    } else if (data.type === 'room_settings' && currentRoomCode) {
      const room = rooms.get(currentRoomCode);
      if (!room || room.hostId !== playerId) return;
      if (data.circuitId) room.circuitId = String(data.circuitId);
      if (data.totalLaps !== undefined) {
        room.totalLaps = Math.max(1, Math.min(50, Number(data.totalLaps) || 3));
      }
      broadcastRoom(currentRoomCode, {
        type: 'lobby_update',
        ...serializeRoom(currentRoomCode, room)
      });
    } else if (data.type === 'start_race' && currentRoomCode) {
      const room = rooms.get(currentRoomCode);
      if (!room || room.hostId !== playerId) return;

      for (const [id, client] of room.players.entries()) {
        if (id !== room.hostId && !client.state.ready) {
          ws.send(JSON.stringify({
            type: 'error',
            message: 'All other players must be READY before starting!'
          }));
          return;
        }
      }

      room.phase = 'racing';
      let slot = 0;
      const gridOrder = [];
      for (const [id, client] of room.players.entries()) {
        client.state.lap = 1;
        client.state.progress = 0;
        client.state.finished = false;
        client.state.finishTime = null;
        gridOrder.push({ id, slot: slot++ });
      }
      broadcastRoom(currentRoomCode, {
        type: 'race_start',
        gridOrder,
        ...serializeRoom(currentRoomCode, room)
      });
    } else if (data.type === 'return_lobby' && currentRoomCode) {
      const room = rooms.get(currentRoomCode);
      if (!room || room.hostId !== playerId) return;
      room.phase = 'lobby';
      for (const [, client] of room.players.entries()) {
        client.state.ready = false;
        client.state.finished = false;
        client.state.finishTime = null;
      }
      broadcastRoom(currentRoomCode, {
        type: 'return_lobby',
        ...serializeRoom(currentRoomCode, room)
      });
    } else if (data.type === 'state' && currentRoomCode) {
      const room = rooms.get(currentRoomCode);
      const client = room?.players.get(playerId);
      if (!client) return;

      const s = client.state;
      s.x = Number(data.x) || 0;
      s.y = Number(data.y) || 0;
      s.z = Number(data.z) || 0;
      s.heading = Number(data.heading) || 0;
      s.speed = Number(data.speed) || 0;
      s.steer = Number(data.steer) || 0;
      s.braking = Boolean(data.braking);
      s.lap = Number(data.lap) || 1;
      s.progress = Number(data.progress) || 0;
      s.finished = Boolean(data.finished);
      s.finishTime = data.finishTime != null ? Number(data.finishTime) : null;
      if (data.teamId) s.teamId = String(data.teamId);
    }
  });

  ws.on('close', leaveCurrentRoom);
});

// Broadcast compact room snapshots at 20 Hz while racing
setInterval(() => {
  for (const [, room] of rooms.entries()) {
    if (room.players.size === 0 || room.phase !== 'racing') continue;
    const players = [];
    for (const [, client] of room.players.entries()) {
      players.push(client.state);
    }
    const msg = JSON.stringify({ type: 'snapshot', players });
    for (const [, client] of room.players.entries()) {
      if (client.ws.readyState === 1) {
        client.ws.send(msg);
      }
    }
  }
}, 50);

server.listen(PORT, () => {
  console.log(`RACE! Production & Multiplayer Server running on http://localhost:${PORT}`);
});
