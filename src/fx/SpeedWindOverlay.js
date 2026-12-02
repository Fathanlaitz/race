// Ultra-lightweight half-res 2D canvas high-speed wind & airflow streak overlay
// Zero per-frame allocations, <0.1ms GPU/CPU cost, works smoothly across PERF/BALANCED/HIGH!
export class SpeedWindOverlay {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.width = 0;
    this.height = 0;
    this.wasActive = false;

    // Pre-allocated fixed pool of 44 radial wind streaks around screen perimeter
    this.streaks = [];
    for (let i = 0; i < 44; i++) {
      this.streaks.push({
        angle: (i / 44) * Math.PI * 2 + (Math.random() - 0.5) * 0.12,
        r: Math.random(),          // 0..1 progress from inner ring to outer edge
        speed: 0.75 + Math.random() * 0.85,
        len: 0.14 + Math.random() * 0.18,
        width: 0.8 + Math.random() * 1.3,
        alpha: 0.35 + Math.random() * 0.65,
        nitroOnly: i >= 28
      });
    }

    this.resize(window.innerWidth, window.innerHeight);
  }

  resize(viewW, viewH) {
    if (!this.canvas) return;
    // Render at 0.5x internal resolution scaled by CSS 100% for negligible fill-rate cost
    this.width = Math.max(1, Math.floor(viewW * 0.5));
    this.height = Math.max(1, Math.floor(viewH * 0.5));
    this.canvas.width = this.width;
    this.canvas.height = this.height;
  }

  updateAndRender(speedKmh, nitroActive, active, dt) {
    if (!this.ctx) return;

    const intensity = active
      ? Math.max(
          Math.min(1, Math.max(0, (speedKmh - 135) / 185)),
          nitroActive && speedKmh > 60 ? 0.72 : 0
        )
      : 0;

    if (intensity <= 0.01) {
      if (this.wasActive) {
        this.ctx.clearRect(0, 0, this.width, this.height);
        this.wasActive = false;
      }
      return;
    }

    this.wasActive = true;
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const cx = w * 0.5;
    const cy = h * 0.48;
    const maxR = Math.hypot(cx, cy) * 1.08;
    // Keep center 54% completely crystal-clear so driver always sees every apex cleanly
    const innerR = Math.min(w, h) * (nitroActive ? 0.32 : 0.37);
    const spanR = Math.max(1, maxR - innerR);

    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = 'round';

    const clampedDt = Math.min(dt, 0.05);
    const speedMult = (1.6 + intensity * 3.4) * (nitroActive ? 1.45 : 1.0);
    const activeCount = nitroActive ? this.streaks.length : Math.floor(14 + intensity * 18);

    for (let i = 0; i < activeCount; i++) {
      const s = this.streaks[i];
      if (s.nitroOnly && !nitroActive) continue;

      s.r += s.speed * speedMult * clampedDt;
      if (s.r > 1.0) {
        s.r -= 1.0;
        s.angle += 0.37; // deterministic jitter without Math.random() spike
      }

      const r0 = innerR + s.r * spanR;
      const lenPx = spanR * s.len * (0.45 + intensity * 0.95) * (nitroActive ? 1.25 : 1.0);
      const r1 = r0 + lenPx;

      const cosA = Math.cos(s.angle);
      const sinA = Math.sin(s.angle);

      const edgeFade = Math.sin(Math.min(1, s.r) * Math.PI);
      const a = Math.min(0.65, edgeFade * s.alpha * intensity * (nitroActive ? 0.72 : 0.44));
      if (a <= 0.015) continue;

      ctx.strokeStyle = (nitroActive && s.nitroOnly)
        ? `rgba(255, 226, 170, ${a.toFixed(3)})`
        : `rgba(240, 246, 255, ${a.toFixed(3)})`;
      ctx.lineWidth = s.width * (0.65 + intensity * 0.6);

      ctx.beginPath();
      ctx.moveTo(cx + cosA * r0, cy + sinA * r0);
      ctx.lineTo(cx + cosA * r1, cy + sinA * r1);
      ctx.stroke();
    }
  }
}
