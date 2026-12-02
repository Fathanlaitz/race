import * as THREE from 'three';
import { F1_TEAMS, getTeamById } from './data/f1Teams.js';
import { F1_CIRCUITS, getCircuitById } from './data/f1Circuits.js';
import { SunsetEnvironment } from './world/SunsetEnvironment.js';
import { CircuitTrack } from './world/CircuitTrack.js';
import { CarModel } from './car/CarModel.js';
import { CarPhysics } from './car/CarPhysics.js';
import { CameraRig } from './game/CameraRig.js';
import { BackgroundLoop } from './game/BackgroundLoop.js';
import { SpeedMotionBlur } from './fx/SpeedMotionBlur.js';
import { SpeedWindOverlay } from './fx/SpeedWindOverlay.js';
import { SoundEngine } from './audio/SoundEngine.js';
import { HUD } from './ui/HUD.js';
import { MultiplayerClient } from './net/MultiplayerClient.js';

// Scene & Shadow-Enabled Renderer
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.35, 1900);
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
  stencil: false
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.0));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
container.appendChild(renderer.domElement);

const motionBlur = new SpeedMotionBlur(renderer);
const speedWind = new SpeedWindOverlay(document.getElementById('speed-wind-canvas'));

// Graphics Preset: 'perf' (ultra light) | 'balanced' (120+ FPS crisp native MSAA default) | 'high' (max detail)
let gfxMode = 'balanced';
function applyGfxMode(mode) {
  gfxMode = mode;
  if (mode === 'perf') {
    renderer.setPixelRatio(0.85);
    renderer.shadowMap.enabled = false;
    environment.setShadowQuality('perf');
    motionBlur.setEnabled(false);
  } else if (mode === 'high') {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    environment.setShadowQuality('high');
    motionBlur.setEnabled(true);
  } else {
    // 'balanced': 1:1 native hardware-MSAA rendering + 512 tight shadow -> silky 120+ FPS!
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.0));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    environment.setShadowQuality('balanced');
    motionBlur.setEnabled(false);
  }
  renderer.setSize(window.innerWidth, window.innerHeight);
  motionBlur.setSize(window.innerWidth, window.innerHeight);
  hud.setGfxLabel(mode);
}

// Populate 10 Real F1 Teams inside Pre-Race Lobby
let selectedTeamId = 'ferrari';
const teamGridEl = document.getElementById('team-grid');
F1_TEAMS.forEach((team) => {
  const btn = document.createElement('button');
  btn.className = `team-btn${team.id === selectedTeamId ? ' active' : ''}`;
  btn.dataset.team = team.id;
  btn.innerHTML = `<span class="team-swatch" style="--pri:${team.primary};--sec:${team.secondary}"></span><span>${team.name}</span>`;
  teamGridEl.appendChild(btn);
});

const lapsSelectEl = document.getElementById('select-laps');

// Core Systems
const environment = new SunsetEnvironment(scene);
let selectedCircuitId = 'monza';
let totalLaps = 3;
let racingLineOn = true;
const track = new CircuitTrack(scene, selectedCircuitId);
let circuitBounds = track.getCircuitBounds();
const carModel = new CarModel(scene, selectedTeamId);
const carPhysics = new CarPhysics();
const cameraRig = new CameraRig(camera);
const sound = new SoundEngine();
const hud = new HUD();
hud.initMinimap(track.samples);
hud.updateCarPreviewBadge(selectedTeamId);
hud.setGfxLabel(gfxMode);
hud.runIntroSplash();

let previewSpinPulse = 0;
let knownLobbyIds = new Set();

let lastSampleIndex = -1;
let crashCooldown = 0;
let lastCountdownLit = 0;

function placeCarOnGrid(slot = 0) {
  const start = track.getStartTransform(slot);
  carPhysics.reset(start.x, start.z, start.heading, start.y);
  lastSampleIndex = start.sampleIndex;
  carModel.clearTracks();
  const info = track.getNearestTrackInfo(carPhysics.x, carPhysics.z, lastSampleIndex);
  lastProgress = info.progress;
}

// Interactive 3D Car Preview drag-to-rotate in Lobby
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

// App Phase: 'entry' | 'lobby' | 'voting' | 'vote_reveal' | 'countdown' | 'racing' | 'finished'
let phase = 'entry';
let isReady = false;
let lobbyPlayers = [];
let countdownTimer = 0;
let goHideTimer = 0;

// 15-Second Tekken/Naruto Real-Time Circuit Voting State
let currentVotes = {};
let voteTimeLeft = 15;
let lastVoteBeepSec = -1;
let soloVoteActive = false;
let soloVoteEndTime = 0;
let voteRevealTimer = null;

// Race State
let currentLap = 1;
let raceTimeSec = 0;
let lapTimeSec = 0;
let bestLapTimeSec = null;
let checkpointMask = 0;
let lastProgress = 0;
let raceFinished = false;
let myFinishTime = null;
let wrongWayTimer = 0;

placeCarOnGrid(0);

// F1 Input State (WASD/Arrows + Shift Nitro + Space Handbrake)
const input = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  nitro: false,
  handbrake: false
};

function getMyId() {
  return mp.connected ? mp.playerId : 'local';
}

function getActivePlayersList() {
  return mp.connected && lobbyPlayers.length > 0
    ? lobbyPlayers
    : [{ id: 'local', name: playerName, teamId: selectedTeamId, ready: isReady }];
}

function setAerialViewMode(active) {
  environment.setAerialPreview(active);
  if (active) {
    camera.near = 6.0;
    camera.far = 20000;
  } else {
    camera.near = 0.35;
    camera.far = 1900;
  }
  camera.updateProjectionMatrix();

  carModel.root.visible = !active;
  for (const [, entry] of remoteCars.entries()) {
    entry.model.root.visible = !active;
  }
  if (active) {
    track.updateRacingLineForSpeed(0, 0, true);
  }
}

let voteRouletteTimers = [];
function clearVoteRevealTimer() {
  if (voteRevealTimer) {
    clearTimeout(voteRevealTimer);
    voteRevealTimer = null;
  }
  for (const id of voteRouletteTimers) clearTimeout(id);
  voteRouletteTimers = [];
}

function previewVoteCircuit(circuitId) {
  track.loadCircuit(circuitId);
  circuitBounds = track.getCircuitBounds();
  track.setRacingLineVisible(racingLineOn);
  track.updateRacingLineForSpeed(0, 0, true);
  hud.updateVotePreviewInfo(track.circuit, totalLaps);
}

function applyCircuitChange(circuitId) {
  selectedCircuitId = circuitId;
  track.loadCircuit(circuitId);
  circuitBounds = track.getCircuitBounds();
  track.setRacingLineVisible(racingLineOn);
  hud.initMinimap(track.samples);
  if (phase === 'entry' || phase === 'lobby') {
    placeCarOnGrid(0);
    if (lobbyPlayers.length > 0) syncLobbyCarsOnGrid(lobbyPlayers);
  }
}

function syncLobbyCarsOnGrid(players) {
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
  const list = getActivePlayersList();
  hud.updateLobby({
    roomCode: currentRoom,
    players: list,
    myId: getMyId(),
    hostId: mp.connected ? mp.hostId : 'local',
    isReady,
    isOnline: mp.connected,
    totalLaps,
    onKick: (targetId, targetName) => {
      sound.init();
      sound.playUiClick();
      mp.kickPlayer(targetId);
      hud.showLobbyToast(`${targetName} was kicked from the lobby.`);
    }
  });
}

// Monotonic continuous raceProgress so Leaderboard is 100% accurate from Grid to Finish!
function computeRaceProgress(progress) {
  if (raceFinished) return totalLaps + 1;
  const preLine = checkpointMask === 0 && progress > 0.85;
  const lapProg = preLine ? (progress - 1) : progress;
  return (currentLap - 1) + lapProg;
}

function enterVotingScreen(initialVotes = {}, initialTime = 15) {
  clearVoteRevealTimer();
  phase = 'voting';
  currentVotes = { ...initialVotes };
  voteTimeLeft = initialTime;
  lastVoteBeepSec = -1;

  setAerialViewMode(true);
  previewVoteCircuit(selectedCircuitId);
  hud.showVoting();
  hud.updateVoteState({
    votes: currentVotes,
    players: getActivePlayersList(),
    myId: getMyId(),
    timeLeft: voteTimeLeft
  });
  sound.playJoinChime();
}

function handleVoteWinnerAndStart(
  winnerCircuitId,
  gridSlot = 0,
  playersFromHost = null,
  { isTie = false, tieReason = 'VOTE TIED • RANDOM PICK', tieCandidates = [], lightsHoldSec = null } = {}
) {
  clearVoteRevealTimer();
  soloVoteActive = false;
  phase = 'vote_reveal';
  selectedCircuitId = winnerCircuitId;
  setAerialViewMode(true);

  const lockAndLaunch = (badgeText, subText) => {
    previewVoteCircuit(winnerCircuitId);
    hud.initMinimap(track.samples);
    hud.showVoteWinner(`${track.circuit.country} — ${track.circuit.name}`, {
      badgeText,
      subText,
      winnerId: winnerCircuitId
    });
    sound.playRouletteWin();

    voteRevealTimer = setTimeout(() => {
      voteRevealTimer = null;
      if (playersFromHost) {
        syncSnapshot(playersFromHost);
      }
      beginRaceCountdown(gridSlot, lightsHoldSec);
    }, 1450);
  };

  // Dramatic decelerating random roulette animation whenever votes are TIED (or nobody voted)!
  const pool = tieCandidates.length >= 2 ? tieCandidates : [];
  if (isTie && pool.length >= 2) {
    const winIdx = Math.max(0, pool.indexOf(winnerCircuitId));
    const totalSteps = 18;
    // Build step sequence that cycles across all tied candidates and ALWAYS lands cleanly on winnerCircuitId!
    const sequence = [];
    for (let s = 0; s < totalSteps - 1; s++) {
      sequence.push(pool[(winIdx + s + 1) % pool.length]);
    }
    if (sequence[sequence.length - 1] === winnerCircuitId) {
      sequence[sequence.length - 1] = pool[(winIdx + 1) % pool.length];
    }
    sequence.push(winnerCircuitId);

    // Accelerating -> dramatically decelerating delays (~2.8s total)
    const delays = [
      70, 70, 75, 80, 85, 90, 100, 110, 125,
      140, 160, 185, 215, 250, 295, 350, 420, 480
    ];

    let elapsed = 0;
    sequence.forEach((cid, stepIdx) => {
      const t = setTimeout(() => {
        const c = getCircuitById(cid);
        const progress = stepIdx / (totalSteps - 1);
        hud.setVoteRouletteFrame({
          candidates: pool,
          activeId: cid,
          badgeText: tieReason || 'VOTE TIED • RANDOM PICK',
          titleText: `${c.country} — ${c.name}`,
          subText: `RANDOMIZING TIED MAPS (${pool.length} CANDIDATES)...`
        });
        hud.updateVotePreviewInfo(c, totalLaps);
        sound.playRouletteTick(progress);

        // Update live 3D map preview on the final 4 slow steps for extra drama without frame drops!
        if (stepIdx >= totalSteps - 4) {
          previewVoteCircuit(cid);
        }

        if (stepIdx === totalSteps - 1) {
          const finT = setTimeout(() => {
            lockAndLaunch('★ RANDOM WINNER ★', 'SELECTED FROM TIED VOTE • STARTING RACE!');
          }, 260);
          voteRouletteTimers.push(finT);
        }
      }, elapsed);
      voteRouletteTimers.push(t);
      elapsed += delays[stepIdx] || 180;
    });
    return;
  }

  // Clear single winner -> immediate crisp reveal!
  lockAndLaunch('CIRCUIT LOCKED', 'PREPARING STARTING GRID...');
}

let countdownTotalSec = 7.5;
const START_LIGHT_STEP_SEC = 1.05; // Slower authentic F1 red-light sequence (~1.05s per light)

function beginRaceCountdown(gridSlot = 0, lightsHoldSec = null) {
  hud.showLoadingTransition(() => {
    setAerialViewMode(false);
    track.loadCircuit(selectedCircuitId);
    circuitBounds = track.getCircuitBounds();
    track.setRacingLineVisible(racingLineOn);
    hud.initMinimap(track.samples);

    currentLap = 1;
    raceTimeSec = 0;
    lapTimeSec = 0;
    bestLapTimeSec = null;
    checkpointMask = 0;
    raceFinished = false;
    myFinishTime = null;
    lastCountdownLit = 0;
    wrongWayTimer = 0;
    hud.setWrongWay(false);

    placeCarOnGrid(gridSlot);

    // Sync exact grid position & negative pre-start raceProgress immediately so P1/P2/P3 matches the grid
    const gridInfo = track.getNearestTrackInfo(carPhysics.x, carPhysics.z, lastSampleIndex);
    const initRaceProg = computeRaceProgress(gridInfo.progress);
    mp.sendState({
      x: carPhysics.x,
      y: carPhysics.y,
      z: carPhysics.z,
      heading: carPhysics.heading,
      speed: 0,
      steer: 0,
      braking: false,
      lap: 1,
      progress: gridInfo.progress,
      raceProgress: initRaceProg,
      finished: false,
      finishTime: null,
      teamId: selectedTeamId
    });

    // Long, unpredictable F1 hold (2.4s..5.0s) after all 5 red lights turn on to test driver reflexes!
    const holdSec = lightsHoldSec != null
      ? Math.max(1.8, Math.min(6.0, Number(lightsHoldSec)))
      : (2.4 + Math.random() * 2.6);
    countdownTotalSec = START_LIGHT_STEP_SEC * 4 + holdSec;
    countdownTimer = countdownTotalSec;
    phase = 'countdown';
    goHideTimer = 0;
    hud.showGame();
    hud.setCountdown(1, 'GET READY...');
    refreshLeaderboard(lobbyPlayers, gridInfo.progress);
  }, 2000);
}

// Initialize Tekken/Naruto-style 24-Circuit Voting Grid with Live 3D Rotating Preview
hud.initVoteGrid(
  (circuitId) => {
    if (phase !== 'voting') return;
    previewVoteCircuit(circuitId);
  },
  (circuitId) => {
    if (phase !== 'voting') return;
    sound.init();
    sound.playUiClick();
    previewVoteCircuit(circuitId);

    if (mp.connected) {
      mp.sendVote(circuitId);
    } else {
      currentVotes.local = circuitId;
      hud.updateVoteState({
        votes: currentVotes,
        players: getActivePlayersList(),
        myId: 'local',
        timeLeft: voteTimeLeft
      });
    }
  }
);

function clearRemoteCars() {
  for (const [, entry] of remoteCars.entries()) {
    entry.model.dispose();
  }
  remoteCars.clear();
}

// Multiplayer Client (Serverless WebRTC P2P via PeerJS)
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

    knownLobbyIds = new Set(lobbyPlayers.map((p) => p.id));
    hud.showLoadingTransition(() => {
      setAerialViewMode(false);
      previewManualYaw = 0;
      phase = 'lobby';
      hud.showLobby();
      placeCarOnGrid(0);
      syncLobbyCarsOnGrid(lobbyPlayers);
      renderLobbyUI();
    }, 2000);
  },
  onJoinError: (message) => {
    pendingConnectMode = null;
    hud.setJoinError(message);
  },
  onKicked: (message) => {
    clearVoteRevealTimer();
    soloVoteActive = false;
    setAerialViewMode(false);
    clearRemoteCars();
    lobbyPlayers = [];
    isReady = false;
    previewManualYaw = 0;
    phase = 'entry';
    hud.showEntry();
    hud.setJoinError(message || 'You were kicked from the lobby by the Host.');
    sound.playLoseTone();
  },
  onLobbyUpdate: (data) => {
    const incoming = data.players || [];
    for (const p of incoming) {
      if (p.id !== mp.playerId && !knownLobbyIds.has(p.id)) {
        sound.playJoinChime();
        hud.showLobbyToast(`${p.name} joined the lobby!`);
      }
    }
    knownLobbyIds = new Set(incoming.map((p) => p.id));

    lobbyPlayers = incoming;
    if (data.circuitId && data.circuitId !== selectedCircuitId && phase === 'lobby') {
      applyCircuitChange(data.circuitId);
    }
    if (data.totalLaps) {
      totalLaps = data.totalLaps;
    }
    if (phase === 'lobby') {
      syncLobbyCarsOnGrid(lobbyPlayers);
      renderLobbyUI();
    }
  },
  onVoteStart: (data) => {
    lobbyPlayers = data.players || lobbyPlayers;
    if (data.totalLaps) totalLaps = data.totalLaps;
    enterVotingScreen(data.votes || {}, data.timeLeft ?? 15);
  },
  onVoteUpdate: (data) => {
    if (phase !== 'voting') return;
    currentVotes = data.votes || {};
    voteTimeLeft = data.timeLeft ?? voteTimeLeft;
    hud.updateVoteState({
      votes: currentVotes,
      players: getActivePlayersList(),
      myId: getMyId(),
      timeLeft: voteTimeLeft
    });
    if (voteTimeLeft <= 5 && voteTimeLeft >= 1 && voteTimeLeft !== lastVoteBeepSec) {
      lastVoteBeepSec = voteTimeLeft;
      sound.playTone(540, 0.08);
    }
  },
  onRaceStart: (data) => {
    lobbyPlayers = data.players || [];
    netClockOffset = null;
    if (data.totalLaps) totalLaps = data.totalLaps;
    const winnerId = data.winnerCircuitId || data.circuitId || selectedCircuitId;
    const myGrid = data.gridOrder?.find((g) => g.id === mp.playerId);
    const slot = myGrid ? myGrid.slot : 0;
    handleVoteWinnerAndStart(winnerId, slot, lobbyPlayers, {
      isTie: Boolean(data.isTie),
      tieReason: data.tieReason || 'VOTE TIED • RANDOM PICK',
      tieCandidates: data.tieCandidates || [],
      lightsHoldSec: data.lightsHoldSec ?? null
    });
  },
  onReturnLobby: (data) => {
    clearVoteRevealTimer();
    soloVoteActive = false;
    lobbyPlayers = data.players || [];
    isReady = false;
    hud.showLoadingTransition(() => {
      setAerialViewMode(false);
      previewManualYaw = 0;
      phase = 'lobby';
      hud.showLobby();
      placeCarOnGrid(0);
      syncLobbyCarsOnGrid(lobbyPlayers);
      renderLobbyUI();
    }, 2000);
  },
  onSnapshot: (players, hostTimeSec = null) => {
    lobbyPlayers = players;
    syncSnapshot(players, hostTimeSec);
    if (phase === 'finished') {
      const merged = mergeLocalIntoStandings(players, 1);
      hud.renderFinishList(merged, getMyId());
    }
  },
  onLeave: (data) => {
    const entry = remoteCars.get(data.id);
    if (entry) {
      entry.model.dispose();
      remoteCars.delete(data.id);
    }
    if (data.players) lobbyPlayers = data.players;
    knownLobbyIds = new Set(lobbyPlayers.map((p) => p.id));

    if (phase === 'lobby') {
      syncLobbyCarsOnGrid(lobbyPlayers);
      renderLobbyUI();
    } else if (phase === 'voting') {
      delete currentVotes[data.id];
      hud.updateVoteState({
        votes: currentVotes,
        players: getActivePlayersList(),
        myId: getMyId(),
        timeLeft: voteTimeLeft
      });
    } else if (phase === 'racing' || phase === 'countdown') {
      refreshLeaderboard(lobbyPlayers, lastProgress);
    } else if (phase === 'finished') {
      hud.renderFinishList(mergeLocalIntoStandings(lobbyPlayers, 1), getMyId());
    }
  },
  onStatusChange: (status, roomCode) => {
    hud.setNetStatus(status, roomCode);
    if (status === 'offline') {
      if (pendingConnectMode === 'create') {
        pendingConnectMode = null;
        currentRoom = 'SOLO';
        hud.showLoadingTransition(() => {
          setAerialViewMode(false);
          previewManualYaw = 0;
          phase = 'lobby';
          hud.showLobby();
          placeCarOnGrid(0);
          renderLobbyUI();
        }, 2000);
        return;
      }
      if (pendingConnectMode === 'join') {
        pendingConnectMode = null;
        hud.setJoinError('Unable to reach lobby. Check the Room Code or your connection.');
        return;
      }

      clearRemoteCars();
      lobbyPlayers = [];
      netClockOffset = null;

      if (phase === 'voting' || phase === 'vote_reveal') {
        clearVoteRevealTimer();
        soloVoteActive = false;
        setAerialViewMode(false);
        phase = 'entry';
        hud.showEntry();
        hud.setJoinError('Host disconnected from the lobby.');
      } else if (phase === 'lobby') {
        renderLobbyUI();
      } else if (phase === 'racing' || phase === 'countdown') {
        refreshLeaderboard([], lastProgress);
      }
    }
  }
});

// Smoothed clock offset (localNowSec - hostTimeSec) for jitter-free 85ms Hermite interpolation
let netClockOffset = null;
const INTERP_DELAY_SEC = 0.085;

function syncSnapshot(players, hostTimeSec = null) {
  const nowSec = performance.now() * 0.001;
  let snapT = nowSec;
  if (hostTimeSec != null) {
    const sampleOffset = nowSec - hostTimeSec;
    if (netClockOffset == null || Math.abs(sampleOffset - netClockOffset) > 0.6) {
      netClockOffset = sampleOffset;
    } else {
      netClockOffset += (sampleOffset - netClockOffset) * 0.05;
    }
    snapT = hostTimeSec;
  } else if (netClockOffset != null) {
    snapT = nowSec - netClockOffset;
  }

  const seen = new Set();
  for (const p of players) {
    if (p.id === mp.playerId) continue;
    seen.add(p.id);

    const pvx = p.vx != null ? p.vx : Math.sin(p.heading || 0) * (p.speed || 0);
    const pvz = p.vz != null ? p.vz : -Math.cos(p.heading || 0) * (p.speed || 0);
    const sample = {
      t: snapT,
      x: p.x || 0,
      y: p.y || 0,
      z: p.z || 0,
      vx: pvx,
      vz: pvz,
      heading: p.heading || 0,
      angularVel: p.angularVel || 0,
      speed: p.speed || 0,
      steer: p.steer || 0,
      braking: Boolean(p.braking),
      nitroActive: Boolean(p.nitroActive),
      finished: Boolean(p.finished)
    };

    let entry = remoteCars.get(p.id);
    if (!entry) {
      const model = new CarModel(scene, p.teamId || 'mercedes', {
        isRemote: true,
        label: p.name
      });
      model.root.visible = phase !== 'voting' && phase !== 'vote_reveal';
      entry = {
        model,
        cur: { ...sample },
        buffer: [sample],
        teamId: p.teamId || 'mercedes'
      };
      remoteCars.set(p.id, entry);
    } else {
      const buf = entry.buffer;
      const last = buf[buf.length - 1];
      // Push snapshot if timestamp advanced (or replace in lobby/grid)
      if (!last || snapT > last.t + 0.001 || phase !== 'racing') {
        if (phase !== 'racing') {
          buf.length = 0;
        }
        buf.push(sample);
        if (buf.length > 12) buf.shift();
      } else {
        buf[buf.length - 1] = sample;
      }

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

  if (phase === 'countdown' || phase === 'finished') {
    refreshLeaderboard(players, lastProgress);
  }
}

function getLocalPlayerSnapshot(progress = lastProgress) {
  return {
    id: getMyId(),
    name: playerName,
    teamId: selectedTeamId,
    lap: currentLap,
    progress,
    raceProgress: computeRaceProgress(progress),
    finished: raceFinished,
    finishTime: myFinishTime
  };
}

function mergeLocalIntoStandings(remoteList, progress = lastProgress) {
  const localSnap = getLocalPlayerSnapshot(progress);
  if (!remoteList || remoteList.length === 0) return [localSnap];
  const myId = getMyId();
  let found = false;
  const merged = remoteList.map((p) => {
    if (p.id === myId) {
      found = true;
      return { ...p, ...localSnap };
    }
    return p;
  });
  if (!found) merged.push(localSnap);
  return merged;
}

function refreshLeaderboard(remoteList, progress = lastProgress) {
  const list = mergeLocalIntoStandings(remoteList, progress);
  return hud.updateLeaderboard(list, getMyId());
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
  wrongWayTimer = 0;
  hud.setWrongWay(false);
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
    // Finished cars on their cooldown lap are ghosted so they NEVER block racing drivers at the finish line!
    if (entry.cur.finished) continue;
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
    if (phase === 'lobby') hud.showLobbyToast(`Room ${currentRoom} link copied!`);
    else hud.showToast(`Room ${currentRoom} link copied!`);
  } catch {
    if (phase === 'lobby') hud.showLobbyToast(`Room Code: ${currentRoom}`);
    else hud.showToast(`Room Code: ${currentRoom}`);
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
  ArrowRight: 'right',
  ShiftLeft: 'nitro',
  ShiftRight: 'nitro',
  Space: 'handbrake'
};

window.addEventListener('keydown', (e) => {
  if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'SELECT') return;

  const action = keyMap[e.code];
  if (action) {
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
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
  input.nitro = false;
  input.handbrake = false;
});

// Team Picker inside Lobby (live front-facing 3D car preview updates instantly with smooth sweep!)
teamGridEl.querySelectorAll('.team-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.init();
    sound.playUiClick();
    teamGridEl.querySelectorAll('.team-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedTeamId = btn.dataset.team;
    carModel.setTeam(selectedTeamId);
    hud.updateCarPreviewBadge(selectedTeamId);
    previewSpinPulse = 0.65;
    mp.sendTeam(selectedTeamId);
    if (!mp.connected && phase === 'lobby') renderLobbyUI();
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

// 0. Device Mode Picker (LAPTOP / PC vs MOBILE / HP Fullscreen + Landscape)
let deviceMode = null;
const rotateOverlayEl = document.getElementById('rotate-overlay');

async function requestMobileFullscreen() {
  const el = document.documentElement;
  try {
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      if (el.requestFullscreen) {
        await el.requestFullscreen({ navigationUI: 'hide' });
      } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
      }
    }
  } catch {
    // Graceful fallback on browsers that restrict Fullscreen API (e.g. iOS Safari)
  }
  try {
    if (screen.orientation?.lock) {
      await screen.orientation.lock('landscape');
    }
  } catch {
    // Portrait rotate overlay guides user if browser doesn't support orientation.lock
  }
}

function updateMobileOrientationPrompt() {
  if (!rotateOverlayEl) return;
  const isPortrait = window.innerHeight > window.innerWidth * 1.05;
  rotateOverlayEl.classList.toggle('hidden', !(deviceMode === 'mobile' && isPortrait));
}

document.getElementById('choose-pc-btn')?.addEventListener('click', () => {
  sound.init();
  sound.playUiClick();
  deviceMode = 'pc';
  document.body.classList.remove('device-mobile');
  document.body.classList.add('device-pc');
  updateMobileOrientationPrompt();
  hud.showEntry();
});

document.getElementById('choose-mobile-btn')?.addEventListener('click', () => {
  sound.init();
  sound.playUiClick();
  deviceMode = 'mobile';
  document.body.classList.remove('device-pc');
  document.body.classList.add('device-mobile');
  requestMobileFullscreen();
  applyGfxMode('perf');
  hud.showEntry();
  updateMobileOrientationPrompt();
});

document.getElementById('rotate-fs-btn')?.addEventListener('click', () => {
  sound.init();
  requestMobileFullscreen();
});

document.getElementById('btn-fs')?.addEventListener('click', () => {
  sound.init();
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
  } else {
    requestMobileFullscreen();
  }
});

// 1a. CREATE LOBBY (as Host with auto-generated room code)
document.getElementById('create-lobby-btn').addEventListener('click', () => {
  if (hud.isTransitioning || pendingConnectMode === 'create') return;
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

// 1b. JOIN LOBBY (by entering existing room code or pasting invite URL)
document.getElementById('join-lobby-btn').addEventListener('click', () => {
  if (hud.isTransitioning || pendingConnectMode === 'join') return;
  sound.init();
  sound.playUiClick();
  let raw = roomInput.value.trim();
  // Smart extract if user pasted a full invite link (?room=XXXX)
  const urlMatch = raw.match(/[?&]room=([A-Za-z0-9]+)/i);
  if (urlMatch) raw = urlMatch[1];
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (!code) {
    hud.setJoinError('Please enter a Room Code to join.');
    return;
  }
  hud.setJoinError(`Connecting to lobby ${code}...`);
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
lapsSelectEl.addEventListener('change', () => {
  sound.playUiClick();
  totalLaps = Number(lapsSelectEl.value) || 3;
  mp.sendRoomSettings({ totalLaps });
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
  sound.playUiClick();
  if (mp.connected) {
    const othersNotReady = lobbyPlayers.some((p) => p.id !== mp.hostId && !p.ready);
    if (othersNotReady) {
      hud.showLobbyToast('All other drivers must be READY first!');
      return;
    }
    mp.sendStartVoting();
  } else {
    soloVoteActive = true;
    soloVoteEndTime = Date.now() + 15000;
    enterVotingScreen({}, 15);
  }
});

document.getElementById('lobby-invite-btn').addEventListener('click', copyInviteLink);

document.getElementById('lobby-leave-btn').addEventListener('click', () => {
  if (hud.isTransitioning) return;
  clearVoteRevealTimer();
  soloVoteActive = false;
  netClockOffset = null;
  mp.disconnect();
  clearRemoteCars();
  lobbyPlayers = [];
  isReady = false;
  hud.showLoadingTransition(() => {
    setAerialViewMode(false);
    previewManualYaw = 0;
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
    setAerialViewMode(false);
    previewManualYaw = 0;
    phase = 'lobby';
    hud.showLobby();
    placeCarOnGrid(0);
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
  if (mp.connected && mp.playerId === mp.hostId) {
    mp.sendReturnLobby();
    return;
  }
  hud.showLoadingTransition(() => {
    setAerialViewMode(false);
    previewManualYaw = 0;
    phase = 'lobby';
    hud.showLobby();
    placeCarOnGrid(0);
    renderLobbyUI();
  }, 2000);
});

// Multi-Touch Controls (supports simultaneous multi-finger steering + gas + nitro + handbrake!)
function bindTouchButton(id, field) {
  const el = document.getElementById(id);
  if (!el) return;
  const activePointers = new Set();

  const start = (e) => {
    e.preventDefault();
    activePointers.add(e.pointerId);
    try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    input[field] = true;
    el.classList.add('pressed');
  };
  const end = (e) => {
    e.preventDefault();
    activePointers.delete(e.pointerId);
    if (activePointers.size === 0) {
      input[field] = false;
      el.classList.remove('pressed');
    }
  };
  el.addEventListener('pointerdown', start);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);
}

bindTouchButton('touch-left', 'left');
bindTouchButton('touch-right', 'right');
bindTouchButton('touch-gas', 'forward');
bindTouchButton('touch-brake', 'backward');
bindTouchButton('touch-nitro', 'nitro');
bindTouchButton('touch-handbrake', 'handbrake');

function handleViewportResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  motionBlur.setSize(window.innerWidth, window.innerHeight);
  speedWind.resize(window.innerWidth, window.innerHeight);
  updateMobileOrientationPrompt();
}

window.addEventListener('resize', handleViewportResize);
window.addEventListener('orientationchange', () => setTimeout(handleViewportResize, 120));

// Lap & Finish Logic
function updateLapProgress(progress, dt) {
  raceTimeSec += dt;
  lapTimeSec += dt;

  if (progress > 0.2 && progress < 0.4) checkpointMask |= 1;
  if (progress > 0.45 && progress < 0.65) checkpointMask |= 2;
  if (progress > 0.7 && progress < 0.9) checkpointMask |= 4;

  if (lastProgress > 0.85 && progress < 0.15 && checkpointMask === 7) {
    const completedLapSec = lapTimeSec;
    if (bestLapTimeSec == null || completedLapSec < bestLapTimeSec) {
      bestLapTimeSec = completedLapSec;
    }
    const finishedLapTime = hud.formatTime(completedLapSec);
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
        vx: carPhysics.vx,
        vz: carPhysics.vz,
        heading: carPhysics.heading,
        angularVel: carPhysics.angularVel,
        speed: carPhysics.speed,
        steer: carPhysics.steerAngle,
        braking: false,
        nitroActive: false,
        lap: totalLaps,
        progress: 1,
        raceProgress: totalLaps + 1,
        finished: true,
        finishTime: myFinishTime,
        teamId: selectedTeamId
      });

      const merged = mergeLocalIntoStandings(lobbyPlayers, 1);
      const sorted = refreshLeaderboard(merged, 1);
      const myPos = Math.max(1, sorted.findIndex((p) => p.id === getMyId()) + 1);
      const myTeam = getTeamById(selectedTeamId);

      if (myPos <= 3) {
        sound.playWinFanfare();
      } else {
        sound.playLoseTone();
      }

      track.updateRacingLineForSpeed(0, lastSampleIndex, true);
      hud.showFinish({
        position: myPos,
        circuitName: `${track.circuit.country} — ${track.circuit.name}`,
        players: merged,
        myId: getMyId(),
        teamColor: myTeam.primary,
        totalTimeSec: myFinishTime,
        bestLapSec: bestLapTimeSec
      });
    } else {
      currentLap++;
      hud.showToast(`LAP ${currentLap}/${totalLaps} • ${finishedLapTime}`);
      sound.playTone(740, 0.22);
    }
  }
  lastProgress = progress;
}

// Butter-smooth 85ms Snapshot Interpolation Buffer + Cubic Hermite Spline + Curved angularVel Extrapolation!
function updateRemoteCars(dt) {
  const nowSec = performance.now() * 0.001;
  const estHostNow = netClockOffset != null ? (nowSec - netClockOffset) : nowSec;
  const renderT = estHostNow - INTERP_DELAY_SEC;
  const microSmooth = Math.min(1, dt * 28);

  for (const [, entry] of remoteCars.entries()) {
    const buf = entry.buffer;
    if (!buf || buf.length === 0) continue;

    // Outside racing/finished (lobby/grid), glide smoothly directly to latest slot
    const liveTrack = phase === 'racing' || phase === 'finished';
    if (!liveTrack || (buf.length === 1 && renderT <= buf[0].t)) {
      const latest = buf[buf.length - 1];
      const f = Math.min(1, dt * 14);
      entry.cur.x += (latest.x - entry.cur.x) * f;
      entry.cur.y += (latest.y - entry.cur.y) * f;
      entry.cur.z += (latest.z - entry.cur.z) * f;
      let dH = latest.heading - entry.cur.heading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;
      entry.cur.heading += dH * f;
      entry.cur.speed = latest.speed;
      entry.cur.steer = latest.steer;
      entry.cur.braking = latest.braking;
      entry.cur.nitroActive = latest.nitroActive;
      entry.cur.finished = latest.finished;
      entry.model.updateVisuals(entry.cur, dt);
      continue;
    }

    // Discard ancient snapshots behind render window
    while (buf.length > 2 && buf[1].t <= renderT) {
      buf.shift();
    }

    let tx, ty, tz, th, tSpeed, tSteer, tBraking, tNitro;

    if (buf.length >= 2 && renderT >= buf[0].t && renderT <= buf[1].t) {
      // CASE A: Exact Cubic Hermite Spline interpolation between A and B!
      const A = buf[0];
      const B = buf[1];
      const dtSeg = Math.max(0.001, B.t - A.t);
      const u = Math.max(0, Math.min(1, (renderT - A.t) / dtSeg));

      const jumpSq = (B.x - A.x) * (B.x - A.x) + (B.z - A.z) * (B.z - A.z);
      if (jumpSq > 450) {
        // Player pressed Reset (R) -> snap cleanly without giant spline arc
        tx = B.x;
        ty = B.y;
        tz = B.z;
        th = B.heading;
      } else {
        const u2 = u * u;
        const u3 = u2 * u;
        const h00 = 2 * u3 - 3 * u2 + 1;
        const h10 = u3 - 2 * u2 + u;
        const h01 = -2 * u3 + 3 * u2;
        const h11 = u3 - u2;

        tx = h00 * A.x + h10 * (A.vx * dtSeg) + h01 * B.x + h11 * (B.vx * dtSeg);
        tz = h00 * A.z + h10 * (A.vz * dtSeg) + h01 * B.z + h11 * (B.vz * dtSeg);
        ty = A.y + (B.y - A.y) * u;

        let dH = B.heading - A.heading;
        while (dH > Math.PI) dH -= Math.PI * 2;
        while (dH < -Math.PI) dH += Math.PI * 2;
        th = A.heading + dH * u;
      }

      tSpeed = A.speed + (B.speed - A.speed) * u;
      tSteer = A.steer + (B.steer - A.steer) * u;
      tBraking = B.braking;
      tNitro = B.nitroActive;
    } else {
      // CASE B: Curved Extrapolation with angularVel when a packet is briefly delayed!
      const latest = buf[buf.length - 1];
      const extDt = Math.max(0, Math.min(0.35, renderT - latest.t));
      if (!latest.finished && latest.speed > 0.5 && extDt > 0) {
        const damp = extDt > 0.14 ? Math.max(0.3, 1 - (extDt - 0.14) * 2.4) : 1;
        const dAng = latest.angularVel * extDt * damp;
        const cosHalf = Math.cos(dAng * 0.5);
        const sinHalf = Math.sin(dAng * 0.5);
        const evx = latest.vx * cosHalf - latest.vz * sinHalf;
        const evz = latest.vx * sinHalf + latest.vz * cosHalf;

        tx = latest.x + evx * extDt * damp;
        tz = latest.z + evz * extDt * damp;
        ty = latest.y;
        th = latest.heading + dAng;
      } else {
        tx = latest.x;
        ty = latest.y;
        tz = latest.z;
        th = latest.heading;
      }
      tSpeed = latest.speed;
      tSteer = latest.steer;
      tBraking = latest.braking;
      tNitro = latest.nitroActive;
    }

    // Ultra-tight micro-smoothing eliminates any discontinuity between extrapolation & fresh packets
    const snapSq = (tx - entry.cur.x) * (tx - entry.cur.x) + (tz - entry.cur.z) * (tz - entry.cur.z);
    if (snapSq > 450) {
      entry.cur.x = tx;
      entry.cur.y = ty;
      entry.cur.z = tz;
      entry.cur.heading = th;
    } else {
      entry.cur.x += (tx - entry.cur.x) * microSmooth;
      entry.cur.y += (ty - entry.cur.y) * microSmooth;
      entry.cur.z += (tz - entry.cur.z) * microSmooth;
      let dH = th - entry.cur.heading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;
      entry.cur.heading += dH * microSmooth;
    }

    entry.cur.speed = tSpeed;
    entry.cur.steer = tSteer;
    entry.cur.braking = tBraking;
    entry.cur.nitroActive = tNitro;
    entry.cur.finished = Boolean(buf[buf.length - 1]?.finished);

    entry.model.updateVisuals(entry.cur, dt);
  }
}

// Real-Time Simulation Step (runs in BOTH foreground & background tabs!)
let soloLbTimer = 0;
let soundUpdateTimer = 0;
let lastOnRoad = true;

function onSimulationTick(dt) {
  if (crashCooldown > 0) crashCooldown -= dt;

  // 3D Slowly Rotating Aerial Circuit Preview during 15s Voting & Winner Lock!
  if (phase === 'voting' || phase === 'vote_reveal') {
    cameraRig.updateCircuitPreviewOrbit(circuitBounds, dt);
    environment.update({ x: circuitBounds.centerX, y: 0, z: circuitBounds.centerZ });
    soundUpdateTimer += dt;
    if (soundUpdateTimer >= 0.05) {
      soundUpdateTimer = 0;
      sound.update(carPhysics, false, { onKerb: false, tireScrub: 0 });
    }

    if (phase === 'voting' && !mp.connected && soloVoteActive) {
      const remMs = soloVoteEndTime - Date.now();
      const sec = Math.max(0, Math.ceil(remMs / 1000));
      if (sec !== voteTimeLeft) {
        voteTimeLeft = sec;
        hud.updateVoteState({
          votes: currentVotes,
          players: getActivePlayersList(),
          myId: 'local',
          timeLeft: sec
        });
        if (sec <= 5 && sec >= 1 && sec !== lastVoteBeepSec) {
          lastVoteBeepSec = sec;
          sound.playTone(540, 0.08);
        }
      }
      if (remMs <= 0) {
        soloVoteActive = false;
        if (currentVotes.local) {
          handleVoteWinnerAndStart(currentVotes.local, 0, null);
        } else {
          // Solo no-vote -> run exciting random roulette draw!
          const pool = [...F1_CIRCUITS].sort(() => Math.random() - 0.5).slice(0, 8).map((c) => c.id);
          const winnerId = pool[Math.floor(Math.random() * pool.length)];
          handleVoteWinnerAndStart(winnerId, 0, null, {
            isTie: true,
            tieReason: 'RANDOM CIRCUIT DRAW',
            tieCandidates: pool
          });
        }
      }
    }
    return;
  }

  let trackInfo = null;
  let tireScrub = 0;

  if (phase === 'countdown') {
    trackInfo = track.getNearestTrackInfo(carPhysics.x, carPhysics.z, lastSampleIndex);
    lastSampleIndex = trackInfo.sampleIndex;
    lastOnRoad = trackInfo.onRoad;

    countdownTimer -= dt;
    const elapsed = countdownTotalSec - countdownTimer;
    if (countdownTimer > 0) {
      const lit = Math.min(5, Math.max(1, Math.floor(elapsed / START_LIGHT_STEP_SEC) + 1));
      if (lit !== lastCountdownLit) {
        lastCountdownLit = lit;
        sound.playTone(440, 0.16);
      }
      const statusMsg = lit < 5 ? 'GET READY...' : 'WAIT FOR GREEN...';
      hud.setCountdown(lit, statusMsg, false);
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

    carPhysics.update(input, lastOnRoad, dt);

    // Single track projection per tick (cuts track math CPU in half at 120+ FPS!)
    trackInfo = track.getNearestTrackInfo(carPhysics.x, carPhysics.z, lastSampleIndex);
    lastSampleIndex = trackInfo.sampleIndex;
    lastOnRoad = trackInfo.onRoad;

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

    const brakeScrub = carPhysics.braking && carPhysics.speed > 18 ? Math.min(1, carPhysics.speed / 55) : 0;
    const handbrakeScrub = carPhysics.handbraking && carPhysics.speed > 10 ? 0.95 : 0;
    const cornerScrub = Math.abs(carPhysics.steerAngle) > 0.65 && carPhysics.speed > 34
      ? Math.min(0.8, (carPhysics.speed - 32) / 45)
      : 0;
    tireScrub = Math.max(brakeScrub, handbrakeScrub, cornerScrub);

    // Wrong-Way Detection -> Big flashing top alert + Auto-Reset after 5 seconds!
    const headingDot = Math.sin(carPhysics.heading) * trackInfo.sample.fx
      - Math.cos(carPhysics.heading) * trackInfo.sample.fz;
    if (headingDot < -0.35 && raceTimeSec > 2.0) {
      wrongWayTimer += dt;
      if (wrongWayTimer >= 5.0) {
        resetToNearestTrack();
        hud.showToast('AUTO-RESET • FACING TRACK DIRECTION');
        sound.playTone(620, 0.18);
      } else if (wrongWayTimer >= 0.35) {
        hud.setWrongWay(true, 5.0 - wrongWayTimer);
      }
    } else if (wrongWayTimer > 0) {
      wrongWayTimer = 0;
      hud.setWrongWay(false);
    }

    updateLapProgress(trackInfo.progress, dt);
    cameraRig.update(carPhysics, dt, { onKerb: trackInfo.onKerb });

    const currentRaceProg = computeRaceProgress(trackInfo.progress);
    mp.sendState({
      x: carPhysics.x,
      y: carPhysics.y,
      z: carPhysics.z,
      vx: carPhysics.vx,
      vz: carPhysics.vz,
      heading: carPhysics.heading,
      angularVel: carPhysics.angularVel,
      speed: carPhysics.speed,
      steer: carPhysics.steerAngle,
      braking: carPhysics.braking,
      nitroActive: carPhysics.nitroActive,
      lap: currentLap,
      progress: trackInfo.progress,
      raceProgress: currentRaceProg,
      finished: raceFinished,
      finishTime: myFinishTime,
      teamId: selectedTeamId
    });

    soloLbTimer += dt;
    if (soloLbTimer > 0.25) {
      soloLbTimer = 0;
      refreshLeaderboard(lobbyPlayers, trackInfo.progress);
    }
  } else if (phase === 'finished') {
    // Smooth Autonomous F1 Cooldown Lap strictly following the painted Racing Line!
    // Uses speed-adaptive pure-pursuit + early corner speed preview + analog steering so
    // the car glides cleanly around every corner & hairpin without ever hitting walls.
    const rLine = track.racingLine && track.racingLine.length > 0 ? track.racingLine : track.samples;
    const totalPts = rLine.length;
    const curIdx = ((lastSampleIndex >= 0 ? lastSampleIndex : 0) % totalPts + totalPts) % totalPts;
    const lookSamples = Math.max(4, Math.min(9, Math.round(carPhysics.speed * 0.13)));
    const aimIdx = (curIdx + lookSamples) % totalPts;
    const aim = rLine[aimIdx];

    const desiredHeading = Math.atan2(aim.x - carPhysics.x, -(aim.z - carPhysics.z));
    let hErr = desiredHeading - carPhysics.heading;
    while (hErr > Math.PI) hErr -= Math.PI * 2;
    while (hErr < -Math.PI) hErr += Math.PI * 2;

    // Look ahead 18 samples along targetSpeeds so the autopilot brakes early before hairpins
    let minAheadSpeed = 52;
    for (let k = 1; k <= 18; k++) {
      const sp = track.targetSpeeds?.[(curIdx + k) % totalPts] ?? 48;
      if (sp < minAheadSpeed) minAheadSpeed = sp;
    }
    const cornerTarget = Math.max(16, Math.min(50, minAheadSpeed * 0.8));

    const steerAxis = Math.max(-1, Math.min(1, hErr * 2.35));
    const autoInput = {
      forward: carPhysics.speed < cornerTarget,
      backward: carPhysics.speed > cornerTarget + 6,
      left: false,
      right: false,
      steerAxis,
      nitro: false,
      handbrake: false
    };

    carPhysics.update(autoInput, true, dt);
    trackInfo = track.getNearestTrackInfo(carPhysics.x, carPhysics.z, lastSampleIndex);
    lastSampleIndex = trackInfo.sampleIndex;
    lastOnRoad = trackInfo.onRoad;

    // Subtle lateral lock-on toward the exact racing line so the car never wanders off-line
    const linePt = rLine[lastSampleIndex % totalPts];
    if (linePt) {
      const pull = Math.min(1, dt * 2.8);
      carPhysics.x += (linePt.x - carPhysics.x) * pull * 0.25;
      carPhysics.z += (linePt.z - carPhysics.z) * pull * 0.25;
    }
    track.resolveWallCollision(carPhysics, trackInfo);

    mp.sendState({
      x: carPhysics.x,
      y: carPhysics.y,
      z: carPhysics.z,
      vx: carPhysics.vx,
      vz: carPhysics.vz,
      heading: carPhysics.heading,
      angularVel: carPhysics.angularVel,
      speed: carPhysics.speed,
      steer: carPhysics.steerAngle,
      braking: carPhysics.braking,
      nitroActive: false,
      lap: totalLaps,
      progress: 1,
      raceProgress: totalLaps + 1,
      finished: true,
      finishTime: myFinishTime,
      teamId: selectedTeamId
    });

    cameraRig.updateMenuOrbit(carPhysics, dt, 0, false, 0);
  } else {
    // Strictly front-facing 3D car preview (never backwards on any circuit!)
    if (previewSpinPulse > 0.005) {
      previewSpinPulse *= Math.exp(-4.5 * dt);
    } else {
      previewSpinPulse = 0;
    }
    cameraRig.updateMenuOrbit(carPhysics, dt, previewManualYaw, phase === 'lobby', previewSpinPulse);
  }

  const onRoadNow = trackInfo ? trackInfo.onRoad : true;
  const onKerbNow = trackInfo ? trackInfo.onKerb : false;
  carModel.updateVisuals(carPhysics, dt, { onRoad: onRoadNow, tireScrub, onKerb: onKerbNow });
  updateRemoteCars(dt);
  environment.update(carPhysics);

  // Throttle Web Audio param updates to 30 Hz (identical smooth sound, 4x less CPU at 120+ FPS!)
  soundUpdateTimer += dt;
  if (soundUpdateTimer >= 0.033) {
    soundUpdateTimer = 0;
    sound.update(carPhysics, phase === 'racing', { onKerb: onKerbNow, tireScrub });
  }

  const hideLine = phase !== 'racing' && phase !== 'countdown';
  track.updateRacingLineForSpeed(carPhysics.speed, lastSampleIndex, hideLine);
}

let lastHudDraw = 0;
let lastWindFrameMs = performance.now();

function onRenderFrame() {
  const now = performance.now();
  const frameDt = Math.min(0.05, Math.max(0.001, (now - lastWindFrameMs) * 0.001));
  lastWindFrameMs = now;
  const speedKmh = carPhysics.speed * 3.6;

  if (phase === 'racing' || phase === 'countdown') {
    if (now - lastHudDraw >= 50) {
      lastHudDraw = now;
      const myTeam = getTeamById(selectedTeamId);
      hud.update({
        speedKmh,
        forwardSpeed: carPhysics.forwardSpeed,
        throttleOn: input.forward,
        brakeOn: input.backward,
        nitro: carPhysics.nitro,
        nitroActive: carPhysics.nitroActive,
        lap: currentLap,
        totalLaps,
        raceTimeSec,
        lapTimeSec
      });
      hud.drawMinimap(carPhysics, myTeam.primary, remoteCars);

      // Upcoming corner warning notification (hidden during countdown or wrong-way alert)
      if (phase === 'racing' && wrongWayTimer < 0.35 && carPhysics.speed > 12) {
        hud.setTurnAlert(track.getUpcomingTurn(lastSampleIndex, carPhysics.speed));
      } else {
        hud.setTurnAlert(null);
      }
    }
  }

  motionBlur.render(scene, camera, speedKmh, phase === 'racing');
  speedWind.updateAndRender(speedKmh, carPhysics.nitroActive, phase === 'racing', frameDt);
}

// Launch real-time foreground + background loop
const loop = new BackgroundLoop(onSimulationTick, onRenderFrame);
loop.start();
