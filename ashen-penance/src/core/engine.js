/**
 * Fixed-timestep game engine (60 FPS physics, dt spike clamp, focus/orientation pause, FPS counter).
 */
export class Engine {
  /**
   * @param {object} options
   * @param {number} [options.fixedFps=60]
   * @param {number} [options.maxFrameDt=0.05]
   * @param {number} [options.maxSubsteps=5]
   * @param {(dt: number) => void} options.onFixedUpdate
   * @param {(alpha: number, paused: boolean) => void} options.onRender
   * @param {(paused: boolean, reason: string) => void} [options.onPauseChange]
   */
  constructor({
    fixedFps = 60,
    maxFrameDt = 0.05,
    maxSubsteps = 5,
    onFixedUpdate,
    onRender,
    onPauseChange = null,
  }) {
    this.fixedDt = 1 / fixedFps;
    this.maxFrameDt = maxFrameDt;
    this.maxSubsteps = maxSubsteps;
    this.onFixedUpdate = onFixedUpdate;
    this.onRender = onRender;
    this.onPauseChange = onPauseChange;

    this.running = false;
    this.paused = false;
    this.pauseReason = '';
    this.rafId = 0;
    this.lastTimestamp = 0;
    this.accumulator = 0;

    // Live FPS telemetry for Debug overlay
    this.fps = fixedFps;
    this._fpsFrames = 0;
    this._fpsWindowStart = 0;

    this._boundLoop = this._loop.bind(this);
    this._boundBlur = () => this.setPaused(true, 'focus');
    this._boundVisibility = () => {
      if (document.hidden) {
        this.setPaused(true, 'focus');
      }
    };
  }

  start() {
    if (this.running || this.rafId) return;
    this.running = true;
    this.lastTimestamp = 0;
    this.accumulator = 0;
    this._fpsFrames = 0;
    this._fpsWindowStart = 0;

    window.addEventListener('blur', this._boundBlur);
    document.addEventListener('visibilitychange', this._boundVisibility);

    this.rafId = window.requestAnimationFrame(this._boundLoop);
  }

  stop() {
    if (!this.running && !this.rafId) return;
    this.running = false;
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    window.removeEventListener('blur', this._boundBlur);
    document.removeEventListener('visibilitychange', this._boundVisibility);
  }

  setPaused(paused, reason = 'manual') {
    if (paused) {
      if (this.paused) {
        // Orientation lock has strictly highest priority over manual/focus pause
        if (reason === 'orientation' && this.pauseReason !== 'orientation') {
          this.pauseReason = 'orientation';
          if (this.onPauseChange) {
            this.onPauseChange(true, this.pauseReason);
          }
        }
        return;
      }
      this.paused = true;
      this.pauseReason = reason;
    } else {
      if (!this.paused) return;
      this.paused = false;
      this.pauseReason = '';
    }

    this.lastTimestamp = 0;
    this.accumulator = 0;
    if (this.onPauseChange) {
      this.onPauseChange(this.paused, this.pauseReason);
    }
  }

  togglePause() {
    if (this.paused && this.pauseReason === 'orientation') return;
    this.setPaused(!this.paused, this.paused ? '' : 'manual');
  }

  /**
   * @param {number} timestamp
   */
  _loop(timestamp) {
    this.rafId = 0;
    if (!this.running) return;

    const validTs = Number.isFinite(timestamp) ? timestamp : performance.now();

    // Update rolling FPS counter every ~250ms
    if (this._fpsWindowStart === 0) {
      this._fpsWindowStart = validTs;
    }
    this._fpsFrames += 1;
    const fpsElapsed = validTs - this._fpsWindowStart;
    if (fpsElapsed >= 250) {
      this.fps = Math.round((this._fpsFrames * 1000) / fpsElapsed);
      this._fpsFrames = 0;
      this._fpsWindowStart = validTs;
    }

    if (!this.paused) {
      if (this.lastTimestamp === 0) {
        this.lastTimestamp = validTs;
      }

      const rawDt = (validTs - this.lastTimestamp) / 1000;
      this.lastTimestamp = validTs;

      // Clamp dt to protect against tab-switch spikes, NaN, or severe frame hiccups
      const clampedDt = Number.isFinite(rawDt) && rawDt > 0 ? Math.min(rawDt, this.maxFrameDt) : 0;
      this.accumulator += clampedDt;

      let steps = 0;
      while (this.accumulator >= this.fixedDt && steps < this.maxSubsteps) {
        this.onFixedUpdate(this.fixedDt);
        this.accumulator -= this.fixedDt;
        steps++;
      }

      // Prevent spiral of death if machine cannot sustain target step rate
      if (steps >= this.maxSubsteps) {
        this.accumulator = 0;
      }
    }

    const alpha = this.paused ? 0 : this.accumulator / this.fixedDt;
    this.onRender(alpha, this.paused);

    if (this.running) {
      this.rafId = window.requestAnimationFrame(this._boundLoop);
    }
  }
}
