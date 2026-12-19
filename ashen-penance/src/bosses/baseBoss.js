import { drawAdditiveGlow, drawGroundShadow } from '../core/gfx.js';

/**
 * Extensible Bullet-Hell Boss Architecture (`BaseBoss`) + TrainingDummy fallback.
 *
 * Provides:
 * - Multi-phase HP thresholds (displayed as notches on the Boss HP bar)
 * - Automatic 1.5s phase transition pause with full bullet/beam screen clear
 * - Unified state readability (`idle` | `telegraph` | `attack` | `vulnerable` | `phase_transition`)
 * - Swing-deduplicated damage handling & floating damage popups
 */

export const PHASE_TRANSITION_DURATION = 1.5;

export class BaseBoss {
  /**
   * @param {object} config
   * @param {string} config.id
   * @param {string} config.name
   * @param {string} config.title
   * @param {number} config.x
   * @param {number} config.y
   * @param {number} config.w
   * @param {number} config.h
   * @param {number} config.maxHp
   * @param {number[]} [config.phaseThresholds]  Descending HP ratios (e.g. [0.55])
   */
  constructor({ id, name, title, x, y, w, h, maxHp, phaseThresholds = [] }) {
    this.id = id;
    this.name = name;
    this.title = title;
    this.spawnX = x;
    this.spawnY = y;
    this.x = x;
    this.y = y;
    this.w = w;
    this.h = h;
    this.maxHp = maxHp;
    this.phaseThresholds = phaseThresholds;

    this.hp = maxHp;
    this.displayHp = maxHp;
    this.phase = 1;
    this.active = false;
    this.defeated = false;
    this.invulnerable = false;
    this.lastHitSwingId = -1;
    this.hitFlashTimer = 0;

    /** @type {'idle'|'telegraph'|'attack'|'vulnerable'|'phase_transition'} */
    this.stateVisual = 'idle';
    this.phaseTransitionTimer = 0;

    /** @type {Array<{x:number,y:number,w:number,h:number,damage:number}>} */
    this.contactHitboxes = [];
    this.floatingNumbers = [];
  }

  reset() {
    this.x = this.spawnX;
    this.y = this.spawnY;
    this.hp = this.maxHp;
    this.displayHp = this.maxHp;
    this.phase = 1;
    this.active = false;
    this.defeated = false;
    this.invulnerable = false;
    this.lastHitSwingId = -1;
    this.hitFlashTimer = 0;
    this.stateVisual = 'idle';
    this.phaseTransitionTimer = 0;
    this.contactHitboxes.length = 0;
    this.floatingNumbers.length = 0;
  }

  activate() {
    if (this.defeated) return;
    this.active = true;
  }

  /**
   * Base update: ticks hit flash, HP trail, floating numbers, and 1.5s phase transition pause.
   * Subclasses should return early if `super.update(dt, context)` returns `true` (transitioning).
   * @param {number} dt
   * @param {object} context
   * @returns {boolean} True if currently locked in phase transition.
   */
  update(dt, context) {
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    }

    if (this.displayHp > this.hp) {
      this.displayHp = Math.max(this.hp, this.displayHp - this.maxHp * 0.45 * dt);
    }

    for (let i = this.floatingNumbers.length - 1; i >= 0; i--) {
      const f = this.floatingNumbers[i];
      f.y += f.vy * dt;
      f.life -= dt;
      if (f.life <= 0) {
        this.floatingNumbers.splice(i, 1);
      }
    }

    if (this.phaseTransitionTimer > 0) {
      this.phaseTransitionTimer = Math.max(0, this.phaseTransitionTimer - dt);
      this.stateVisual = 'phase_transition';
      this.invulnerable = true;
      if (this.phaseTransitionTimer <= 0) {
        this.invulnerable = false;
        this.onPhaseTransitionComplete(this.phase, context);
      }
      return true;
    }

    return false;
  }

  getHitbox() {
    if (this.defeated || !this.active) return null;
    return { x: this.x, y: this.y, w: this.w, h: this.h };
  }

  getAttackHitboxes() {
    if (this.defeated || !this.active || this.phaseTransitionTimer > 0) return [];
    return this.contactHitboxes;
  }

  takeDamage(amount, hitInfo, effects) {
    if (this.defeated || !this.active || this.invulnerable) return false;
    if (hitInfo && hitInfo.swingId === this.lastHitSwingId) return false;

    if (hitInfo) {
      this.lastHitSwingId = hitInfo.swingId;
    }

    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimer = 0.1;

    const isHeavy = Boolean(hitInfo && hitInfo.step === 2);
    this.pushDamageNumber(amount, isHeavy);
    this.onHit(amount, hitInfo, effects);

    // Check phase transition thresholds (with mandatory 1.5s pause + full bullet clear!)
    const hpRatio = this.hp / this.maxHp;
    const thresholdIdx = this.phase - 1;
    if (
      this.hp > 0 &&
      thresholdIdx < this.phaseThresholds.length &&
      hpRatio <= this.phaseThresholds[thresholdIdx]
    ) {
      this.phase += 1;
      this.phaseTransitionTimer = PHASE_TRANSITION_DURATION;
      this.invulnerable = true;
      this.stateVisual = 'phase_transition';
      this.contactHitboxes.length = 0;

      if (effects.clearBullets) {
        effects.clearBullets();
      }
      effects.shakeCamera(7.5, 0.4);
      effects.triggerHitstop(0.085);
      const bx = this.x + this.w * 0.5;
      const by = this.y + this.h * 0.5;
      effects.spawnBurst(bx, by, 24, '#e6bd67', 155);
      effects.spawnBurst(bx, by, 20, '#c91d36', 140);
      if (effects.spawnGothicVfx) {
        effects.spawnGothicVfx('blood', bx, by, 26);
        effects.spawnGothicVfx('bone', bx, by, 14);
        effects.spawnGothicVfx('cross', bx, by, 10);
        effects.spawnGothicVfx('shockring', bx, by, 2, { color: '#ff2a48', maxRadius: 110 });
      }
      if (effects.triggerScreenFlash) {
        effects.triggerScreenFlash('#c91d36', 0.32);
      }
      this.onPhaseChange(this.phase, effects);
    }

    if (this.hp <= 0) {
      this.defeated = true;
      this.contactHitboxes.length = 0;
      if (effects.clearBullets) {
        effects.clearBullets();
      }
      this.onDefeated(effects);
    }
    return true;
  }

  pushDamageNumber(amount, isHeavy) {
    if (this.floatingNumbers.length >= 12) {
      this.floatingNumbers.shift();
    }
    this.floatingNumbers.push({
      text: isHeavy ? `${amount}!` : `${amount}`,
      x: this.x + this.w * 0.5 + (Math.random() - 0.5) * 18,
      y: this.y + 6,
      vy: -40,
      life: 0.65,
      maxLife: 0.65,
      heavy: isHeavy,
    });
  }

  onHit(_amount, _hitInfo, _effects) {}
  onPhaseChange(_newPhase, _effects) {}
  onPhaseTransitionComplete(_newPhase, _context) {}
  onDefeated(_effects) {}
  render(_ctx, _time) {}

  renderFloatingNumbers(ctx) {
    if (this.floatingNumbers.length === 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    for (let i = 0; i < this.floatingNumbers.length; i++) {
      const f = this.floatingNumbers[i];
      ctx.globalAlpha = Math.min(1, (f.life / f.maxLife) * 1.5);
      ctx.font = f.heavy ? 'bold 11px monospace' : 'bold 9px monospace';
      ctx.fillStyle = '#09070d';
      ctx.fillText(f.text, Math.round(f.x) + 1, Math.round(f.y) + 1);
      ctx.fillStyle = f.heavy ? '#f5d487' : '#f5efe4';
      ctx.fillText(f.text, Math.round(f.x), Math.round(f.y));
    }
    ctx.restore();
  }

  /**
   * Draw clear, readable status halo + Dead Cells additive boss aura + ground shadow
   * (telegraph vs vulnerable vs mutation vs escalated Phase 2/3 sacred halo).
   */
  renderStateHalo(ctx, cx, cy, radius, time) {
    if (this.defeated || !this.active) return;

    // 1. Grounded contact shadow on arena floor (even hovering bosses ground visually!)
    if (Number.isFinite(this.floorY)) {
      const distAboveFloor = Math.max(0, this.floorY - (this.y + this.h));
      const shadowScale = Math.max(0.45, 1 - distAboveFloor / 260);
      drawGroundShadow(ctx, cx, this.floorY, this.w * 1.15 * shadowScale, 0.55 * shadowScale);
    }

    // 2. Dead Cells additive emissive boss aura (shifts brighter & hotter per phase/state!)
    const auraColor =
      this.stateVisual === 'phase_transition'
        ? 'rgba(255, 56, 88, 0.45)'
        : this.stateVisual === 'telegraph'
          ? 'rgba(245, 212, 135, 0.34)'
          : this.stateVisual === 'vulnerable'
            ? 'rgba(240, 233, 220, 0.22)'
            : this.phase >= 3
              ? 'rgba(255, 42, 72, 0.36)'
              : this.phase === 2
                ? 'rgba(204, 28, 56, 0.26)'
                : 'rgba(158, 123, 56, 0.16)';
    drawAdditiveGlow(ctx, cx, cy, radius * (this.phase >= 2 ? 1.85 : 1.45), auraColor);

    ctx.save();
    // 3. Blasphemous sacred geometric halo in Phase 2+
    if (this.phase >= 2 && this.stateVisual !== 'phase_transition') {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(time * (this.phase >= 3 ? 0.9 : 0.4));
      ctx.strokeStyle = this.phase >= 3 ? 'rgba(255, 77, 106, 0.48)' : 'rgba(204, 163, 82, 0.38)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 7, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (radius + 3), Math.sin(a) * (radius + 3));
        ctx.lineTo(Math.cos(a) * (radius + 13), Math.sin(a) * (radius + 13));
        ctx.stroke();
      }
      ctx.restore();
    }

    if (this.stateVisual === 'telegraph') {
      const pulse = 0.58 + Math.sin(time * 28) * 0.3;
      ctx.strokeStyle = '#f5d487';
      ctx.globalAlpha = pulse;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, radius + 4, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.stateVisual === 'vulnerable') {
      const pulse = 0.28 + Math.sin(time * 8) * 0.12;
      ctx.strokeStyle = '#f0e9dc';
      ctx.globalAlpha = pulse;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, radius + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (this.stateVisual === 'phase_transition') {
      const t = 1 - this.phaseTransitionTimer / PHASE_TRANSITION_DURATION;
      ctx.strokeStyle = '#ff2a48';
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * (0.6 + t * 1.45), 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#f5d487';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * (1.85 - t * 1.1), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  getHudData() {
    return {
      visible: this.active && !this.defeated,
      name: this.name,
      title: this.title,
      hp: this.hp,
      displayHp: this.displayHp,
      maxHp: this.maxHp,
      phase: this.phase,
      phaseThresholds: this.phaseThresholds,
      stateVisual: this.stateVisual,
      defeated: this.defeated,
    };
  }
}

/**
 * Legacy TrainingDummy retained for reference & unit compatibility.
 */
export class TrainingDummy extends BaseBoss {
  constructor(centerX, floorY) {
    const w = 26;
    const h = 48;
    super({
      id: 'training-dummy',
      name: 'ЧУЧЕЛО ПОКАЯНИЯ',
      title: 'Тренировочный манекен • Судилище',
      x: centerX - w * 0.5,
      y: floorY - h,
      w,
      h,
      maxHp: 120,
      phaseThresholds: [],
    });
    this.floorY = floorY;
    this.centerX = centerX;
    this.angle = 0;
    this.angularVelocity = 0;
  }

  reset() {
    super.reset();
    this.angle = 0;
    this.angularVelocity = 0;
  }

  update(dt, context) {
    if (super.update(dt, context)) return;
    const accel = -145 * this.angle - 9.5 * this.angularVelocity;
    this.angularVelocity += accel * dt;
    this.angle += this.angularVelocity * dt;
  }

  onHit(amount, hitInfo, effects) {
    const dir = hitInfo ? hitInfo.dir : 1;
    const isHeavy = hitInfo && hitInfo.step === 2;
    this.angularVelocity += dir * (isHeavy ? 8.2 : 5.4);
    effects.shakeCamera(isHeavy ? 4.2 : 2.6, isHeavy ? 0.14 : 0.09);
    effects.triggerHitstop(isHeavy ? 0.045 : 0.028);
    effects.spawnBurst(this.centerX, this.y + 20, isHeavy ? 14 : 8, '#d8cfc0', 110);
    effects.audio.playHit(isHeavy);
  }

  onDefeated(effects) {
    effects.shakeCamera(7.5, 0.36);
    effects.triggerHitstop(0.1);
    effects.spawnBurst(this.centerX, this.y + 24, 24, '#e6bd67', 150);
    effects.audio.playVictory();
  }

  render(ctx) {
    const baseX = Math.round(this.centerX);
    const baseY = Math.round(this.floorY);
    ctx.fillStyle = '#252030';
    ctx.fillRect(baseX - 16, baseY - 6, 32, 6);
    if (!this.defeated) {
      ctx.save();
      ctx.translate(baseX, baseY - 5);
      ctx.rotate(this.angle);
      ctx.fillStyle = this.hitFlashTimer > 0 ? '#ffffff' : '#bfb4a2';
      ctx.fillRect(-9, -34, 18, 22);
      ctx.fillStyle = '#9c162b';
      ctx.fillRect(-9, -28, 18, 3);
      ctx.restore();
    }
    this.renderFloatingNumbers(ctx);
  }
}
