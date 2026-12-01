import { getTeamById } from '../data/f1Teams.js';

export class HUD {
  constructor() {
    this.startScreen = document.getElementById('start-screen');
    this.lobbyScreen = document.getElementById('lobby-screen');
    this.finishScreen = document.getElementById('finish-screen');
    this.hudRoot = document.getElementById('hud');

    // Car Preview badge
    this.previewTeamBar = document.getElementById('preview-team-bar');
    this.previewTeamName = document.getElementById('preview-team-name');

    // Lobby controls & Circuit Preview
    this.lobbyRoomCodeEl = document.getElementById('lobby-room-code');
    this.lobbyNetTagEl = document.getElementById('lobby-net-tag');
    this.lobbyGfxBtn = document.getElementById('lobby-gfx-btn');
    this.hudGfxBtn = document.getElementById('btn-gfx');
    this.lobbyToastEl = document.getElementById('lobby-toast');
    this.lobbyToastTimer = null;
    this.lobbyPlayerCountEl = document.getElementById('lobby-player-count');
    this.lobbyPlayerListEl = document.getElementById('lobby-player-list');
    this.lobbyReadyBtn = document.getElementById('lobby-ready-btn');
    this.lobbyStartBtn = document.getElementById('lobby-start-btn');
    this.lobbyWaitNote = document.getElementById('lobby-wait-note');
    this.circuitSelect = document.getElementById('select-circuit');
    this.lapsSelect = document.getElementById('select-laps');

    this.cpCanvas = document.getElementById('circuit-preview');
    this.cpCtx = this.cpCanvas.getContext('2d');
    this.cpCountryEl = document.getElementById('cp-country');
    this.cpNameEl = document.getElementById('cp-name');
    this.cpLengthEl = document.getElementById('cp-length');
    this.cpTurnsEl = document.getElementById('cp-turns');
    this.cpLapsEl = document.getElementById('cp-laps');

    // Intro & 2s Loading Screen
    this.introSplash = document.getElementById('intro-splash');
    this.loadingScreen = document.getElementById('loading-screen');
    this.loadingBarFill = document.getElementById('loading-bar-fill');
    this.isTransitioning = false;

    // Entry error banner
    this.joinErrorEl = document.getElementById('join-error');

    // Finish screen + Top-3 Podium + Win/Lose FX Canvas
    this.finishCard = document.getElementById('finish-card');
    this.finishStatusPill = document.getElementById('finish-status-pill');
    this.finishHeadlineEl = document.getElementById('finish-headline');
    this.finishCircuitEl = document.getElementById('finish-circuit-name');
    this.finishResultsEl = document.getElementById('finish-results-list');
    this.finishFxCanvas = document.getElementById('finish-fx-canvas');
    this.finishFxCtx = this.finishFxCanvas.getContext('2d');
    this.finishFxRaf = null;
    this.confetti = [];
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

    // Minimap
    this.minimapCanvas = document.getElementById('minimap');
    this.minimapCtx = this.minimapCanvas.getContext('2d');
    this.mapBounds = null;
    this.mapPoints = [];

    this.toastTimeout = null;
    this.crashFlashTimeout = null;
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
        y: s.z * scale + offsetY,
        elev: s.y || 0
      }))
    };
  }

  initMinimap(samples, circuit, totalLaps) {
    const res = this._projectPointsToCanvas(samples, this.minimapCanvas.width, this.minimapCanvas.height, 14);
    this.mapBounds = res.bounds;
    this.mapPoints = res.points;
    if (circuit) {
      this.drawCircuitPreview(samples, circuit, totalLaps);
    }
  }

  drawCircuitPreview(samples, circuit, totalLaps) {
    this.cpCountryEl.textContent = circuit.country;
    this.cpNameEl.textContent = circuit.name;
    this.cpLengthEl.textContent = circuit.lengthKm || '';
    this.cpTurnsEl.textContent = `${circuit.turns || 14} Turns`;
    this.cpLapsEl.textContent = `${totalLaps} ${totalLaps === 1 ? 'Lap' : 'Laps'}`;

    const ctx = this.cpCtx;
    const w = this.cpCanvas.width;
    const h = this.cpCanvas.height;

    ctx.fillStyle = '#14161a';
    ctx.fillRect(0, 0, w, h);

    const { points } = this._projectPointsToCanvas(samples, w, h, 18);
    if (points.length === 0) return;

    // Outer base track silhouette
    ctx.beginPath();
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.strokeStyle = '#3b4250';
    ctx.lineWidth = 8;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Crisp racing line
    ctx.strokeStyle = '#f5f7fa';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Highlight Suzuka overpass bridge cleanly
    if (circuit.hasOverpass) {
      ctx.beginPath();
      let started = false;
      for (const p of points) {
        if (p.elev > 3.5) {
          if (!started) {
            ctx.moveTo(p.x, p.y);
            started = true;
          } else {
            ctx.lineTo(p.x, p.y);
          }
        } else {
          started = false;
        }
      }
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    // Start/Finish marker + forward direction arrow
    const s0 = points[0];
    const s1 = points[Math.min(10, points.length - 1)];
    const ang = Math.atan2(s1.y - s0.y, s1.x - s0.x);

    ctx.save();
    ctx.translate(s0.x, s0.y);
    ctx.rotate(ang);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-3, -6, 6, 12);
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(5, -4);
    ctx.lineTo(5, 4);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
  }

  drawMinimap(localCar, localTeamColor, remoteCars) {
    if (!this.mapBounds) return;
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;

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

  // Crisp 2-second LOADING screen on every major section transition
  showLoadingTransition(onReady, durationMs = 2000) {
    if (!this.loadingScreen) {
      onReady?.();
      return;
    }
    this.isTransitioning = true;
    this.loadingScreen.classList.remove('hidden', 'fade-out');

    // Restart solid bar animation cleanly
    this.loadingBarFill.classList.remove('animate');
    void this.loadingBarFill.offsetWidth;
    this.loadingBarFill.classList.add('animate');

    // Swap screen halfway/right before reveal so there is zero flicker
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
    if (this.finishFxCtx && this.finishFxCanvas) {
      this.finishFxCtx.clearRect(0, 0, this.finishFxCanvas.width, this.finishFxCanvas.height);
    }
  }

  _startFinishCanvasFx(isWin, teamColor) {
    this.stopFinishAnimation();
    const canvas = this.finishFxCanvas;
    const ctx = this.finishFxCtx;
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const winPalette = [teamColor || '#dc2626', '#f59e0b', '#ffffff', '#22c55e', '#38bdf8'];
    const losePalette = ['#dc2626', '#475569', '#1e293b'];
    const palette = isWin ? winPalette : losePalette;
    const count = isWin ? 95 : 42;

    this.confetti = [];
    for (let i = 0; i < count; i++) {
      this.confetti.push({
        x: Math.random() * canvas.width,
        y: Math.random() * -canvas.height,
        w: isWin ? (7 + Math.random() * 8) : (4 + Math.random() * 4),
        h: isWin ? (10 + Math.random() * 10) : (18 + Math.random() * 24),
        vy: isWin ? (2.2 + Math.random() * 3.8) : (4.5 + Math.random() * 3.5),
        vx: isWin ? ((Math.random() - 0.5) * 2.4) : -0.6,
        rot: Math.random() * Math.PI * 2,
        vrot: isWin ? ((Math.random() - 0.5) * 0.16) : 0,
        color: palette[i % palette.length]
      });
    }

    const tick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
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
      this.finishFxRaf = requestAnimationFrame(tick);
    };
    this.finishFxRaf = requestAnimationFrame(tick);
  }

  showEntry() {
    this.stopFinishAnimation();
    this.startScreen.classList.remove('hidden');
    this.lobbyScreen.classList.add('hidden');
    this.finishScreen.classList.add('hidden');
    this.hudRoot.classList.add('hidden');
    this.countdownOverlay.classList.add('hidden');
  }

  showLobby() {
    this.stopFinishAnimation();
    this.startScreen.classList.add('hidden');
    this.lobbyScreen.classList.remove('hidden');
    this.finishScreen.classList.add('hidden');
    this.hudRoot.classList.add('hidden');
    this.countdownOverlay.classList.add('hidden');
  }

  showGame() {
    this.stopFinishAnimation();
    this.startScreen.classList.add('hidden');
    this.lobbyScreen.classList.add('hidden');
    this.finishScreen.classList.add('hidden');
    this.hudRoot.classList.remove('hidden');
  }

  showFinish({ position, circuitName, players, myId, teamColor }) {
    const isWin = position === 1;
    this.finishScreen.classList.remove('hidden');

    // Reset & trigger win or lose CSS animation cleanly
    this.finishCard.classList.remove('is-win', 'is-lose');
    void this.finishCard.offsetWidth;
    this.finishCard.classList.add(isWin ? 'is-win' : 'is-lose');

    this.finishStatusPill.textContent = isWin ? 'VICTORY' : 'DEFEAT';
    this.finishHeadlineEl.textContent = isWin ? 'P1 • GRAND PRIX WINNER!' : `FINISHED P${position}`;
    this.finishCircuitEl.textContent = isWin
      ? `${circuitName} — Champion of the Race!`
      : `${circuitName} — Push harder next race!`;

    this.renderFinishList(players, myId);
    this._startFinishCanvasFx(isWin, teamColor);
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

    // Update live Top-3 Podium (1ST, 2ND, 3RD)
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

    const winnerTime = sorted[0]?.finished ? sorted[0].finishTime : null;
    let html = '';
    sorted.forEach((p, idx) => {
      const team = getTeamById(p.teamId);
      const isMe = p.id === myId;
      const safeName = String(p.name).replace(/[<>&"]/g, '');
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
            <span class="lb-pos">P${idx + 1}</span>
            <span class="lb-dot" style="background:${team.primary}"></span>
            <span class="team-tag">${team.short}</span>
            <span>${safeName}${isMe ? ' (You)' : ''}</span>
          </div>
          <span class="lb-meta">${statusStr}</span>
        </div>
      `;
    });
    this.finishResultsEl.innerHTML = html;
  }

  updateLobby({ roomCode, players, myId, hostId, isReady, isOnline, circuitId, totalLaps }) {
    this.lobbyRoomCodeEl.textContent = roomCode;
    this.lobbyPlayerCountEl.textContent = players.length;

    this.lobbyNetTagEl.textContent = isOnline ? 'ONLINE' : 'SOLO';
    this.lobbyNetTagEl.classList.toggle('online', isOnline);

    const isHost = !isOnline || myId === hostId;
    this.lobbyStartBtn.classList.toggle('hidden', !isHost);
    this.lobbyWaitNote.classList.toggle('hidden', isHost);

    // Host can ONLY start when all OTHER drivers in the room are READY!
    if (isHost) {
      const otherDrivers = players.filter((p) => p.id !== hostId);
      const readyOthers = otherDrivers.filter((p) => p.ready).length;
      const canStart = otherDrivers.length === 0 || readyOthers === otherDrivers.length;
      this.lobbyStartBtn.disabled = !canStart;
      this.lobbyStartBtn.textContent = canStart
        ? 'START RACE'
        : `WAIT READY (${readyOthers}/${otherDrivers.length})`;
    }

    this.circuitSelect.value = circuitId;
    this.lapsSelect.value = String(totalLaps);
    this.circuitSelect.disabled = !isHost;
    this.lapsSelect.disabled = !isHost;
    this.cpLapsEl.textContent = `${totalLaps} ${totalLaps === 1 ? 'Lap' : 'Laps'}`;

    this.lobbyReadyBtn.textContent = isReady ? 'READY ✓' : 'READY UP';
    this.lobbyReadyBtn.classList.toggle('is-ready', isReady);

    let html = '';
    for (const p of players) {
      const team = getTeamById(p.teamId);
      const isMe = p.id === myId;
      const pIsHost = p.id === hostId;
      const safeName = String(p.name).replace(/[<>&"]/g, '');
      html += `
        <div class="lobby-player-row ${isMe ? 'me' : ''}">
          <div class="lobby-player-left">
            <span class="lb-dot" style="background:${team.primary}"></span>
            <span class="team-tag">${team.short}</span>
            <span>${safeName}${isMe ? ' (You)' : ''}</span>
            ${pIsHost ? '<span class="host-tag">HOST</span>' : ''}
          </div>
          <span class="ready-pill ${p.ready ? 'ready' : ''}">${pIsHost && !p.ready ? 'HOST' : (p.ready ? 'READY' : 'WAITING')}</span>
        </div>
      `;
    }
    this.lobbyPlayerListEl.innerHTML = html;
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

  _sortStandings(players) {
    return [...players].sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTime ?? 9999) - (b.finishTime ?? 9999);
      if (a.finished) return -1;
      if (b.finished) return 1;
      if (b.lap !== a.lap) return b.lap - a.lap;
      return (b.progress || 0) - (a.progress || 0);
    });
  }

  updateLeaderboard(players, myId) {
    const sorted = this._sortStandings(players);
    this.lbCountEl.textContent = sorted.length;

    let html = '';
    sorted.slice(0, 10).forEach((p, idx) => {
      const team = getTeamById(p.teamId);
      const isMe = p.id === myId;
      const safeName = String(p.name).replace(/[<>&"]/g, '');
      const rightLabel = p.finished ? 'FIN' : `L${p.lap}`;
      html += `
        <div class="lb-row ${isMe ? 'me' : ''}">
          <span class="lb-name">
            <span class="lb-pos">${idx + 1}</span>
            <span class="lb-dot" style="background:${team.primary}"></span>
            ${safeName}
          </span>
          <span class="lb-meta">${team.short} • ${rightLabel}</span>
        </div>
      `;
    });
    this.lbListEl.innerHTML = html;
    return sorted;
  }

  formatTime(sec) {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    const mStr = String(mins).padStart(2, '0');
    const sStr = rem.toFixed(1).padStart(4, '0');
    return `${mStr}:${sStr}`;
  }

  update({ speedKmh, forwardSpeed, throttleOn, brakeOn, lap, totalLaps, raceTimeSec, lapTimeSec }) {
    const speedRounded = Math.round(speedKmh);
    this.speedEl.textContent = speedRounded;

    // Realistic F1 8-speed gearbox + RPM telemetry (4,000 - 12,500 RPM)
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

    const rpm = Math.round(4000 + rpmRatio * 8500);
    this.gearEl.textContent = gearLabel;
    this.rpmEl.textContent = rpm.toLocaleString('en-US');

    // 15 F1 Shift LEDs: 1-5 Green, 6-10 Red, 11-15 Blue
    const litCount = Math.round(rpmRatio * 15);
    for (let i = 0; i < 15; i++) {
      const led = this.rpmLeds[i];
      led.className = 'rpm-led';
      if (i < litCount) {
        if (i < 5) led.classList.add('on-green');
        else if (i < 10) led.classList.add('on-red');
        else led.classList.add('on-blue');
      }
    }

    // Throttle & Brake pedal telemetry bars
    this.throttleBarEl.style.height = throttleOn ? '100%' : '0%';
    this.brakeBarEl.style.height = brakeOn ? '100%' : '0%';

    this.lapEl.textContent = Math.min(lap, totalLaps);
    this.totalLapsEl.textContent = totalLaps;
    this.raceTimeEl.textContent = this.formatTime(raceTimeSec);
    this.lapTimeEl.textContent = this.formatTime(lapTimeSec);
  }
}
