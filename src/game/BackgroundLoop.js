// Drives real-time simulation ticks even when the browser tab is in the background.
// Browsers pause requestAnimationFrame and throttle main-thread setInterval in background tabs,
// whereas a Web Worker interval continues firing reliably at 50 Hz.
export class BackgroundLoop {
  constructor(onTick, onRender) {
    this.onTick = onTick;
    this.onRender = onRender;
    this.lastTime = performance.now();
    this.running = false;
    this.worker = null;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();

    // Create inline Web Worker for unthrottled background ticking
    try {
      const blob = new Blob(
        ['setInterval(() => postMessage(1), 20);'],
        { type: 'application/javascript' }
      );
      this.worker = new Worker(URL.createObjectURL(blob));
      this.worker.onmessage = () => {
        if (document.hidden) {
          this._step();
        }
      };
    } catch {
      // Fallback if Worker blocked
      setInterval(() => {
        if (document.hidden) this._step();
      }, 50);
    }

    const rafLoop = () => {
      if (!this.running) return;
      requestAnimationFrame(rafLoop);
      this._step();
      this.onRender();
    };
    requestAnimationFrame(rafLoop);
  }

  _step() {
    const now = performance.now();
    let elapsed = (now - this.lastTime) / 1000;
    this.lastTime = now;

    // Cap extreme spikes (e.g. OS sleep) while still catching up accurately in fixed substeps
    elapsed = Math.min(elapsed, 0.25);
    const maxStep = 1 / 40;
    while (elapsed > 0.0001) {
      const dt = Math.min(elapsed, maxStep);
      this.onTick(dt);
      elapsed -= dt;
    }
  }
}
