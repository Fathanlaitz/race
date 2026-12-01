import * as THREE from 'three';
import { F1_TEAMS, getTeamById } from './data/f1Teams.js';
import { F1_CIRCUITS } from './data/f1Circuits.js';
import { SunsetEnvironment } from './world/SunsetEnvironment.js';
import { CircuitTrack } from './world/CircuitTrack.js';
import { CarModel } from './car/CarModel.js';
import { CarPhysics } from './car/CarPhysics.js';
import { CameraRig } from './game/CameraRig.js';
import { BackgroundLoop } from './game/BackgroundLoop.js';
import { SpeedMotionBlur } from './fx/SpeedMotionBlur.js';
import { SoundEngine } from './audio/SoundEngine.js';
import { HUD } from './ui/HUD.js';
import { MultiplayerClient } from './net/MultiplayerClient.js';

// Scene & Shadow-Enabled Renderer
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.3, 1800);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.0));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
container.appendChild(renderer.domElement);

const motionBlur = new SpeedMotionBlur(renderer);

// Graphics Preset: 'perf' (low-end laptops) | 'balanced' (default) | 'high'
let gfxMode = 'balanced';
function applyGfxMode(mode) {
  gfxMode = mode;
  if (mode === 'perf') {
    renderer.setPixelRatio(0.85);
    renderer.shadowMap.enabled = false;
    environment.setShadowQuality('perf');
    motionBlur.setEnabled(false);
  } else if (mode === 'high') {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    environment.setShadowQuality('high');
    motionBlur.setEnabled(true);
  } else {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.0));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    environment.setShadowQuality('balanced');
    motionBlur.setEnabled(true);
  }
  renderer.setSize(window.innerWidth, window.innerHeight);
  motionBlur.setSize(window.innerWidth, window.innerHeight);
  hud.setGfxLabel(mode);
}

// Populate 10 Real F1 Teams on Entry Screen
let selectedTeamId = 'ferrari';
const teamGridEl = document.getElementById('team-grid');
F1_TEAMS.forEach((team) => {
  const btn = document.createElement('button');
  btn.className = `team-btn${team.id === selectedTeamId ? ' active' : ''}`;
  btn.dataset.team = team.id;
  btn.innerHTML = `<span class="team-swatch" style="--pri:${team.primary};--sec:${team.secondary}"></span><span>${team.name}</span>`;
  teamGridEl.appendChild(btn);
});

// Populate all 24 Real F1 Circuits in Pre-Race Lobby
const circuitSelectEl = document.getElementById('select-circuit');
F1_CIRCUITS.forEach((c, idx) => {
  const opt = document.createElement('option');
  opt.value = c.id;
  opt.textContent = `${idx + 1}. ${c.country} — ${c.name}`;
  circuitSelectEl.appendChild(opt);
});
circuitSelectEl.value = 'monza';

const lapsSelectEl = document.getElementById('select-laps');

// Core Systems
const environment = new SunsetEnvironment(scene);
let selectedCircuitId = 'monza';
let totalLaps = 3;
let racingLineOn = true;
const track = new CircuitTrack(scene, selectedCircuitId);
const carModel = new CarModel(scene, selectedTeamId);
const carPhysics = new CarPhysics();
const cameraRig = new CameraRig(camera);
const sound = new SoundEngine();
const hud = new HUD();
hud.initMinimap(track.samples, track.circuit, totalLaps);
hud.updateCarPreviewBadge(selectedTeamId);
hud.setGfxLabel(gfxMode);
hud.runIntroSplash();

let previewSpinBoost = 0;
let knownLobbyIds = new Set();

let lastSampleIndex = -1;
let crashCooldown = 0;
let lastCountdownLit = 0;

function placeCarOnGrid(slot = 0) {
  const start = track.getStartTransform(slot);
  carPhysics.reset(start.x, start.z, start.heading, start.y);
  lastSampleIndex = start.sampleIndex;
  carModel.clearTracks();
}
placeCarOnGrid(0);

// Interactive 3D Car Preview drag-to-rotate on Entry Screen
let previewDragging = false;
let previewLastX = 0;
let previewManualYaw = 0;
const previewStage = document.getElementById('car-preview-stage');
previewStage.addEventListener('pointerdown', (e) => {
  previewDragging = true;
  previewLastX = e.clientX;
});
window.addEventListener('pointermove', (e) => {
  if (!previewDragging) return;
  const dx = e.clientX - previewLastX;
  previewLastX = e.clientX;
  previewManualYaw -= dx * 0.009;
});
window.addEventListener('pointerup', () => {
  previewDragging = false;
});

// Remote Multiplayer Cars
const remoteCars = new Map();
let playerName = `Driver-${Math.floor(100 + Math.random() * 899)}`;
const urlRoom = new URLSearchParams(window.location.search).get('room')?.toUpperCase() || '';
let currentRoom = urlRoom || 'SOLO';
let pendingConnectMode = null;

const nameInput = document.getElementById('input-name');
const roomInput = document.getElementById('input-room');
nameInput.value = playerName;
roomInput.value = urlRoom;

// App Phase: 'entry' | 'lobby' | 'countdown' | 'racing' | 'finished'
let phase = 'entry';
let isReady = false;
let lobbyPlayers = [];
let countdownTimer = 0;
let goHideTimer = 0;

// Race State
let currentLap = 1;
let raceTimeSec = 0;
let lapTimeSec = 0;
let checkpointMask = 0;
let lastProgress = 0;
let raceFinished = false;
let myFinishTime = null;

// Pure F1 Grip Input State
const input = {
  forward: false,
  backward: false,
  left: false,
  right: false
};

function applyCircuitChange(circuitId) {
  selectedCircuitId = circuitId;
  track.loadCircuit(circuitId);
  track.setRacingLineVisible(racingLineOn);
  hud.initMinimap(track.samples, track.circuit, totalLaps);
  if (phase === 'entry' || phase === 'lobby') {
    placeCarOnGrid(0);
    if (lobbyPlayers.length > 0) syncLobbyCarsOnGrid(lobbyPlayers);
  }
}

function syncLobbyCarsOnGrid(players) {
  // Show every joined player's 3D F1 car live on the starting grid right behind your car!
  let gridSlot = 1;
  const positioned = players.map((p) => {
    if (p.id === mp.playerId) return p;
    const spot = track.getStartTransform(gridSlot++);
    return {
      ...p,
      x: spot.x,
      y: spot.y,
      z: spot.z,
      heading: spot.heading,
      speed: 0,
      steer: 0,
      braking: false
    };
  });
  syncSnapshot(positioned);
}

function renderLobbyUI() {
  const list = mp.connected && lobbyPlayers.length > 0
    ? lobbyPlayers
    : [{ id: 'local', name: playerName, teamId: selectedTeamId, ready: isReady }];

  hud.updateLobby({
    roomCode: currentRoom,
    players: list,
    myId: mp.connected ? mp.playerId : 'local',
    hostId: mp.connected ? mp.hostId : 'local',
    isReady,
    isOnline: mp.connected,
    circuitId: selectedCircuitId,
    totalLaps
  });
}

function beginRaceCountdown(gridSlot = 0) {
  hud.showLoadingTransition(() => {
    placeCarOnGrid(gridSlot);

    currentLap = 1;
    raceTimeSec = 0;
    lapTimeSec = 0;
    checkpointMask = 0;
    lastProgress = 0;
    raceFinished = false;
    myFinishTime = null;
    lastCountdownLit = 0;

    phase = 'countdown';
    countdownTimer = 3.2;
    goHideTimer = 0;
    hud.showGame();
    hud.setCountdown(1, 'LIGHTS ON...');
  }, 2000);
}

// Multiplayer Client
const mp = new MultiplayerClient({
  onWelcome: (data) => {
    pendingConnectMode = null;
    hud.setJoinError('');
    lobbyPlayers = data.players || [];
    currentRoom = data.room;
    if (data.circuitId) applyCircuitChange(data.circuitId);
    if (data.totalLaps) totalLaps = data.totalLaps;

    const url = new URL(window.location.href);
    url.searchParams.set('room', currentRoom);
    window.history.replaceState({}, '', url);

    if (data.phase === 'racing') {
      hud.showLoadingTransition(() => {
        const slot = Math.max(0, lobbyPlayers.length - 1);
        placeCarOnGrid(slot);
        phase = 'racing';
        hud.showGame();
        hud.setCountdown(-1, '');
        syncSnapshot(lobbyPlayers);
      }, 2000);
    } else {
      knownLobbyIds = new Set(lobbyPlayers.map((p) => p.id));
      hud.showLoadingTransition(() => {
        phase = 'lobby';
        hud.showLobby();
        hud.drawCircuitPreview(track.samples, track.circuit, totalLaps);
        syncLobbyCarsOnGrid(lobbyPlayers);
        renderLobbyUI();
      }, 2000);
    }
  },
  onJoinError: (message) => {
    pendingConnectMode = null;
    hud.setJoinError(message);
  },
  onLobbyUpdate: (data) => {
    const incoming = data.players || [];
    // Detect newly joined players and show friendly live notification + chime
    for (const p of incoming) {
      if (p.id !== mp.playerId && !knownLobbyIds.has(p.id)) {
        sound.playJoinChime();
        hud.showLobbyToast(`${p.name} joined the lobby!`);
      }
    }
    knownLobbyIds = new Set(incoming.map((p) => p.id));

    lobbyPlayers = incoming;
    if (data.circuitId && data.circuitId !== selectedCircuitId) {
      applyCircuitChange(data.circuitId);
    }
    if (data.totalLaps) {
      totalLaps = data.totalLaps;
      hud.drawCircuitPreview(track.samples, track.circuit, totalLaps);
    }
    if (phase === 'lobby') {
      syncLobbyCarsOnGrid(lobbyPlayers);
      renderLobbyUI();
    }
  },
  onRaceStart: (data) => {
    lobbyPlayers = data.players || [];
    if (data.circuitId && data.circuitId !== selectedCircuitId) {
      applyCircuitChange(data.circuitId);
    }
    if (data.totalLaps) totalLaps = data.totalLaps;
    const myGrid = data.gridOrder?.find((g) => g.id === mp.playerId);
    const slot = myGrid ? myGrid.slot : 0;
    syncSnapshot(lobbyPlayers);
    beginRaceCountdown(slot);
  },
  onReturnLobby: (data) => {
    lobbyPlayers = data.players || [];
    isReady = false;
    hud.showLoadingTransition(() => {
      phase = 'lobby';
      hud.showLobby();
      renderLobbyUI();
    }, 2000);
  },
  onSnapshot: (players) => {
    lobbyPlayers = players;
    syncSnapshot(players);
    if (phase === 'finished') {
      hud.renderFinishList(players, mp.playerId || 'local');
    }
  },
  onLeave: (data) => {
    const entry = remoteCars.get(data.id);
    if (entry) {
      entry.model.dispose();
      remoteCars.delete(data.id);
    }
    if (data.players) lobbyPlayers = data.players;
    if (phase === 'lobby') {
      renderLobbyUI();
    } else if (phase === 'racing') {
      refreshLeaderboard(lobbyPlayers);
    } else if (phase === 'finished') {
      hud.renderFinishList(lobbyPlayers, mp.playerId || 'local');
    }
  },
  onStatusChange: (status, roomCode) => {
    hud.setNetStatus(status, roomCode);
    if (status === 'offline') {
      // If Create Lobby clicked while server is offline, gracefully enter Solo Lobby
      if (pendingConnectMode === 'create') {
        pendingConnectMode = null;
        currentRoom = 'SOLO';
        hud.showLoadingTransition(() => {
          phase = 'lobby';
          hud.showLobby();
          hud.drawCircuitPreview(track.samples, track.circuit, totalLaps);
          renderLobbyUI();
        }, 2000);
        return;
      }
      if (pendingConnectMode === 'join') {
        pendingConnectMode = null;
        hud.setJoinError('Unable to reach multiplayer server.');
        return;
      }
      for (const [, entry] of remoteCars.entries()) {
        entry.model.dispose();
      }
      remoteCars.clear();
      lobbyPlayers = [];
      if (phase === 'lobby') {
        renderLobbyUI();
      } else if (phase === 'racing') {
        refreshLeaderboard([]);
      }
    }
  }
});

function syncSnapshot(players) {
  const seen = new Set();
  for (const p of players) {
    if (p.id === mp.playerId) continue;
    seen.add(p.id);

    let entry = remoteCars.get(p.id);
    if (!entry) {
      const model = new CarModel(scene, p.teamId || 'mercedes', {
        isRemote: true,
        label: p.name
      });
      entry = {
        model,
        cur: { x: p.x, y: p.y || 0, z: p.z, heading: p.heading, speed: p.speed, steer: p.steer, braking: p.braking },
        target: { x: p.x, y: p.y || 0, z: p.z, heading: p.heading, speed: p.speed, steer: p.steer, braking: p.braking },
        teamId: p.teamId || 'mercedes'
      };
      remoteCars.set(p.id, entry);
    } else {
      entry.target.x = p.x;
      entry.target.y = p.y || 0;
      entry.target.z = p.z;
      entry.target.heading = p.heading;
      entry.target.speed = p.speed;
      entry.target.steer = p.steer;
      entry.target.braking = Boolean(p.braking);
      if (p.teamId && p.teamId !== entry.teamId) {
        entry.teamId = p.teamId;
        entry.model.setTeam(p.teamId);
      }
    }
  }

  for (const [id, entry] of remoteCars.entries()) {
    if (!seen.has(id)) {
      entry.model.dispose();
      remoteCars.delete(id);
    }
  }

  refreshLeaderboard(players);
}

function getLocalPlayerSnapshot(progress = 0) {
  return {
    id: mp.connected ? mp.playerId : 'local',
    name: playerName,
    teamId: selectedTeamId,
    lap: currentLap,
    progress,
    finished: raceFinished,
    finishTime: myFinishTime
  };
}

function refreshLeaderboard(remoteList, progress = 0) {
  const list = remoteList.length > 0 ? remoteList : [getLocalPlayerSnapshot(progress)];
  return hud.updateLeaderboard(list, mp.connected ? mp.playerId : 'local');
}

function resetToNearestTrack() {
  const info = track.getNearestTrackInfo(carPhysics.x, carPhysics.z, lastSampleIndex);
  const s = info.sample;
  carPhysics.x = s.x;
  carPhysics.y = s.y;
  carPhysics.z = s.z;
  carPhysics.heading = s.heading;
  carPhysics.vx = 0;
  carPhysics.vz = 0;
  carPhysics.angularVel = 0;
  carPhysics.steerAngle = 0;
  lastSampleIndex = info.sampleIndex;
}

function handleCrashImpact(contactX, contactY, contactZ, normalX, normalZ, impactSpeed) {
  if (crashCooldown > 0 || impactSpeed < 4.0) return;
  crashCooldown = 0.24;

  const intensity = Math.min(1.2, impactSpeed / 24);
  carModel.triggerCrash(contactX, contactY, contactZ, normalX, normalZ, intensity);
  cameraRig.triggerImpactShake(intensity);
  sound.playCrash(intensity);

  if (impactSpeed > 11) {
    hud.flashCrash();
  }
}

function resolveCarToCarCollisions() {
  for (const [, entry] of remoteCars.entries()) {
    const rx = entry.cur.x;
    const ry = entry.cur.y || 0;
    const rz = entry.cur.z;
    if (Math.abs((carPhysics.y || 0) - ry) > 2.2) continue;

    const dx = carPhysics.x - rx;
    const dz = carPhysics.z - rz;
    const dist = Math.hypot(dx, dz);
    const minDist = 2.6;
    if (dist > 0.001 && dist < minDist) {
      const nx = dx / dist;
      const nz = dz / dist;
      const overlap = minDist - dist;
      carPhysics.x += nx * overlap * 0.6;
      carPhysics.z += nz * overlap * 0.6;

      const relSpeed = Math.abs(carPhysics.vx * nx + carPhysics.vz * nz) + 6;
      carPhysics.vx += nx * 6.5;
      carPhysics.vz += nz * 6.5;
      carPhysics.vx *= 0.85;
      carPhysics.vz *= 0.85;

      handleCrashImpact(
        carPhysics.x - nx * 1.1,
        (carPhysics.y || 0) + 0.55,
        carPhysics.z - nz * 1.1,
        nx,
        nz,
        relSpeed
      );
    }
  }
}

async function copyInviteLink() {
  const url = new URL(window.location.href);
  url.searchParams.set('room', currentRoom);
  try {
    await navigator.clipboard.writeText(url.toString());
    hud.showToast(`Room ${currentRoom} link copied!`);
  } catch {
    hud.showToast(`Room Code: ${currentRoom}`);
  }
}

function toggleRacingLine() {
  racingLineOn = !racingLineOn;
  track.setRacingLineVisible(racingLineOn);
  hud.setLineIcon(racingLineOn);
}

// Keyboard listeners
const keyMap = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'backward',
  ArrowDown: 'backward',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right'
};

window.addEventListener('keydown', (e) => {
  if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'SELECT') return;

  const action = keyMap[e.code];
  if (action) {
    if (e.code.startsWith('Arrow')) e.preventDefault();
    input[action] = true;
  }

  if (e.code === 'KeyB') {
    sound.init();
    hud.setMusicIcon(sound.toggleMusic());
    return;
  }
  if (e.code === 'KeyM') {
    sound.init();
    hud.setAudioIcon(sound.toggleSfx());
    return;
  }

  if (phase !== 'racing' && phase !== 'countdown') return;

  if (e.code === 'KeyV') {
    cameraRig.cycleMode();
  } else if (e.code === 'KeyL') {
    toggleRacingLine();
  } else if (e.code === 'KeyR' && phase === 'racing') {
    resetToNearestTrack();
  }
});

window.addEventListener('keyup', (e) => {
  const action = keyMap[e.code];
  if (action) input[action] = false;
});

window.addEventListener('blur', () => {
  input.forward = false;
  input.backward = false;
  input.left = false;
  input.right = false;
});

// Team Picker (live 3D car preview updates instantly with smooth spin & tactile click!)
teamGridEl.querySelectorAll('.team-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.init();
    sound.playUiClick();
    teamGridEl.querySelectorAll('.team-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedTeamId = btn.dataset.team;
    carModel.setTeam(selectedTeamId);
    hud.updateCarPreviewBadge(selectedTeamId);
    previewSpinBoost = 2.4;
    mp.sendTeam(selectedTeamId);
  });
});

function cycleGfxPreset() {
  sound.init();
  sound.playUiClick();
  const order = ['balanced', 'high', 'perf'];
  const next = order[(order.indexOf(gfxMode) + 1) % order.length];
  applyGfxMode(next);
  if (phase === 'lobby') {
    hud.showLobbyToast(`Graphics set to ${next.toUpperCase()}`);
  } else {
    hud.showToast(`Graphics: ${next.toUpperCase()}`);
  }
}

document.getElementById('lobby-gfx-btn').addEventListener('click', cycleGfxPreset);
document.getElementById('btn-gfx').addEventListener('click', cycleGfxPreset);

// 1a. CREATE LOBBY (as Host with auto-generated room code)
document.getElementById('create-lobby-btn').addEventListener('click', () => {
  if (hud.isTransitioning) return;
  sound.init();
  sound.playUiClick();
  hud.setJoinError('');
  playerName = nameInput.value.trim() || playerName;
  isReady = false;
  pendingConnectMode = 'create';

  mp.connect({
    mode: 'create',
    name: playerName,
    room: '',
    teamId: selectedTeamId,
    circuitId: selectedCircuitId,
    totalLaps
  });
});

// 1b. JOIN LOBBY (by entering existing room code)
document.getElementById('join-lobby-btn').addEventListener('click', () => {
  if (hud.isTransitioning) return;
  sound.init();
  sound.playUiClick();
  const code = roomInput.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (!code) {
    hud.setJoinError('Please enter a Room Code to join.');
    return;
  }
  hud.setJoinError('');
  playerName = nameInput.value.trim() || playerName;
  roomInput.value = code;
  isReady = false;
  pendingConnectMode = 'join';

  mp.connect({
    mode: 'join',
    name: playerName,
    room: code,
    teamId: selectedTeamId,
    circuitId: selectedCircuitId,
    totalLaps
  });
});

// 2. Lobby Controls
circuitSelectEl.addEventListener('change', () => {
  sound.playUiClick();
  applyCircuitChange(circuitSelectEl.value);
  mp.sendRoomSettings({ circuitId: selectedCircuitId, totalLaps });
});

lapsSelectEl.addEventListener('change', () => {
  sound.playUiClick();
  totalLaps = Number(lapsSelectEl.value) || 3;
  hud.drawCircuitPreview(track.samples, track.circuit, totalLaps);
  mp.sendRoomSettings({ circuitId: selectedCircuitId, totalLaps });
});

document.getElementById('lobby-ready-btn').addEventListener('click', () => {
  sound.init();
  sound.playUiClick();
  isReady = !isReady;
  mp.sendReady(isReady, selectedTeamId);
  renderLobbyUI();
});

document.getElementById('lobby-start-btn').addEventListener('click', () => {
  sound.init();
  if (mp.connected) {
    const othersNotReady = lobbyPlayers.some((p) => p.id !== mp.hostId && !p.ready);
    if (othersNotReady) {
      hud.showToast('All other players must be READY first!');
      return;
    }
    mp.sendStartRace();
  } else {
    beginRaceCountdown(0);
  }
});

document.getElementById('lobby-invite-btn').addEventListener('click', copyInviteLink);

document.getElementById('lobby-leave-btn').addEventListener('click', () => {
  if (hud.isTransitioning) return;
  mp.disconnect();
  isReady = false;
  hud.showLoadingTransition(() => {
    phase = 'entry';
    hud.showEntry();
  }, 2000);
});

// 3. Finish Screen -> Return to Lobby (2-second loading screen)
document.getElementById('finish-lobby-btn').addEventListener('click', () => {
  if (hud.isTransitioning) return;
  if (mp.connected && mp.playerId === mp.hostId) {
    mp.sendReturnLobby();
    return;
  }
  isReady = false;
  hud.showLoadingTransition(() => {
    phase = 'lobby';
    hud.showLobby();
    renderLobbyUI();
  }, 2000);
});

// 4. In-Game HUD Buttons
document.getElementById('btn-invite').addEventListener('click', copyInviteLink);
document.getElementById('btn-line').addEventListener('click', toggleRacingLine);
document.getElementById('btn-music').addEventListener('click', () => {
  sound.init();
  hud.setMusicIcon(sound.toggleMusic());
});
document.getElementById('btn-audio').addEventListener('click', () => {
  sound.init();
  hud.setAudioIcon(sound.toggleSfx());
});
document.getElementById('btn-camera').addEventListener('click', () => cameraRig.cycleMode());
document.getElementById('btn-reset').addEventListener('click', () => resetToNearestTrack());
document.getElementById('btn-menu').addEventListener('click', () => {
  if (hud.isTransitioning) return;
  hud.showLoadingTransition(() => {
    phase = 'lobby';
    hud.showLobby();
    renderLobbyUI();
  }, 2000);
});

// Touch Controls
function bindTouchButton(id, field) {
  const el = document.getElementById(id);
  if (!el) return;
  const start = (e) => {
    e.preventDefault();
    input[field] = true;
  };
  const end = (e) => {
    e.preventDefault();
    input[field] = false;
  };
  el.addEventListener('pointerdown', start);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointerleave', end);
  el.addEventListener('pointercancel', end);
}

bindTouchButton('touch-left', 'left');
bindTouchButton('touch-right', 'right');
bindTouchButton('touch-gas', 'forward');
bindTouchButton('touch-brake', 'backward');

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  motionBlur.setSize(window.innerWidth, window.innerHeight);
});

// Lap & Finish Logic
function updateLapProgress(progress, dt) {
  raceTimeSec += dt;
  lapTimeSec += dt;

  if (progress > 0.2 && progress < 0.4) checkpointMask |= 1;
  if (progress > 0.45 && progress < 0.65) checkpointMask |= 2;
  if (progress > 0.7 && progress < 0.9) checkpointMask |= 4;

  if (lastProgress > 0.85 && progress < 0.15 && checkpointMask === 7) {
    const finishedLapTime = hud.formatTime(lapTimeSec);
    lapTimeSec = 0;
    checkpointMask = 0;

    if (currentLap >= totalLaps) {
      raceFinished = true;
      myFinishTime = raceTimeSec;
      phase = 'finished';

      mp.sendState({
        x: carPhysics.x,
        y: carPhysics.y,
        z: carPhysics.z,
        heading: carPhysics.heading,
        speed: 0,
        steer: 0,
        braking: true,
        lap: totalLaps,
        progress: 1,
        finished: true,
        finishTime: myFinishTime,
        teamId: selectedTeamId
      });

      const list = mp.connected && lobbyPlayers.length > 0
        ? lobbyPlayers.map((p) => (p.id === mp.playerId ? getLocalPlayerSnapshot(1) : p))
        : [getLocalPlayerSnapshot(1)];

      const sorted = refreshLeaderboard(list, 1);
      const myPos = Math.max(1, sorted.findIndex((p) => p.id === (mp.connected ? mp.playerId : 'local')) + 1);
      const myTeam = getTeamById(selectedTeamId);

      // Play Win fanfare (P1) or Defeat tone (P2+) + trigger celebration animation!
      if (myPos === 1) {
        sound.playWinFanfare();
      } else {
        sound.playLoseTone();
      }

      track.updateRacingLineForSpeed(0, lastSampleIndex, true);
      hud.showFinish({
        position: myPos,
        circuitName: `${track.circuit.country} — ${track.circuit.name}`,
        players: list,
        myId: mp.connected ? mp.playerId : 'local',
        teamColor: myTeam.primary
      });
    } else {
      currentLap++;
      hud.showToast(`LAP ${currentLap}/${totalLaps} • ${finishedLapTime}`);
      sound.playTone(740, 0.22);
    }
  }
  lastProgress = progress;
}

function updateRemoteCars(dt) {
  const lerpFactor = Math.min(1, dt * 12);
  for (const [, entry] of remoteCars.entries()) {
    entry.cur.x += (entry.target.x - entry.cur.x) * lerpFactor;
    entry.cur.y += (entry.target.y - entry.cur.y) * lerpFactor;
    entry.cur.z += (entry.target.z - entry.cur.z) * lerpFactor;

    let hDiff = entry.target.heading - entry.cur.heading;
    while (hDiff > Math.PI) hDiff -= Math.PI * 2;
    while (hDiff < -Math.PI) hDiff += Math.PI * 2;
    entry.cur.heading += hDiff * lerpFactor;

    entry.cur.speed = entry.target.speed;
    entry.cur.steer = entry.target.steer;
    entry.cur.braking = entry.target.braking;

    entry.model.updateVisuals(entry.cur, dt);
  }
}

// Real-Time Simulation Step (runs in BOTH foreground & background tabs!)
let soloLbTimer = 0;

function onSimulationTick(dt) {
  if (crashCooldown > 0) crashCooldown -= dt;

  let trackInfo = track.getNearestTrackInfo(carPhysics.x, carPhysics.z, lastSampleIndex);
  lastSampleIndex = trackInfo.sampleIndex;

  let tireScrub = 0;

  if (phase === 'countdown') {
    countdownTimer -= dt;
    const elapsed = 3.2 - countdownTimer;
    if (countdownTimer > 0) {
      const lit = Math.min(5, Math.max(1, Math.ceil((elapsed / 2.6) * 5)));
      if (lit !== lastCountdownLit) {
        lastCountdownLit = lit;
        sound.playTone(440, 0.14); // Authentic F1 red-light beep!
      }
      hud.setCountdown(lit, `LIGHTS OUT IN ${Math.ceil(countdownTimer)}`, false);
    } else {
      phase = 'racing';
      goHideTimer = 0.85;
      hud.setCountdown(5, 'LIGHTS OUT — GO!', true);
      sound.playTone(880, 0.28);
    }
    cameraRig.update(carPhysics, dt, { onKerb: false });
  } else if (phase === 'racing') {
    if (goHideTimer > 0) {
      goHideTimer -= dt;
      if (goHideTimer <= 0) hud.setCountdown(-1, '');
    }

    carPhysics.update(input, trackInfo.onRoad, dt);

    trackInfo = track.getNearestTrackInfo(carPhysics.x, carPhysics.z, lastSampleIndex);
    lastSampleIndex = trackInfo.sampleIndex;

    const wallHit = track.resolveWallCollision(carPhysics, trackInfo);
    if (wallHit) {
      handleCrashImpact(
        wallHit.contactX,
        wallHit.contactY,
        wallHit.contactZ,
        wallHit.normalX,
        wallHit.normalZ,
        wallHit.impactSpeed
      );
    }

    resolveCarToCarCollisions();

    // Compute realistic tire scrub (heavy braking lockup or high-G corner load)
    const brakeScrub = carPhysics.braking && carPhysics.speed > 18 ? Math.min(1, carPhysics.speed / 55) : 0;
    const cornerScrub = Math.abs(carPhysics.steerAngle) > 0.65 && carPhysics.speed > 34
      ? Math.min(0.8, (carPhysics.speed - 32) / 45)
      : 0;
    tireScrub = Math.max(brakeScrub, cornerScrub);

    updateLapProgress(trackInfo.progress, dt);
    cameraRig.update(carPhysics, dt, { onKerb: trackInfo.onKerb });

    mp.sendState({
      x: carPhysics.x,
      y: carPhysics.y,
      z: carPhysics.z,
      heading: carPhysics.heading,
      speed: carPhysics.speed,
      steer: carPhysics.steerAngle,
      braking: carPhysics.braking,
      lap: currentLap,
      progress: trackInfo.progress,
      finished: raceFinished,
      finishTime: myFinishTime,
      teamId: selectedTeamId
    });

    if (!mp.connected) {
      soloLbTimer += dt;
      if (soloLbTimer > 0.4) {
        soloLbTimer = 0;
        refreshLeaderboard([], trackInfo.progress);
      }
    }
  } else {
    // Smooth showcase spin boost when switching F1 teams in Lobby!
    if (previewSpinBoost > 0.01) {
      cameraRig.menuAngle += previewSpinBoost * dt;
      previewSpinBoost *= Math.exp(-3.8 * dt);
    }
    cameraRig.updateMenuOrbit(carPhysics, dt, previewManualYaw, phase === 'lobby');
  }

  carModel.updateVisuals(carPhysics, dt, { onRoad: trackInfo.onRoad, tireScrub });
  updateRemoteCars(dt);
  environment.update(carPhysics);
  sound.update(carPhysics, phase === 'racing', { onKerb: trackInfo.onKerb, tireScrub });

  // Personal F1 Racing Line: visible ONLY ahead of local player, vanishes behind car!
  const hideLine = phase !== 'racing' && phase !== 'countdown';
  track.updateRacingLineForSpeed(carPhysics.speed, lastSampleIndex, hideLine);
}

let lastHudDraw = 0;

function onRenderFrame() {
  const speedKmh = carPhysics.speed * 3.6;

  if (phase === 'racing' || phase === 'countdown') {
    // Throttle DOM + 2D Minimap redraws to 20 Hz for smooth 60 FPS WebGL rendering
    const now = performance.now();
    if (now - lastHudDraw >= 50) {
      lastHudDraw = now;
      const myTeam = getTeamById(selectedTeamId);
      hud.update({
        speedKmh,
        forwardSpeed: carPhysics.forwardSpeed,
        throttleOn: input.forward,
        brakeOn: input.backward,
        lap: currentLap,
        totalLaps,
        raceTimeSec,
        lapTimeSec
      });
      hud.drawMinimap(carPhysics, myTeam.primary, remoteCars);
    }
  }

  motionBlur.render(scene, camera, speedKmh, phase === 'racing');
}

// Launch real-time foreground + background loop
const loop = new BackgroundLoop(onSimulationTick, onRenderFrame);
loop.start();
