import { getTeamById } from '../data/f1Teams.js';
import { F1_CIRCUITS } from '../data/f1Circuits.js';

export class HUD {
  constructor() {
    this.deviceScreen = document.getElementById('device-screen');
    this.startScreen = document.getElementById('start-screen');
    this.lobbyScreen = document.getElementById('lobby-screen');
    this.voteScreen = document.getElementById('vote-screen');
    this.finishScreen = document.getElementById('finish-screen');
    this.hudRoot = document.getElementById('hud');

    // Car Preview badge
    this.previewTeamBar = document.getElementById('preview-team-bar');
    this.previewTeamName = document.getElementById('preview-team-name');

    // Lobby controls
    this.lobbyRoomCodeEl = document.getElementById('lobby-room-code');
    this.lobbyNetTagEl = document.getElementById('lobby-net-tag');
    this.lobbyGfxBtn = document.getElementById('lobby-gfx-btn');
    this.hudGfxBtn = document.getElementById('btn-gfx');
    this.wrongWayBanner = document.getElementById('wrong-way-banner');
    this.wrongWayTimerEl = document.getElementById('wrong-way-timer');
    this.turnAlertEl = document.getElementById('turn-alert');
    this.turnAlertIconEl = document.getElementById('turn-alert-icon');
    this.turnAlertLabelEl = document.getElementById('turn-alert-label');
    this.turnAlertDistEl = document.getElementById('turn-alert-dist');
    this.turnAlertBrakeEl = document.getElementById('turn-alert-brake');
    this._lastTurnKey = '';
    this.nitroFillEl = document.getElementById('hud-nitro-fill');
    this.nitroPctEl = document.getElementById('hud-nitro-pct');
    this._lastNitroPct = -1;
    this._lastNitroFiring = false;
    this._lastWrongWaySec = -1;
    this.lobbyToastEl = document.getElementById('lobby-toast');
    this.lobbyToastTimer = null;
    this.lobbyPlayerCountEl = document.getElementById('lobby-player-count');
    this.lobbyPlayerListEl = document.getElementById('lobby-player-list');
    this.lobbyReadyBtn = document.getElementById('lobby-ready-btn');
    this.lobbyStartBtn = document.getElementById('lobby-start-btn');
    this.lobbyWaitNote = document.getElementById('lobby-wait-note');
    this.lapsSelect = document.getElementById('select-laps');

    // 15s Tekken/Naruto Stage Voting elements
    this.voteGridEl = document.getElementById('vote-grid');
    this.voteTimerBox = document.getElementById('vote-timer-box');
    this.voteTimerNum = document.getElementById('vote-timer-num');
    this.voteTimerFill = document.getElementById('vote-timer-fill');
    this.voteStatusCount = document.getElementById('vote-status-count');
    this.votePreviewCountry = document.getElementById('vote-preview-country');
    this.votePreviewName = document.getElementById('vote-preview-name');
    this.votePreviewLength = document.getElementById('vote-preview-length');
    this.votePreviewTurns = document.getElementById('vote-preview-turns');
    this.votePreviewLaps = document.getElementById('vote-preview-laps');
    this.voteWinnerBanner = document.getElementById('vote-winner-banner');
    this.voteWinnerBadge = document.getElementById('vote-winner-badge');
    this.voteWinnerTitle = document.getElementById('vote-winner-title');
    this.voteWinnerSub = document.getElementById('vote-winner-sub');

    // Intro & 2s Loading Screen
    this.introSplash = document.getElementById('intro-splash');
    this.loadingScreen = document.getElementById('loading-screen');
    this.loadingBarFill = document.getElementById('loading-bar-fill');
    this.isTransitioning = false;

    // Entry error banner
    this.joinErrorEl = document.getElementById('join-error');

    // Finish screen + Top-3 Festive Podium + Fireworks & Confetti FX Canvas
    this.finishCard = document.getElementById('finish-card');
    this.finishStatusPill = document.getElementById('finish-status-pill');
    this.finishHeadlineEl = document.getElementById('finish-headline');
    this.finishCircuitEl = document.getElementById('finish-circuit-name');
    this.finishStatPosEl = document.getElementById('finish-stat-pos');
    this.finishStatTimeEl = document.getElementById('finish-stat-time');
    this.finishStatBestLapEl = document.getElementById('finish-stat-bestlap');
    this.finishResultsEl = document.getElementById('finish-results-list');
    this.finishFxCanvas = document.getElementById('finish-fx-canvas');
    this.finishFxCtx = this.finishFxCanvas.getContext('2d');
    this.finishFxRaf = null;
    this.confetti = [];
    this.fireworks = [];
    this.lastMyRank = null;
    this.podiumEls = [1, 2, 3].map((rank) => ({
      driver: document.getElementById(`pod-${rank}-driver`),
      time: document.getElementById(`pod-${rank}-time`),
      stripe: document.getElementById(`pod-${rank}-stripe`)
    }));

    // F1 Start Lights
    this.countdownOverlay = document.getElementById('countdown-overlay');
    this.countdownText = document.getElementById('countdown-text');
    this.f1Lights = [
      document.getElementById('f1-light-1'),
      document.getElementById('f1-light-2'),
      document.getElementById('f1-light-3'),
      document.getElementById('f1-light-4'),
      document.getElementById('f1-light-5')
    ];

    // HUD Stats
    this.lapEl = document.getElementById('hud-lap');
    this.totalLapsEl = document.getElementById('hud-total-laps');
    this.raceTimeEl = document.getElementById('hud-racetime');
    this.lapTimeEl = document.getElementById('hud-laptime');
    this.roomEl = document.getElementById('hud-room');
    this.netStatusEl = document.getElementById('hud-net-status');

    // F1 Telemetry Speedometer
    this.speedEl = document.getElementById('hud-speed');
    this.gearEl = document.getElementById('hud-gear');
    this.rpmEl = document.getElementById('hud-rpm');
    this.throttleBarEl = document.getElementById('hud-throttle-bar');
    this.brakeBarEl = document.getElementById('hud-brake-bar');
    this.rpmLeds = [];
    const ledsWrap = document.getElementById('rpm-leds');
    for (let i = 0; i < 15; i++) {
      const led = document.createElement('div');
      led.className = 'rpm-led';
      ledsWrap.appendChild(led);
      this.rpmLeds.push(led);
    }

    this.bankToastEl = document.getElementById('bank-toast');
    this.crashFlashEl = document.getElementById('crash-flash');
    this.audioBtn = document.getElementById('btn-audio');
    this.musicBtn = document.getElementById('btn-music');
    this.lineBtn = document.getElementById('btn-line');
    this.lbCountEl = document.getElementById('lb-count');
    this.lbListEl = document.getElementById('lb-list');

    // Minimap (with pre-rendered static track cache for zero-cost 20 Hz updates)
    this.minimapCanvas = document.getElementById('minimap');
    this.minimapCtx = this.minimapCanvas.getContext('2d');
    this.minimapBgCanvas = document.createElement('canvas');
    this.minimapBgCanvas.width = this.minimapCanvas.width;
    this.minimapBgCanvas.height = this.minimapCanvas.height;
    this.minimapBgCtx = this.minimapBgCanvas.getContext('2d');
    this.mapBounds = null;
    this.mapPoints = [];
    this._lastLbHtml = '';
    this._lastFinishHtml = '';
    this._lastPodiumKey = '';
    this._lastSpeed = -1;
    this._lastGear = '';
    this._lastRpm = -1;
    this._lastLitCount = -1;
    this._lastThr = null;
    this._lastBrk = null;
    this._lastLapText = '';
    this._lastRaceTimeText = '';
    this._lastLapTimeText = '';

    this.toastTimeout = null;
    this.crashFlashTimeout = null;
    this.voteTileMap = new Map();
  }

  initVoteGrid(onHover, onVote) {
    this.voteGridEl.innerHTML = '';
    this.voteTileMap.clear();

    for (const c of F1_CIRCUITS) {
      const btn = document.createElement('button');
      btn.className = 'vote-tile';
      btn.dataset.circuit = c.id;
      btn.innerHTML = `
        <span class="vote-tile-country">${c.country}</span>
        <span class="vote-tile-name">${c.name}</span>
        <div class="vote-dots" id="vdots-${c.id}"></div>
      `;
      btn.addEventListener('mouseenter', () => onHover?.(c.id));
      btn.addEventListener('click', () => onVote?.(c.id));
      this.voteGridEl.appendChild(btn);
      this.voteTileMap.set(c.id, btn);
    }
  }

  updateVotePreviewInfo(circuit, totalLaps) {
    if (!circuit) return;
    this.votePreviewCountry.textContent = circuit.country;
    this.votePreviewName.textContent = circuit.name;
    this.votePreviewLength.textContent = circuit.lengthKm || '';
    this.votePreviewTurns.textContent = `${circuit.turns || 14} Turns`;
    this.votePreviewLaps.textContent = `${totalLaps} ${totalLaps === 1 ? 'Lap' : 'Laps'}`;
  }

  updateVoteState({ votes, players, myId, timeLeft }) {
    this.voteTimerNum.textContent = String(Math.max(0, timeLeft));
    this.voteTimerFill.style.width = `${Math.max(0, Math.min(100, (timeLeft / 15) * 100))}%`;
    this.voteTimerBox.classList.toggle('urgent', timeLeft <= 5 && timeLeft > 0);

    const playerById = new Map(players.map((p) => [p.id, p]));
    const myVote = votes[myId] || null;
    const totalCast = Object.keys(votes).length;
    this.voteStatusCount.textContent = `${totalCast}/${Math.max(1, players.length)} VOTED`;

    // Tally voters per circuit
    const votersByCircuit = new Map();
    for (const [pid, cid] of Object.entries(votes)) {
      if (!votersByCircuit.has(cid)) votersByCircuit.set(cid, []);
      votersByCircuit.get(cid).push(pid);
    }

    for (const [cid, btn] of this.voteTileMap.entries()) {
      const voters = votersByCircuit.get(cid) || [];
      btn.classList.toggle('my-vote', cid === myVote);
      btn.classList.toggle('has-votes', voters.length > 0);

      const dotsEl = btn.querySelector('.vote-dots');
      if (voters.length === 0) {
        dotsEl.innerHTML = '';
      } else {
        let html = '';
        for (const pid of voters.slice(0, 5)) {
          const p = playerById.get(pid);
          const team = getTeamById(p?.teamId || 'ferrari');
          html += `<span class="vote-dot" style="background:${team.primary}" title="${p?.name || ''}"></span>`;
        }
        html += `<span class="vote-count-pill">${voters.length}</span>`;
        dotsEl.innerHTML = html;
      }
    }
  }

  clearVoteRouletteStyles() {
    for (const [, btn] of this.voteTileMap.entries()) {
      btn.classList.remove('tie-candidate', 'roulette-active', 'vote-winner-tile');
    }
    this.voteWinnerBanner.classList.remove('is-roulette', 'is-locked');
  }

  setVoteRouletteFrame({ candidates = [], activeId, badgeText = 'VOTE TIED • RANDOM PICK', titleText, subText = 'SPINNING RANDOM CIRCUIT...' }) {
    const candSet = new Set(candidates);
    for (const [cid, btn] of this.voteTileMap.entries()) {
      btn.classList.toggle('tie-candidate', candSet.has(cid));
      btn.classList.toggle('roulette-active', cid === activeId);
      btn.classList.remove('vote-winner-tile');
    }
    this.voteWinnerBanner.classList.remove('hidden', 'is-locked');
    this.voteWinnerBanner.classList.add('is-roulette');
    if (this.voteWinnerBadge) this.voteWinnerBadge.textContent = badgeText;
    this.voteWinnerTitle.textContent = titleText;
    if (this.voteWinnerSub) this.voteWinnerSub.textContent = subText;
  }

  showVoteWinner(circuitName, { badgeText = 'CIRCUIT LOCKED', subText = 'PREPARING STARTING GRID...', winnerId = null } = {}) {
    for (const [cid, btn] of this.voteTileMap.entries()) {
      btn.classList.remove('roulette-active');
      if (winnerId) {
        btn.classList.toggle('vote-winner-tile', cid === winnerId);
      }
    }
    this.voteWinnerBanner.classList.remove('hidden', 'is-roulette');
    void this.voteWinnerBanner.offsetWidth;
    this.voteWinnerBanner.classList.add('is-locked');
    if (this.voteWinnerBadge) this.voteWinnerBadge.textContent = badgeText;
    this.voteWinnerTitle.textContent = circuitName;
    if (this.voteWinnerSub) this.voteWinnerSub.textContent = subText;
  }

  updateCarPreviewBadge(teamId) {
    const team = getTeamById(teamId);
    this.previewTeamBar.style.background = team.primary;
    this.previewTeamName.textContent = team.name;
  }

  _projectPointsToCanvas(samples, width, height, pad) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const s of samples) {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.z < minZ) minZ = s.z;
      if (s.z > maxZ) maxZ = s.z;
    }

    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanZ);
    const offsetX = (width - spanX * scale) * 0.5 - minX * scale;
    const offsetY = (height - spanZ * scale) * 0.5 - minZ * scale;

    return {
      bounds: { scale, offsetX, offsetY },
      points: samples.map((s) => ({
        x: s.x * scale + offsetX,
        y: s.z * scale + offsetY
      }))
    };
  }

  initMinimap(samples) {
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const res = this._projectPointsToCanvas(samples, w, h, 14);
    this.mapBounds = res.bounds;
    this.mapPoints = res.points;

    // Pre-render the static circuit track ONCE onto the offscreen cache canvas!
    const ctx = this.minimapBgCtx;
    ctx.fillStyle = '#14161a';
    ctx.fillRect(0, 0, w, h);

    ctx.beginPath();
    this.mapPoints.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.strokeStyle = '#3b4250';
    ctx.lineWidth = 6.5;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    const startPt = this.mapPoints[0];
    if (startPt) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(startPt.x - 4, startPt.y - 2, 8, 4);
    }
  }

  drawMinimap(localCar, localTeamColor, remoteCars) {
    if (!this.mapBounds) return;
    const ctx = this.minimapCtx;
    ctx.drawImage(this.minimapBgCanvas, 0, 0);

    const { scale, offsetX, offsetY } = this.mapBounds;

    for (const [, entry] of remoteCars.entries()) {
      const team = getTeamById(entry.teamId);
      const rx = entry.cur.x * scale + offsetX;
      const ry = entry.cur.z * scale + offsetY;
      ctx.beginPath();
      ctx.arc(rx, ry, 3.8, 0, Math.PI * 2);
      ctx.fillStyle = team.primary;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    const px = localCar.x * scale + offsetX;
    const py = localCar.z * scale + offsetY;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(localCar.heading);
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 4.5);
    ctx.lineTo(0, 2.2);
    ctx.lineTo(-4.5, 4.5);
    ctx.closePath();
    ctx.fillStyle = localTeamColor;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.restore();
  }

  runIntroSplash() {
    if (!this.introSplash) return;
    setTimeout(() => {
      this.introSplash.classList.add('fade-out');
      setTimeout(() => {
        this.introSplash.classList.add('hidden');
      }, 900);
    }, 1600);
  }

  showLoadingTransition(onReady, durationMs = 2000) {
    if (!this.loadingScreen) {
      onReady?.();
      return;
    }
    this.isTransitioning = true;
    this.loadingScreen.classList.remove('hidden', 'fade-out');

    this.loadingBarFill.classList.remove('animate');
    void this.loadingBarFill.offsetWidth;
    this.loadingBarFill.classList.add('animate');

    setTimeout(() => {
      onReady?.();
    }, Math.max(100, durationMs - 220));

    setTimeout(() => {
      this.loadingScreen.classList.add('fade-out');
      setTimeout(() => {
        this.loadingScreen.classList.add('hidden');
        this.isTransitioning = false;
      }, 260);
    }, durationMs);
  }

  stopFinishAnimation() {
    if (this.finishFxRaf) {
      cancelAnimationFrame(this.finishFxRaf);
      this.finishFxRaf = null;
    }
    this.confetti = [];
    this.fireworks = [];
    if (this.finishFxCtx && this.finishFxCanvas) {
      this.finishFxCtx.clearRect(0, 0, this.finishFxCanvas.width, this.finishFxCanvas.height);
    }
  }

  _spawnFireworkBurst(x, y, palette) {
    const colorA = palette[Math.floor(Math.random() * palette.length)];
    const colorB = palette[Math.floor(Math.random() * palette.length)];
    const count = 26;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.16;
      const spd = 2.6 + Math.random() * 4.4;
      this.fireworks.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.8,
        size: 3.5 + Math.random() * 3.5,
        life: 0,
        maxLife: 38 + Math.random() * 24,
        color: i % 2 === 0 ? colorA : colorB
      });
    }
  }

  _startFinishCanvasFx(position, teamColor) {
    this.stopFinishAnimation();
    const canvas = this.finishFxCanvas;
    const ctx = this.finishFxCtx;
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const isPodium = position <= 3;
    const isWin = position === 1;
    const palette = isPodium
      ? [teamColor || '#dc2626', '#f59e0b', '#ffffff', '#22c55e', '#38bdf8', '#f43f5e']
      : [teamColor || '#dc2626', '#f59e0b', '#ffffff', '#94a3b8'];
    const count = isWin ? 140 : isPodium ? 105 : 65;

    this.confetti = [];
    this.fireworks = [];
    for (let i = 0; i < count; i++) {
      this.confetti.push({
        x: Math.random() * canvas.width,
        y: Math.random() * -canvas.height,
        w: 6 + Math.random() * 9,
        h: 9 + Math.random() * 12,
        vy: 2.2 + Math.random() * 3.8,
        vx: (Math.random() - 0.5) * 2.6,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.2,
        color: palette[i % palette.length]
      });
    }

    // Immediate opening fireworks salvo on the sides of the podium!
    this._spawnFireworkBurst(canvas.width * 0.18, canvas.height * 0.28, palette);
    this._spawnFireworkBurst(canvas.width * 0.82, canvas.height * 0.28, palette);
    if (isWin) {
      this._spawnFireworkBurst(canvas.width * 0.5, canvas.height * 0.16, palette);
    }

    let frame = 0;
    const burstEvery = isWin ? 34 : isPodium ? 48 : 72;

    const tick = () => {
      frame++;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (frame % burstEvery === 0) {
        const side = Math.random() > 0.5 ? (0.08 + Math.random() * 0.22) : (0.7 + Math.random() * 0.22);
        const by = 0.14 + Math.random() * 0.34;
        this._spawnFireworkBurst(canvas.width * side, canvas.height * by, palette);
      }

      // Draw confetti & streamers
      for (const p of this.confetti) {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        if (p.y > canvas.height + 24) {
          p.y = -20;
          p.x = Math.random() * canvas.width;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
        ctx.restore();
      }

      // Draw crisp geometric fireworks bursts
      for (let i = this.fireworks.length - 1; i >= 0; i--) {
        const fw = this.fireworks[i];
        fw.life++;
        if (fw.life >= fw.maxLife) {
          this.fireworks.splice(i, 1);
          continue;
        }
        fw.x += fw.vx;
        fw.y += fw.vy;
        fw.vy += 0.09;
        fw.vx *= 0.975;
        const alpha = 1 - fw.life / fw.maxLife;
        const sz = fw.size * (0.4 + alpha * 0.7);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = fw.color;
        ctx.fillRect(fw.x - sz * 0.5, fw.y - sz * 0.5, sz, sz);
      }
      ctx.globalAlpha = 1;

      this.finishFxRaf = requestAnimationFrame(tick);
    };
    this.finishFxRaf = requestAnimationFrame(tick);
  }

  showEntry() {
    this.stopFinishAnimation();
    this.setWrongWay(false);
    this.setTurnAlert(null);
    if (this.deviceScreen) this.deviceScreen.classList.add('hidden');
    this.startScreen.classList.remove('hidden');
    this.lobbyScreen.classList.add('hidden');
    this.voteScreen.classList.add('hidden');
    this.finishScreen.classList.add('hidden');
    this.hudRoot.classList.add('hidden');
    this.countdownOverlay.classList.add('hidden');
  }

  showLobby() {
    this.stopFinishAnimation();
    this.setWrongWay(false);
    this.setTurnAlert(null);
    if (this.deviceScreen) this.deviceScreen.classList.add('hidden');
    this.startScreen.classList.add('hidden');
    this.lobbyScreen.classList.remove('hidden');
    this.voteScreen.classList.add('hidden');
    this.finishScreen.classList.add('hidden');
    this.hudRoot.classList.add('hidden');
    this.countdownOverlay.classList.add('hidden');
  }

  showVoting() {
    this.stopFinishAnimation();
    this.setWrongWay(false);
    this.setTurnAlert(null);
    if (this.deviceScreen) this.deviceScreen.classList.add('hidden');
    this.clearVoteRouletteStyles();
    this.startScreen.classList.add('hidden');
    this.lobbyScreen.classList.add('hidden');
    this.voteScreen.classList.remove('hidden');
    this.voteWinnerBanner.classList.add('hidden');
    this.finishScreen.classList.add('hidden');
    this.hudRoot.classList.add('hidden');
    this.countdownOverlay.classList.add('hidden');
  }

  showGame() {
    this.stopFinishAnimation();
    this.setTurnAlert(null);
    this.lastMyRank = null;
    this.startScreen.classList.add('hidden');
    this.lobbyScreen.classList.add('hidden');
    this.voteScreen.classList.add('hidden');
    this.finishScreen.classList.add('hidden');
    this.hudRoot.classList.remove('hidden');
  }

  showFinish({ position, circuitName, players, myId, teamColor, totalTimeSec = 0, bestLapSec = null }) {
    const isWin = position === 1;
    const isPodium = position <= 3;
    this.setWrongWay(false);
    this.setTurnAlert(null);
    this._lastFinishHtml = '';
    this._lastPodiumKey = '';
    this.finishScreen.classList.remove('hidden');

    this.finishCard.classList.remove('is-win', 'is-lose');
    void this.finishCard.offsetWidth;
    this.finishCard.classList.add(isPodium ? 'is-win' : 'is-lose');

    this.finishStatusPill.textContent = isWin ? '★ CHAMPION' : isPodium ? `PODIUM P${position}` : 'FINISHED';
    this.finishHeadlineEl.textContent = isWin
      ? 'P1 • GRAND PRIX WINNER!'
      : isPodium
        ? `P${position} • PODIUM FINISH!`
        : `CHECKERED FLAG • P${position}`;
    this.finishCircuitEl.textContent = isWin
      ? `${circuitName} — Unstoppable Drive!`
      : isPodium
        ? `${circuitName} — Champagne on the Podium!`
        : `${circuitName} — Great Race, Push Again!`;

    if (this.finishStatPosEl) this.finishStatPosEl.textContent = `P${position}`;
    if (this.finishStatTimeEl) this.finishStatTimeEl.textContent = this.formatTime(totalTimeSec);
    if (this.finishStatBestLapEl) {
      this.finishStatBestLapEl.textContent = bestLapSec != null ? this.formatTime(bestLapSec) : '--:--.-';
    }

    this.renderFinishList(players, myId);
    this._startFinishCanvasFx(position, teamColor);
  }

  setWrongWay(active, secondsRemaining = 5) {
    if (!this.wrongWayBanner) return;
    if (!active) {
      if (!this.wrongWayBanner.classList.contains('hidden')) {
        this.wrongWayBanner.classList.add('hidden');
      }
      this._lastWrongWaySec = -1;
      return;
    }
    this.wrongWayBanner.classList.remove('hidden');
    const sec = Math.max(1, Math.ceil(secondsRemaining));
    if (sec !== this._lastWrongWaySec) {
      this._lastWrongWaySec = sec;
      if (this.wrongWayTimerEl) {
        this.wrongWayTimerEl.textContent = `AUTO RESET IN ${sec}s — TURN AROUND!`;
      }
    }
  }

  setTurnAlert(turn) {
    if (!this.turnAlertEl) return;
    if (!turn) {
      if (this._lastTurnKey !== '') {
        this._lastTurnKey = '';
        this.turnAlertEl.classList.add('hidden');
      }
      return;
    }

    const key = `${turn.dir}:${turn.severity}:${turn.distanceM}:${turn.brakeHint ? 1 : 0}`;
    if (key === this._lastTurnKey) return;
    this._lastTurnKey = key;

    const isLeft = turn.dir === 'LEFT';
    const isHairpin = turn.severity === 'HAIRPIN';
    const isUrgent = isHairpin || turn.severity === 'SHARP' || turn.brakeHint;

    const icon = isHairpin
      ? (isLeft ? '↩' : '↪')
      : (isLeft ? '↰' : '↱');
    const prefix = isHairpin
      ? 'HAIRPIN'
      : turn.severity === 'SHARP'
        ? 'SHARP'
        : turn.severity === 'FAST'
          ? 'FAST'
          : 'TURN';

    this.turnAlertEl.classList.remove('hidden');
    this.turnAlertEl.classList.toggle('urgent', isUrgent);
    if (this.turnAlertIconEl) this.turnAlertIconEl.textContent = icon;
    if (this.turnAlertLabelEl) this.turnAlertLabelEl.textContent = `${prefix} ${turn.dir}`;
    if (this.turnAlertDistEl) this.turnAlertDistEl.textContent = turn.distanceM > 0 ? `${turn.distanceM}m` : 'NOW';
    if (this.turnAlertBrakeEl) this.turnAlertBrakeEl.classList.toggle('hidden', !turn.brakeHint);
  }

  setGfxLabel(mode) {
    const labelMap = { perf: 'PERF', balanced: 'BALANCED', high: 'HIGH' };
    const shortMap = { perf: 'PERF', balanced: 'BAL', high: 'HIGH' };
    if (this.lobbyGfxBtn) this.lobbyGfxBtn.textContent = `GFX: ${labelMap[mode] || 'BALANCED'}`;
    if (this.hudGfxBtn) this.hudGfxBtn.textContent = shortMap[mode] || 'BAL';
  }

  showLobbyToast(message) {
    if (!this.lobbyToastEl) return;
    this.lobbyToastEl.textContent = message;
    this.lobbyToastEl.classList.remove('hidden');
    if (this.lobbyToastTimer) clearTimeout(this.lobbyToastTimer);
    this.lobbyToastTimer = setTimeout(() => {
      this.lobbyToastEl.classList.add('hidden');
    }, 2600);
  }

  setJoinError(message) {
    if (!this.joinErrorEl) return;
    if (!message) {
      this.joinErrorEl.classList.add('hidden');
      this.joinErrorEl.textContent = '';
    } else {
      this.joinErrorEl.textContent = message;
      this.joinErrorEl.classList.remove('hidden');
    }
  }

  renderFinishList(players, myId) {
    const sorted = this._sortStandings(players);

    const podiumKey = sorted.slice(0, 3).map((p) => `${p.id}:${p.finished}:${p.finishTime}:${p.lap}:${p.teamId}`).join('|');
    if (podiumKey !== this._lastPodiumKey) {
      this._lastPodiumKey = podiumKey;
      for (let i = 0; i < 3; i++) {
        const slot = this.podiumEls[i];
        const p = sorted[i];
        if (!slot) continue;
        if (p) {
          const team = getTeamById(p.teamId);
          slot.driver.textContent = `${p.name}${p.id === myId ? ' (You)' : ''}`;
          slot.time.textContent = p.finished && p.finishTime != null
            ? `${team.short} • ${this.formatTime(p.finishTime)}`
            : `${team.short} • RACING (L${p.lap})`;
          slot.stripe.style.background = team.primary;
        } else {
          slot.driver.textContent = '—';
          slot.time.textContent = 'NO DRIVER';
          slot.stripe.style.background = '#333945';
        }
      }
    }

    const winnerTime = sorted[0]?.finished ? sorted[0].finishTime : null;
    let html = '';
    sorted.forEach((p, idx) => {
      const team = getTeamById(p.teamId);
      const isMe = p.id === myId;
      const safeName = String(p.name).replace(/[<>&"]/g, '');
      const rankClass = idx === 0 ? 'p1' : idx === 1 ? 'p2' : idx === 2 ? 'p3' : '';
      let chipHtml = '';
      if (idx === 0 && p.finished) chipHtml = '<span class="finish-status-chip champ">WINNER</span>';
      else if (idx < 3 && p.finished) chipHtml = '<span class="finish-status-chip pod">PODIUM</span>';

      let statusStr = `RACING • L${p.lap}`;
      if (p.finished && p.finishTime != null) {
        if (idx === 0 || winnerTime == null) {
          statusStr = this.formatTime(p.finishTime);
        } else {
          const gap = Math.max(0, p.finishTime - winnerTime);
          statusStr = `${this.formatTime(p.finishTime)} (+${gap.toFixed(1)}s)`;
        }
      }
      html += `
        <div class="lobby-player-row ${isMe ? 'me' : ''}">
          <div class="lobby-player-left">
            <span class="rank-pill ${rankClass}">P${idx + 1}</span>
            <span class="lb-dot" style="background:${team.primary}"></span>
            <span class="team-tag">${team.short}</span>
            <span>${safeName}${isMe ? ' (You)' : ''}</span>
            ${chipHtml}
          </div>
          <span class="lb-meta">${statusStr}</span>
        </div>
      `;
    });
    if (html !== this._lastFinishHtml) {
      this._lastFinishHtml = html;
      this.finishResultsEl.innerHTML = html;
    }
  }

  updateLobby({ roomCode, players, myId, hostId, isReady, isOnline, totalLaps, onKick }) {
    this.lobbyRoomCodeEl.textContent = roomCode;
    this.lobbyPlayerCountEl.textContent = players.length;

    this.lobbyNetTagEl.textContent = isOnline ? 'ONLINE' : 'SOLO';
    this.lobbyNetTagEl.classList.toggle('online', isOnline);

    const isHost = !isOnline || myId === hostId;
    this.lobbyStartBtn.classList.toggle('hidden', !isHost);
    this.lobbyWaitNote.classList.toggle('hidden', isHost);

    if (isHost) {
      const otherDrivers = players.filter((p) => p.id !== hostId);
      const readyOthers = otherDrivers.filter((p) => p.ready).length;
      const canStart = otherDrivers.length === 0 || readyOthers === otherDrivers.length;
      this.lobbyStartBtn.disabled = !canStart;
      this.lobbyStartBtn.textContent = canStart
        ? 'START RACE'
        : `WAIT READY (${readyOthers}/${otherDrivers.length})`;
    }

    this.lapsSelect.value = String(totalLaps);
    this.lapsSelect.disabled = !isHost;

    this.lobbyReadyBtn.textContent = isReady ? 'READY ✓' : 'READY UP';
    this.lobbyReadyBtn.classList.toggle('is-ready', isReady);

    this.lobbyPlayerListEl.innerHTML = '';
    for (const p of players) {
      const team = getTeamById(p.teamId);
      const isMe = p.id === myId;
      const pIsHost = p.id === hostId;
      const safeName = String(p.name).replace(/[<>&"]/g, '');

      const row = document.createElement('div');
      row.className = `lobby-player-row ${isMe ? 'me' : ''}`;
      row.innerHTML = `
        <div class="lobby-player-left">
          <span class="lb-dot" style="background:${team.primary}"></span>
          <span class="team-tag">${team.short}</span>
          <span>${safeName}${isMe ? ' (You)' : ''}</span>
          ${pIsHost ? '<span class="host-tag">HOST</span>' : ''}
        </div>
        <div class="dock-row-right">
          <span class="ready-pill ${p.ready ? 'ready' : ''}">${p.ready ? 'READY' : 'WAITING'}</span>
        </div>
      `;

      // Host can KICK any other player directly from the lobby list!
      if (isHost && !isMe && onKick) {
        const kickBtn = document.createElement('button');
        kickBtn.className = 'kick-btn';
        kickBtn.textContent = 'KICK';
        kickBtn.title = `Kick ${safeName}`;
        kickBtn.addEventListener('click', () => onKick(p.id, safeName));
        row.querySelector('.dock-row-right').appendChild(kickBtn);
      }

      this.lobbyPlayerListEl.appendChild(row);
    }
  }

  setCountdown(lightsLit, text, isGo = false) {
    if (lightsLit < 0) {
      this.countdownOverlay.classList.add('hidden');
      return;
    }
    this.countdownOverlay.classList.remove('hidden');
    this.countdownText.textContent = text;
    this.f1Lights.forEach((el, idx) => {
      el.classList.remove('lit', 'go');
      if (isGo) el.classList.add('go');
      else if (idx < lightsLit) el.classList.add('lit');
    });
  }

  setAudioIcon(enabled) {
    this.audioBtn.textContent = enabled ? 'SFX' : 'MUTE';
    this.audioBtn.classList.toggle('active-toggle', enabled);
  }

  setMusicIcon(enabled) {
    this.musicBtn.textContent = enabled ? 'BGM' : 'NO BGM';
    this.musicBtn.classList.toggle('active-toggle', enabled);
  }

  setLineIcon(enabled) {
    this.lineBtn.textContent = enabled ? 'LINE' : 'NO LINE';
    this.lineBtn.classList.toggle('active-toggle', enabled);
  }

  flashCrash() {
    if (!this.crashFlashEl) return;
    this.crashFlashEl.classList.add('show');
    if (this.crashFlashTimeout) clearTimeout(this.crashFlashTimeout);
    this.crashFlashTimeout = setTimeout(() => {
      this.crashFlashEl.classList.remove('show');
    }, 170);
  }

  setNetStatus(status, roomCode) {
    this.roomEl.textContent = roomCode;
    if (status === 'online') {
      this.netStatusEl.textContent = 'ROOM • ONLINE';
      this.netStatusEl.style.color = '#22c55e';
    } else if (status === 'connecting') {
      this.netStatusEl.textContent = 'ROOM • CONNECTING';
      this.netStatusEl.style.color = '#f59e0b';
    } else {
      this.netStatusEl.textContent = 'ROOM • SOLO';
      this.netStatusEl.style.color = '#94a3b8';
    }
  }

  showToast(message) {
    this.bankToastEl.textContent = message;
    this.bankToastEl.classList.add('show');
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toastTimeout = setTimeout(() => {
      this.bankToastEl.classList.remove('show');
    }, 1500);
  }

  // Strictly monotonic sorting:
  // 1) Finished players ordered by exact finishTime ascending
  // 2) Active racers ordered by continuous monotonic raceProgress descending!
  _sortStandings(players) {
    return [...players].sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTime ?? 9999) - (b.finishTime ?? 9999);
      if (a.finished) return -1;
      if (b.finished) return 1;
      const ra = a.raceProgress ?? ((a.lap - 1) + (a.progress || 0));
      const rb = b.raceProgress ?? ((b.lap - 1) + (b.progress || 0));
      return rb - ra;
    });
  }

  updateLeaderboard(players, myId) {
    const sorted = this._sortStandings(players);
    this.lbCountEl.textContent = sorted.length;

    const myNewRank = sorted.findIndex((p) => p.id === myId) + 1;
    let deltaClass = '';
    if (myNewRank > 0 && this.lastMyRank != null && sorted.length > 1) {
      if (myNewRank < this.lastMyRank) {
        deltaClass = 'delta-up';
        this.showToast(`▲ OVERTAKE! NOW P${myNewRank}`);
      } else if (myNewRank > this.lastMyRank) {
        deltaClass = 'delta-down';
      }
    }
    if (myNewRank > 0) this.lastMyRank = myNewRank;

    let html = '';
    sorted.slice(0, 10).forEach((p, idx) => {
      const team = getTeamById(p.teamId);
      const isMe = p.id === myId;
      const safeName = String(p.name).replace(/[<>&"]/g, '');
      const posClass = idx === 0 ? 'p1' : idx === 1 ? 'p2' : idx === 2 ? 'p3' : '';
      const rowExtra = idx === 0 && !isMe ? 'p1-row' : '';
      const rightLabel = p.finished ? '<span class="fin-tag">FIN</span>' : `L${p.lap}`;
      html += `
        <div class="lb-row ${rowExtra} ${isMe ? `me ${deltaClass}` : ''}">
          <span class="lb-name">
            <span class="lb-pos ${posClass}">${idx + 1}</span>
            <span class="lb-dot" style="background:${team.primary}"></span>
            ${safeName}
          </span>
          <span class="lb-meta">${team.short} • ${rightLabel}</span>
        </div>
      `;
    });
    if (html !== this._lastLbHtml) {
      this._lastLbHtml = html;
      this.lbListEl.innerHTML = html;
    }
    return sorted;
  }

  formatTime(sec) {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    const mStr = String(mins).padStart(2, '0');
    const sStr = rem.toFixed(1).padStart(4, '0');
    return `${mStr}:${sStr}`;
  }

  update({ speedKmh, forwardSpeed, throttleOn, brakeOn, nitro = 100, nitroActive = false, lap, totalLaps, raceTimeSec, lapTimeSec }) {
    const speedRounded = Math.round(speedKmh);
    if (speedRounded !== this._lastSpeed) {
      this._lastSpeed = speedRounded;
      this.speedEl.textContent = speedRounded;
    }

    let gearLabel = 'N';
    let rpmRatio = 0.05;
    if (forwardSpeed < -0.5) {
      gearLabel = 'R';
      rpmRatio = Math.min(0.85, Math.abs(speedKmh) / 70);
    } else if (speedRounded >= 2) {
      const gearBounds = [0, 58, 102, 145, 186, 224, 260, 290, 330];
      let gearNum = 1;
      for (let g = 1; g <= 8; g++) {
        if (speedKmh <= gearBounds[g] || g === 8) {
          gearNum = g;
          const lo = gearBounds[g - 1];
          const hi = gearBounds[g];
          rpmRatio = Math.max(0.28, Math.min(1, (speedKmh - lo) / Math.max(1, hi - lo)));
          break;
        }
      }
      gearLabel = String(gearNum);
    } else if (throttleOn) {
      rpmRatio = 0.45;
    }

    const rpm = Math.round((4000 + rpmRatio * 8500) / 50) * 50;
    if (gearLabel !== this._lastGear) {
      this._lastGear = gearLabel;
      this.gearEl.textContent = gearLabel;
    }
    if (rpm !== this._lastRpm) {
      this._lastRpm = rpm;
      this.rpmEl.textContent = rpm.toLocaleString('en-US');
    }

    const litCount = Math.round(rpmRatio * 15);
    if (litCount !== this._lastLitCount) {
      this._lastLitCount = litCount;
      for (let i = 0; i < 15; i++) {
        const led = this.rpmLeds[i];
        if (i < litCount) {
          led.className = i < 5 ? 'rpm-led on-green' : i < 10 ? 'rpm-led on-red' : 'rpm-led on-blue';
        } else {
          led.className = 'rpm-led';
        }
      }
    }

    if (throttleOn !== this._lastThr) {
      this._lastThr = throttleOn;
      this.throttleBarEl.style.height = throttleOn ? '100%' : '0%';
    }
    if (brakeOn !== this._lastBrk) {
      this._lastBrk = brakeOn;
      this.brakeBarEl.style.height = brakeOn ? '100%' : '0%';
    }

    const lapStr = `${Math.min(lap, totalLaps)}/${totalLaps}`;
    if (lapStr !== this._lastLapText) {
      this._lastLapText = lapStr;
      this.lapEl.textContent = Math.min(lap, totalLaps);
      this.totalLapsEl.textContent = totalLaps;
    }
    const raceStr = this.formatTime(raceTimeSec);
    if (raceStr !== this._lastRaceTimeText) {
      this._lastRaceTimeText = raceStr;
      this.raceTimeEl.textContent = raceStr;
    }
    const lapTimeStr = this.formatTime(lapTimeSec);
    if (lapTimeStr !== this._lastLapTimeText) {
      this._lastLapTimeText = lapTimeStr;
      this.lapTimeEl.textContent = lapTimeStr;
    }

    const nPct = Math.round(nitro);
    if (nPct !== this._lastNitroPct && this.nitroFillEl && this.nitroPctEl) {
      this._lastNitroPct = nPct;
      this.nitroFillEl.style.width = `${nPct}%`;
      this.nitroPctEl.textContent = `${nPct}%`;
    }
    if (nitroActive !== this._lastNitroFiring && this.nitroFillEl) {
      this._lastNitroFiring = nitroActive;
      this.nitroFillEl.classList.toggle('firing', Boolean(nitroActive));
    }
  }
}
