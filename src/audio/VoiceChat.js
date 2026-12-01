// Proximity Voice Chat powered by PeerJS WebRTC MediaStreams + Web Audio API distance attenuation.
// - Close players (<= 18m): loud & clear (100% volume)
// - Mid-range (18m -> 170m): smooth distance falloff
// - Very far (> 170m): softly audible radio floor (~8% volume)
// - In Lobby / Voting / Finish: clear 85% volume so drivers can chat freely!
export class VoiceChat {
  constructor({ onStatusChange } = {}) {
    this.onStatusChange = onStatusChange;
    this.ctx = null;
    this.peer = null;
    this.myPeerId = null;
    this.localStream = null;
    this.silentStream = null;

    this.enabled = false;   // User joined voice chat
    this.micMuted = true;   // Local mic muted/unmuted
    this.hasMic = false;

    // Map<remotePeerId, { playerId, call, audioEl, source, panner, gain }>
    this.peers = new Map();
    this.peerToPlayer = new Map();
    this.latestPlayers = [];
    this.myPlayerId = null;
  }

  _ensureAudioCtx() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  // Silent dummy stream allows listen-only players (no mic / mic denied) to still answer WebRTC calls!
  _getSilentStream() {
    if (this.silentStream) return this.silentStream;
    this._ensureAudioCtx();
    if (!this.ctx) return null;
    const dst = this.ctx.createMediaStreamDestination();
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    g.gain.value = 0;
    osc.connect(g);
    g.connect(dst);
    osc.start();
    this.silentStream = dst.stream;
    return this.silentStream;
  }

  attachPeer(peer, myPeerId) {
    if (this.peer === peer) return;
    this.disconnectCalls();
    this.peer = peer;
    this.myPeerId = myPeerId;
    if (!peer) return;

    peer.on('call', (call) => {
      if (this.peer !== peer) return;
      const answerStream = this.localStream || this._getSilentStream();
      if (!answerStream) return;
      try {
        call.answer(answerStream);
        this._registerCall(call.peer, call);
      } catch {
        // ignore call answer failure
      }
    });
  }

  async toggleVoice() {
    this._ensureAudioCtx();

    // If not yet in voice chat -> request mic (fallback to listen-only if denied) and connect to room peers
    if (!this.enabled) {
      this.enabled = true;
      try {
        if (navigator.mediaDevices?.getUserMedia) {
          this.localStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true
            },
            video: false
          });
          this.hasMic = true;
          this.micMuted = false;
        }
      } catch {
        this.hasMic = false;
        this.micMuted = true;
      }

      // Re-initiate outgoing calls with our real microphone stream so everyone hears us immediately
      this._connectToRoomPeers(true);
      this._emitStatus();
      return { enabled: this.enabled, muted: this.micMuted, hasMic: this.hasMic };
    }

    // Already in voice chat -> toggle mic mute / unmute
    if (this.hasMic && this.localStream) {
      this.micMuted = !this.micMuted;
      this.localStream.getAudioTracks().forEach((t) => {
        t.enabled = !this.micMuted;
      });
    } else {
      // Listen-only user clicking again tries requesting mic once more, or turns off voice
      this.enabled = false;
      this.disconnectCalls();
    }

    this._emitStatus();
    return { enabled: this.enabled, muted: this.micMuted, hasMic: this.hasMic };
  }

  syncPlayers(players, myPlayerId) {
    this.latestPlayers = players || [];
    this.myPlayerId = myPlayerId;
    this.peerToPlayer.clear();

    const activePeerIds = new Set();
    for (const p of this.latestPlayers) {
      if (!p.peerId || p.id === myPlayerId) continue;
      this.peerToPlayer.set(p.peerId, p.id);
      activePeerIds.add(p.peerId);
      const entry = this.peers.get(p.peerId);
      if (entry) entry.playerId = p.id;
    }

    // Close calls for players who left or were kicked
    for (const [rPeerId] of this.peers.entries()) {
      if (!activePeerIds.has(rPeerId)) {
        this._cleanupPeer(rPeerId);
      }
    }

    if (this.enabled) {
      this._connectToRoomPeers(false);
    }
    this._emitStatus();
  }

  _connectToRoomPeers(forceReplace = false) {
    if (!this.peer || !this.myPeerId) return;
    const outStream = this.localStream || this._getSilentStream();
    if (!outStream) return;

    for (const p of this.latestPlayers) {
      if (!p.peerId || p.id === this.myPlayerId || p.peerId === this.myPeerId) continue;
      const existing = this.peers.get(p.peerId);
      if (existing && !forceReplace) continue;

      if (existing && forceReplace) {
        this._cleanupPeer(p.peerId);
      }

      // Deterministic caller order when not replacing avoids duplicate simultaneous calls
      if (!forceReplace && this.myPeerId > p.peerId) continue;

      try {
        const call = this.peer.call(p.peerId, outStream);
        if (call) this._registerCall(p.peerId, call, p.id);
      } catch {
        // ignore transient peer call errors
      }
    }
  }

  _registerCall(remotePeerId, call, playerId = null) {
    const prev = this.peers.get(remotePeerId);
    if (prev && prev.call !== call) {
      this._cleanupPeer(remotePeerId);
    }

    const entry = {
      playerId: playerId || this.peerToPlayer.get(remotePeerId) || null,
      call,
      audioEl: null,
      source: null,
      panner: null,
      gain: null
    };
    this.peers.set(remotePeerId, entry);

    call.on('stream', (remoteStream) => {
      if (this.peers.get(remotePeerId) !== entry) return;
      this._attachRemoteStream(entry, remoteStream);
      this._emitStatus();
    });

    call.on('close', () => {
      if (this.peers.get(remotePeerId) === entry) {
        this._cleanupPeer(remotePeerId);
        this._emitStatus();
      }
    });

    call.on('error', () => {
      if (this.peers.get(remotePeerId) === entry) {
        this._cleanupPeer(remotePeerId);
        this._emitStatus();
      }
    });
  }

  _attachRemoteStream(entry, remoteStream) {
    this._ensureAudioCtx();

    // Chromium requires a muted <audio> element attached to the stream so Web Audio receives frames
    const audioEl = document.createElement('audio');
    audioEl.srcObject = remoteStream;
    audioEl.autoplay = true;
    audioEl.playsInline = true;
    audioEl.muted = true;
    audioEl.play().catch(() => {});
    entry.audioEl = audioEl;

    if (this.ctx) {
      try {
        const source = this.ctx.createMediaStreamSource(remoteStream);
        const panner = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
        const gain = this.ctx.createGain();
        gain.gain.value = 0.85;

        if (panner) {
          source.connect(panner);
          panner.connect(gain);
        } else {
          source.connect(gain);
        }
        gain.connect(this.ctx.destination);

        entry.source = source;
        entry.panner = panner;
        entry.gain = gain;
        return;
      } catch {
        // Fallback to direct HTMLAudioElement volume if Web Audio fails
      }
    }

    audioEl.muted = false;
    audioEl.volume = 0.85;
  }

  // Smooth proximity distance attenuation + subtle stereo left/right positioning!
  updateProximity(localCar, remoteCars, isRacing) {
    if (this.peers.size === 0) return;
    const now = this.ctx ? this.ctx.currentTime : 0;

    const rxVec = Math.cos(localCar.heading || 0);
    const rzVec = Math.sin(localCar.heading || 0);

    for (const [remotePeerId, entry] of this.peers.entries()) {
      let targetGain = 0.85;
      let targetPan = 0;

      if (isRacing) {
        const pid = entry.playerId || this.peerToPlayer.get(remotePeerId);
        const rc = pid ? remoteCars.get(pid) : null;
        if (rc) {
          const dx = rc.cur.x - localCar.x;
          const dz = rc.cur.z - localCar.z;
          const dist = Math.hypot(dx, dz);

          const nearDist = 18;
          const farDist = 170;
          const minFloor = 0.08; // Still faintly audible when very far away!

          if (dist <= nearDist) {
            targetGain = 1.0;
          } else if (dist >= farDist) {
            targetGain = minFloor;
          } else {
            const t = (dist - nearDist) / (farDist - nearDist);
            // Smooth quadratic falloff: louder up close, fading naturally as distance grows
            const falloff = (1 - t) * (1 - t);
            targetGain = minFloor + (1.0 - minFloor) * falloff;
          }

          if (dist > 1) {
            const sideDot = (dx * rxVec + dz * rzVec) / dist;
            targetPan = Math.max(-0.75, Math.min(0.75, sideDot * 0.75));
          }
        } else {
          targetGain = 0.12;
        }
      }

      if (entry.gain && this.ctx) {
        entry.gain.gain.setTargetAtTime(targetGain, now, 0.08);
        if (entry.panner) {
          entry.panner.pan.setTargetAtTime(targetPan, now, 0.08);
        }
      } else if (entry.audioEl && !entry.audioEl.muted) {
        entry.audioEl.volume = Math.max(0, Math.min(1, targetGain));
      }
    }
  }

  _cleanupPeer(remotePeerId) {
    const entry = this.peers.get(remotePeerId);
    if (!entry) return;
    try { entry.call?.close(); } catch { /* ignore */ }
    try { entry.source?.disconnect(); } catch { /* ignore */ }
    try { entry.panner?.disconnect(); } catch { /* ignore */ }
    try { entry.gain?.disconnect(); } catch { /* ignore */ }
    if (entry.audioEl) {
      entry.audioEl.srcObject = null;
    }
    this.peers.delete(remotePeerId);
  }

  disconnectCalls() {
    for (const rPeerId of [...this.peers.keys()]) {
      this._cleanupPeer(rPeerId);
    }
    this._emitStatus();
  }

  stopAll() {
    this.disconnectCalls();
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    this.enabled = false;
    this.micMuted = true;
    this.hasMic = false;
    this.peer = null;
    this.myPeerId = null;
    this._emitStatus();
  }

  _emitStatus() {
    this.onStatusChange?.({
      enabled: this.enabled,
      muted: this.micMuted,
      hasMic: this.hasMic,
      connectedCount: this.peers.size
    });
  }
}
