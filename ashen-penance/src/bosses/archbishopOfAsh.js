import { BaseBoss } from './baseBoss.js';
import { clamp } from '../core/physics.js';

/**
 * Boss 3 (Final Boss): Архиепископ Пепла (Владыка Первородного Огня).
 *
 * 3-Phase Strict Finite State Machine with 100% fair telegraphed bullet-hell choreography.
 * Phase thresholds: 66% (Phase II) and 33% (Phase III), each with a 1.5s bullet-clearing pause.
 *
 * Phase 1 (100% - 66% HP):
 *  1. Коса Искупления (`scythe_sweep`): telegraphed horizontal scythe dash + jumpable ground shockwave.
 *  2. Кадило Кары (`altar_pillars`): vertical crimson altar beams with highlighted golden safe corridors.
 *  3. Венец Пепла (`ash_crown`): 2 offset rings of crisp golden spears & crimson orbs.
 *
 * Phase 2 (< 66% HP — Венец Пламени):
 *  - Unfurls radiant rotating gothic Halo & twin orbiting censers.
 *  - Adds Соборный Крест (`sanctum_cross`): diagonal X-beams from center + slow orb burst.
 *  - Upgrades Altar Pillars to a rhythmic 2-wave alternating barrage.
 *
 * Phase 3 (< 33% HP — Апофеоз Пепла):
 *  - Ignites crimson-white apotheosis aura.
 *  - Adds Апофеозный Вихрь (`apotheosis_vortex`): readable counter-rotating double spiral + descent punishment window.
 */
export class ArchbishopOfAsh extends BaseBoss {
  /**
   * @param {number} centerX
   * @param {number} floorY
   * @param {{left:number, right:number, top:number, bottom:number}} arena
   */
  constructor(centerX, floorY, arena) {
    const w = 38;
    const h = 62;
    super({
      id: 'archbishop-of-ash',
      name: 'АРХИЕПИСКОП ПЕПЛА',
      title: 'Владыка Первородного Огня • Финальный Суд',
      x: centerX - w * 0.5,
      y: floorY - h,
      w,
      h,
      maxHp: 820,
      phaseThresholds: [0.66, 0.33],
    });

    this.floorY = floorY;
    this.arena = arena;
    this.arenaCenterX = (arena.left + arena.right) * 0.5;
    this.facing = -1;
    this.animTime = 0;

    // Strict State Machine
    this.smState = 'idle';
    this.smTimer = 0;
    this.patternIndex = 0;
    this.subStep = 0;

    // Movement & Sweep state
    this.targetX = this.x;
    this.targetY = floorY - h;
    this.sweepStartX = this.x;
    this.sweepTargetX = this.x;
    this.sweepDuration = 0.42;
    this.sweepElapsed = 0;

    // Vortex & ring state
    this.vortexAngle = 0;
    this.vortexFireTimer = 0;
    this.crownOffset = 0;
  }

  reset() {
    super.reset();
    this.facing = -1;
    this.animTime = 0;
    this.smState = 'idle';
    this.smTimer = 0;
    this.patternIndex = 0;
    this.subStep = 0;
    this.targetX = this.spawnX;
    this.targetY = this.floorY - this.h;
    this.vortexAngle = 0;
    this.vortexFireTimer = 0;
  }

  activate() {
    super.activate();
    this.smState = 'intro';
    this.smTimer = 0.9;
    this.stateVisual = 'idle';
  }

  onHit(_amount, hitInfo, effects) {
    const isHeavy = hitInfo && hitInfo.step === 2;
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.45;
    effects.shakeCamera(isHeavy ? 4.0 : 2.4, isHeavy ? 0.12 : 0.08);
    effects.triggerHitstop(isHeavy ? 0.042 : 0.024);
    effects.spawnBurst(cx, cy, isHeavy ? 13 : 7, '#f5d487', 120);
    effects.spawnBurst(cx, cy, isHeavy ? 10 : 5, '#c91d36', 100);
    effects.audio.playHit(isHeavy);
  }

  onPhaseChange(newPhase, effects) {
    this.smState = 'phase_transition';
    this.smTimer = 0;
    this.subStep = 0;
    this.targetX = this.arenaCenterX - this.w * 0.5;
    this.targetY = newPhase >= 3 ? this.floorY - 160 : this.floorY - 132;
    if (effects.audio && effects.audio.playPhaseRoar) {
      effects.audio.playPhaseRoar();
    } else if (effects.audio) {
      effects.audio.playGateSlam();
    }
  }

  onPhaseTransitionComplete(_newPhase, _context) {
    this.patternIndex = 0;
    this.smState = 'choose';
    this.smTimer = 0.3;
    this.stateVisual = 'idle';
  }

  onDefeated(effects) {
    this.smState = 'defeated';
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.45;
    effects.shakeCamera(9.5, 0.55);
    effects.triggerHitstop(0.14);
    effects.spawnBurst(cx, cy, 34, '#f5d487', 180);
    effects.spawnBurst(cx, cy, 28, '#c91d36', 165);
    effects.spawnBurst(cx, cy, 22, '#f5efe4', 145);
    effects.audio.playVictory();
  }

  _clampToArena() {
    const minX = this.arena.left + 8;
    const maxX = this.arena.right - this.w - 8;
    const minY = this.arena.top + 16;
    const maxY = this.floorY - this.h;
    this.x = clamp(this.x, minX, maxX);
    this.y = clamp(this.y, minY, maxY);
  }

  _glideToward(tx, ty, speed, dt) {
    const dx = tx - this.x;
    const dy = ty - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= speed * dt || dist < 0.5) {
      this.x = tx;
      this.y = ty;
    } else {
      this.x += (dx / dist) * speed * dt;
      this.y += (dy / dist) * speed * dt;
    }
    this._clampToArena();
  }

  update(dt, context) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.animTime += dt;

    if (this.defeated) {
      super.update(dt, context);
      return;
    }

    if (super.update(dt, context)) {
      // Phase transition pause: smoothly rise to sanctum center
      this._glideToward(this.targetX, this.targetY, 175, dt);
      return;
    }

    if (!this.active) return;

    const { player, bullets, effects } = context;
    const cx = this.x + this.w * 0.5;
    const px = player.x + player.w * 0.5;
    this.contactHitboxes.length = 0;

    if (this.smState !== 'sweep_dash') {
      this.facing = px >= cx ? 1 : -1;
    }

    // --- 1. Intro ---
    if (this.smState === 'intro') {
      this.stateVisual = 'idle';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        this.smState = 'choose';
      }
      return;
    }

    // --- 2. Choose next pattern cleanly ---
    if (this.smState === 'choose') {
      const patterns =
        this.phase === 1
          ? ['scythe_sweep', 'altar_pillars', 'ash_crown']
          : this.phase === 2
            ? ['sanctum_cross', 'altar_pillars', 'scythe_sweep', 'ash_crown']
            : ['apotheosis_vortex', 'altar_pillars', 'scythe_sweep', 'sanctum_cross'];

      const next = patterns[this.patternIndex % patterns.length];
      this.patternIndex += 1;
      this.subStep = 0;

      if (next === 'scythe_sweep') {
        this._beginScytheSweep(player, bullets);
      } else if (next === 'altar_pillars') {
        this._beginAltarPillars(bullets);
      } else if (next === 'ash_crown') {
        this._beginAshCrown(bullets);
      } else if (next === 'sanctum_cross') {
        this._beginSanctumCross();
      } else if (next === 'apotheosis_vortex') {
        this._beginApotheosisVortex();
      }
      return;
    }

    // --- Pattern A: Scythe Sweep (Коса Искупления) ---
    if (this.smState === 'sweep_telegraph') {
      this.stateVisual = 'telegraph';
      this._glideToward(this.sweepStartX, this.floorY - this.h, 240, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        this.smState = 'sweep_dash';
        this.sweepElapsed = 0;
        this.sweepStartX = this.x;
        this.facing = this.sweepTargetX >= this.x ? 1 : -1;
        effects.audio.playDash();
        effects.spawnBurst(this.x + this.w * 0.5, this.floorY - 12, 10, '#e6bd67', 115);
      }
      return;
    }

    if (this.smState === 'sweep_dash') {
      this.stateVisual = 'attack';
      this.sweepElapsed += dt;
      const t = clamp(this.sweepElapsed / this.sweepDuration, 0, 1);
      // Smooth ease-in-out dash across the arena floor
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) * 0.5;
      this.x = this.sweepStartX + (this.sweepTargetX - this.sweepStartX) * ease;
      this.y = this.floorY - this.h;
      this._clampToArena();

      // Active scythe cleave hitbox in front of the boss
      const reach = 28;
      this.contactHitboxes.push({
        x: this.facing === 1 ? this.x + 8 : this.x - reach + this.w - 8,
        y: this.y + 10,
        w: reach,
        h: this.h - 14,
        damage: 20,
      });

      if (t >= 1) {
        // Release jumpable crimson shockwaves + radial bone eruption + blood & cross shockring!
        const waveSpeed = this.phase >= 2 ? 225 : 190;
        const arriveCx = this.x + this.w * 0.5;
        for (const dir of [-1, 1]) {
          bullets.spawnBullet({
            type: 'wave',
            x: arriveCx,
            y: this.floorY,
            vx: dir * waveSpeed,
            vy: 0,
            visualW: 24,
            visualH: 15,
            damage: 16,
            life: 2.6,
          });
        }
        const boneFan = this.phase >= 3 ? 6 : this.phase === 2 ? 5 : 3;
        for (let k = 0; k < boneFan; k++) {
          const a = -Math.PI * 0.85 + (k / (boneFan - 1)) * Math.PI * 0.7;
          bullets.spawnBullet({
            type: k % 2 === 0 ? 'bone' : 'cross',
            x: arriveCx,
            y: this.y + 18,
            angle: a,
            speed: this.phase >= 2 ? 128 : 110,
            visualRadius: 5.5,
            damage: 15,
            life: 3.6,
            colorOuter: '#c91d36',
          });
        }
        effects.shakeCamera(7.0, 0.26);
        effects.spawnBurst(arriveCx, this.floorY - 4, 18, '#c91d36', 135);
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('blood', arriveCx, this.floorY - 14, 22);
          effects.spawnGothicVfx('bone', arriveCx, this.floorY - 12, 14);
          effects.spawnGothicVfx('cross', arriveCx, this.floorY - 26, 7);
          effects.spawnGothicVfx('shockring', arriveCx, this.floorY - 8, 2, { color: '#c91d36', maxRadius: 96 });
        }
        if (effects.triggerScreenFlash) {
          effects.triggerScreenFlash('#c91d36', 0.18);
        }
        this._enterVulnerable(this.phase >= 3 ? 0.78 : 0.9);
      }
      return;
    }

    // --- Pattern B: Altar Pillars (Кадило Кары — Combined V+H Lasers, NO Safe Zones!) ---
    if (this.smState === 'pillars_position') {
      this.stateVisual = 'telegraph';
      this._glideToward(this.targetX, this.targetY, 260, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        this._fireAltarPillarWave(this.subStep, bullets, effects);
        this.subStep += 1;
        const maxWaves = this.phase >= 3 ? 3 : 2;
        if (this.subStep < maxWaves) {
          this.smTimer = this.phase >= 3 ? 0.72 : 0.82;
        } else {
          this.smState = 'pillars_wait';
          this.smTimer = 0.7;
        }
      }
      return;
    }

    if (this.smState === 'pillars_wait') {
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        this._enterVulnerable(0.85);
      }
      return;
    }

    // --- Pattern C: Ash Crown (Венец Пепла) ---
    if (this.smState === 'crown_telegraph') {
      this.stateVisual = 'telegraph';
      this._glideToward(this.targetX, this.targetY, 240, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        this._fireAshCrownRing(this.subStep, bullets, effects);
        this.subStep += 1;
        const maxRings = this.phase >= 2 ? 3 : 2;
        if (this.subStep < maxRings) {
          this.smTimer = 0.48;
        } else {
          this._enterVulnerable(0.88);
        }
      }
      return;
    }

    // --- Pattern D: Sanctum Cross (Соборный Крест, Phase 2+ — Wide V+H+X Beams!) ---
    if (this.smState === 'cross_position') {
      this.stateVisual = 'telegraph';
      this._glideToward(this.targetX, this.targetY, 260, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        const bx = this.x + this.w * 0.5;
        const by = this.y + this.h * 0.5;
        const reach = 380;
        const angles = [Math.PI * 0.22, Math.PI * 0.78];
        for (let i = 0; i < angles.length; i++) {
          const a = angles[i];
          bullets.spawnBeam({
            x1: bx - Math.cos(a) * reach,
            y1: by - Math.sin(a) * reach,
            x2: bx + Math.cos(a) * reach,
            y2: by + Math.sin(a) * reach,
            visualWidth: 30,
            damage: 20,
            telegraphTime: 0.62,
            activeTime: 0.36,
            fadeTime: 0.18,
            colorCore: '#fff6e8',
            colorOuter: '#c91d36',
          });
        }
        // Combined low horizontal + center vertical beam!
        bullets.spawnBeam({
          x1: this.arena.left,
          y1: this.floorY - 30,
          x2: this.arena.right,
          y2: this.floorY - 30,
          visualWidth: 28,
          damage: 20,
          telegraphTime: 0.66,
          activeTime: 0.36,
        });
        bullets.spawnBeam({
          x1: bx,
          y1: this.arena.top,
          x2: bx,
          y2: this.floorY,
          visualWidth: 30,
          damage: 20,
          telegraphTime: 0.66,
          activeTime: 0.36,
        });
        effects.spawnBurst(bx, by, 18, '#f5d487', 130);
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('cross', bx, by, 12);
          effects.spawnGothicVfx('shockring', bx, by, 2, { color: '#e6bd67', maxRadius: 112 });
        }
        this.smState = 'cross_active';
        this.smTimer = 0.68;
      }
      return;
    }

    if (this.smState === 'cross_active') {
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        const bx = this.x + this.w * 0.5;
        const by = this.y + this.h * 0.5;
        const count = this.phase >= 3 ? 16 : 12;
        for (let k = 0; k < count; k++) {
          const a = (k / count) * Math.PI * 2 + 0.18;
          bullets.spawnBullet({
            type: k % 2 === 0 ? 'cross' : 'bone',
            x: bx,
            y: by,
            angle: a,
            speed: 138,
            visualRadius: 5.5,
            damage: 15,
            life: 4.0,
            colorOuter: '#cca352',
          });
        }
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('blood', bx, by, 18);
          effects.spawnGothicVfx('bone', bx, by, 12);
        }
        effects.shakeCamera(5.5, 0.22);
        this._enterVulnerable(0.88);
      }
      return;
    }

    // --- Pattern E: Apotheosis Vortex (Апофеозный Вихрь, Phase 3) ---
    if (this.smState === 'vortex_telegraph') {
      this.stateVisual = 'telegraph';
      this._glideToward(this.targetX, this.targetY, 260, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        this.smState = 'vortex_active';
        this.smTimer = 3.1;
        this.vortexFireTimer = 0;
        this.vortexAngle = 0;
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('shockring', this.x + this.w * 0.5, this.y + this.h * 0.5, 2, {
            color: '#ff2a48',
            maxRadius: 125,
          });
        }
      }
      return;
    }

    if (this.smState === 'vortex_active') {
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      this.vortexAngle += dt * 1.75;
      this.vortexFireTimer -= dt;

      if (this.vortexFireTimer <= 0) {
        this.vortexFireTimer = 0.17;
        const bx = this.x + this.w * 0.5;
        const by = this.y + this.h * 0.45;
        for (let arm = 0; arm < 5; arm++) {
          const a = this.vortexAngle + (arm * Math.PI * 2) / 5;
          bullets.spawnBullet({
            type: 'cross',
            x: bx,
            y: by,
            angle: a,
            speed: 138,
            visualRadius: 5.5,
            damage: 15,
            life: 4.2,
            colorOuter: '#c91d36',
          });
        }
        for (let arm = 0; arm < 4; arm++) {
          const a = -this.vortexAngle * 1.2 + arm * (Math.PI * 0.5);
          bullets.spawnBullet({
            type: arm % 2 === 0 ? 'bone' : 'spear',
            x: bx,
            y: by,
            angle: a,
            speed: 108,
            accel: 55,
            maxSpeed: 225,
            visualRadius: 5,
            damage: 15,
            life: 4.0,
            colorOuter: '#cca352',
          });
        }
        if (effects.spawnGothicVfx && Math.random() < 0.55) {
          effects.spawnGothicVfx('cross', bx, by, 2);
          effects.spawnGothicVfx('blood', bx, by, 5);
        }
      }

      if (this.smTimer <= 0) {
        this._enterVulnerable(0.95);
      }
      return;
    }

    // --- Guaranteed Vulnerable Punishment Window (descends to reachable ground level!) ---
    if (this.smState === 'vulnerable') {
      this.stateVisual = 'vulnerable';
      const restY = this.floorY - this.h;
      this._glideToward(this.x, restY, 210, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        this.smState = 'choose';
      }
    }
  }

  _enterVulnerable(duration) {
    this.smState = 'vulnerable';
    this.smTimer = duration;
    this.stateVisual = 'vulnerable';
  }

  _beginScytheSweep(player, bullets) {
    // Pick the arena side farthest from the player to wind up, then dash across
    const px = player.x + player.w * 0.5;
    const goRight = px >= this.arenaCenterX;
    this.sweepStartX = goRight ? this.arena.left + 26 : this.arena.right - this.w - 26;
    this.sweepTargetX = goRight ? this.arena.right - this.w - 26 : this.arena.left + 26;
    this.smState = 'sweep_telegraph';
    this.smTimer = 0.65;
    this.stateVisual = 'telegraph';

    bullets.spawnTelegraph({
      kind: 'line',
      x: this.sweepStartX + this.w * 0.5,
      y: this.floorY - 24,
      x2: this.sweepTargetX + this.w * 0.5,
      y2: this.floorY - 24,
      duration: 0.65,
      color: '#f5d487',
    });
  }

  _beginAltarPillars(bullets) {
    this.targetX = this.arenaCenterX - this.w * 0.5;
    this.targetY = this.floorY - 160;
    this.smState = 'pillars_position';
    this.smTimer = 0.45;
    this.stateVisual = 'telegraph';

    bullets.spawnTelegraph({
      kind: 'ring',
      x: this.arenaCenterX,
      y: this.floorY - 130,
      radius: 42,
      duration: 0.45,
      color: '#e6bd67',
    });
  }

  _fireAltarPillarWave(waveIdx, bullets, effects) {
    // Combined wide Vertical + Horizontal laser grid (NO safe_zone markers!)
    const arenaW = this.arena.right - this.arena.left;
    const lanes = 6;
    const laneW = arenaW / lanes;
    const parity = waveIdx % 2;

    for (let i = 0; i < lanes; i++) {
      const lx = this.arena.left + i * laneW;
      const cx = lx + laneW * 0.5;
      if (i % 2 === parity) {
        bullets.spawnBeam({
          x1: cx,
          y1: this.arena.top,
          x2: cx,
          y2: this.floorY,
          visualWidth: 32,
          damage: 20,
          telegraphTime: 0.62,
          activeTime: 0.36,
          fadeTime: 0.16,
          colorCore: '#fff6e8',
          colorOuter: '#c91d36',
        });
      }
    }
    // Simultaneous horizontal sweeping lasers!
    const hy = waveIdx % 2 === 0 ? this.floorY - 30 : this.floorY - 98;
    bullets.spawnBeam({
      x1: this.arena.left,
      y1: hy,
      x2: this.arena.right,
      y2: hy,
      visualWidth: 28,
      damage: 20,
      telegraphTime: 0.66,
      activeTime: 0.36,
      fadeTime: 0.16,
    });
    if (this.phase >= 3) {
      const hy2 = waveIdx % 2 === 0 ? this.floorY - 146 : this.floorY - 32;
      bullets.spawnBeam({
        x1: this.arena.left,
        y1: hy2,
        x2: this.arena.right,
        y2: hy2,
        visualWidth: 26,
        damage: 20,
        telegraphTime: 0.7,
        activeTime: 0.34,
      });
    }
    effects.spawnBurst(this.x + this.w * 0.5, this.y + 12, 12, '#e6bd67', 95);
    if (effects.spawnGothicVfx) {
      effects.spawnGothicVfx('cross', this.x + this.w * 0.5, this.y + 20, 6);
    }
  }

  _beginAshCrown(bullets) {
    this.targetX = this.arenaCenterX - this.w * 0.5;
    this.targetY = this.floorY - this.h - 24;
    this.smState = 'crown_telegraph';
    this.smTimer = 0.58;
    this.crownOffset = 0;
    this.stateVisual = 'telegraph';

    bullets.spawnTelegraph({
      kind: 'ring',
      x: this.arenaCenterX,
      y: this.targetY + this.h * 0.5,
      radius: 46,
      duration: 0.58,
      color: '#c91d36',
    });
  }

  _fireAshCrownRing(step, bullets, effects) {
    const bx = this.x + this.w * 0.5;
    const by = this.y + this.h * 0.45;
    const count = this.phase >= 2 ? 14 : 11;
    const offset = step * (Math.PI / count);
    const bType = step === 0 ? 'spear' : step === 1 ? 'bone' : 'cross';

    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + offset;
      bullets.spawnBullet({
        type: bType,
        x: bx,
        y: by,
        angle: a,
        speed: step === 0 ? 104 : 126,
        accel: step === 0 ? 60 : 0,
        maxSpeed: 220,
        visualRadius: 5.5,
        damage: 15,
        life: 4.2,
        colorOuter: step === 0 ? '#cca352' : '#c91d36',
      });
    }
    effects.shakeCamera(3.8, 0.14);
    effects.spawnBurst(bx, by, 12, '#f5d487', 105);
    if (effects.spawnGothicVfx) {
      effects.spawnGothicVfx('blood', bx, by, 10);
      effects.spawnGothicVfx('bone', bx, by, 6);
      effects.spawnGothicVfx('cross', bx, by, 4);
    }
  }

  _beginSanctumCross() {
    this.targetX = this.arenaCenterX - this.w * 0.5;
    this.targetY = this.floorY - 166;
    this.smState = 'cross_position';
    this.smTimer = 0.52;
    this.stateVisual = 'telegraph';
  }

  _beginApotheosisVortex() {
    this.targetX = this.arenaCenterX - this.w * 0.5;
    this.targetY = this.floorY - 156;
    this.smState = 'vortex_telegraph';
    this.smTimer = 0.62;
    this.stateVisual = 'telegraph';
  }

  render(ctx, time) {
    if (this.defeated && !this.beingDraggedToHell) {
      this.renderFloatingNumbers(ctx);
      return;
    }

    const cx = Math.round(this.x + this.w * 0.5);
    const cy = Math.round(this.y + this.h * 0.5 + (this.dragOffsetY || 0));
    const bottomY = Math.round(this.y + this.h + (this.dragOffsetY || 0));
    const flash = this.hitFlashTimer > 0;
    const hoverBob = !this.beingDraggedToHell && this.y < this.floorY - this.h - 2 ? Math.sin(time * 4.2) * 3 : 0;

    // 1. State readability halo
    this.renderStateHalo(ctx, cx, cy + hoverBob, 32, time);

    ctx.save();
    ctx.translate(cx, bottomY + Math.round(hoverBob));

    // 2. Phase 2+ Radiant Gothic Halo & Giant Spectral Cross Sigil behind the Archbishop
    if (this.phase >= 2) {
      ctx.save();
      ctx.translate(0, -40);

      // Towering spectral crimson-gold cathedral cross behind the boss!
      const crossPulse = 0.22 + Math.sin(time * 6) * 0.1;
      ctx.save();
      ctx.globalAlpha = this.phase >= 3 ? crossPulse + 0.16 : crossPulse;
      ctx.fillStyle = this.phase >= 3 ? '#ff2a48' : '#cca352';
      ctx.fillRect(-4, -56, 8, 108);
      ctx.fillRect(-38, -22, 76, 8);
      ctx.restore();

      ctx.rotate(time * (this.phase >= 3 ? 1.3 : 0.6));
      const haloR = this.phase >= 3 ? 30 : 25;
      ctx.strokeStyle = this.phase >= 3 ? '#ff3858' : '#cca352';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, haloR, 0, Math.PI * 2);
      ctx.stroke();

      // 8 gothic sunburst spikes
      ctx.fillStyle = this.phase >= 3 ? '#f5d487' : '#9e7b38';
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.save();
        ctx.rotate(a);
        ctx.beginPath();
        ctx.moveTo(haloR - 2, -2);
        ctx.lineTo(haloR + (this.phase >= 3 ? 11 : 7), 0);
        ctx.lineTo(haloR - 2, 2);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    ctx.scale(this.facing, 1);

    // 3. Towering ceremonial obsidian-crimson robes
    ctx.fillStyle = flash ? '#ffffff' : '#16111f';
    ctx.beginPath();
    ctx.moveTo(-16, 0);
    ctx.lineTo(-11, -44);
    ctx.lineTo(11, -44);
    ctx.lineTo(16, 0);
    ctx.closePath();
    ctx.fill();

    // Inner crimson vestments & tarnished gold stole
    ctx.fillStyle = flash ? '#ff3858' : '#8f1328';
    ctx.fillRect(-10, -43, 20, 36);
    ctx.fillStyle = flash ? '#ffffff' : '#cca352';
    ctx.fillRect(-3, -43, 6, 40);
    ctx.fillStyle = '#0e0a14';
    ctx.fillRect(-1, -36, 2, 28);

    // Broad gilded pauldrons
    ctx.fillStyle = flash ? '#ffffff' : '#2a2236';
    ctx.fillRect(-16, -45, 32, 8);
    ctx.fillStyle = '#e6bd67';
    ctx.fillRect(-16, -45, 32, 2);

    // Tall Bone-and-Gold Archbishop Mitre Crown
    ctx.fillStyle = flash ? '#ffffff' : '#e0d6c5';
    ctx.beginPath();
    ctx.moveTo(-7, -45);
    ctx.lineTo(-4, -64);
    ctx.lineTo(0, -56);
    ctx.lineTo(4, -64);
    ctx.lineTo(7, -45);
    ctx.closePath();
    ctx.fill();

    // Crimson cross insignia on mitre & glowing eyes
    ctx.fillStyle = '#c91d36';
    ctx.fillRect(-1, -60, 2, 10);
    ctx.fillRect(-4, -56, 8, 2);

    ctx.fillStyle = '#120e1a';
    ctx.fillRect(-5, -49, 10, 6);
    ctx.fillStyle = this.phase >= 3 ? '#fff5e0' : '#ff2a48';
    ctx.fillRect(-3, -47, 2, 2);
    ctx.fillRect(2, -47, 2, 2);

    // Great Iron-and-Bone Relic Scythe
    const isSweep = this.smState === 'sweep_dash';
    const isWindup = this.smState === 'sweep_telegraph';
    ctx.save();
    ctx.translate(isSweep ? 14 : 10, -24);
    ctx.rotate(isSweep ? 1.25 : isWindup ? -0.95 : 0.18 + Math.sin(time * 2.5) * 0.06);

    // Shaft
    ctx.fillStyle = '#3b3348';
    ctx.fillRect(-2, -28, 3, 52);
    ctx.fillStyle = '#cca352';
    ctx.fillRect(-2, -26, 3, 4);

    // Curved crimson-bone crescent scythe blade
    ctx.fillStyle = flash ? '#ffffff' : '#d8cfc0';
    ctx.beginPath();
    ctx.moveTo(0, -28);
    ctx.quadraticCurveTo(22, -26, 26, -8);
    ctx.quadraticCurveTo(16, -18, 0, -20);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = isSweep || this.phase >= 3 ? '#ff3858' : '#c91d36';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(2, -27);
    ctx.quadraticCurveTo(21, -24, 25, -9);
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // 4. Twin orbiting iron censers in Phase 2 & 3
    if (this.phase >= 2) {
      for (let i = 0; i < 2; i++) {
        const a = time * (this.phase >= 3 ? 2.6 : 1.7) + i * Math.PI;
        const ox = Math.round(cx + Math.cos(a) * 34);
        const oy = Math.round(cy - 8 + Math.sin(a) * 16 + hoverBob);
        ctx.fillStyle = '#cca352';
        ctx.fillRect(ox - 3, oy - 3, 6, 6);
        ctx.fillStyle = this.phase >= 3 ? '#fff5e0' : '#ff3858';
        ctx.fillRect(ox - 1, oy - 1, 2, 2);
      }
    }

    this.renderFloatingNumbers(ctx);
  }
}
