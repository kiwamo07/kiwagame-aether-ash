import { BaseBoss } from './baseBoss.js';
import { clamp } from '../core/physics.js';

/**
 * Boss 2: Амальгама Собора (Мутировавший хор).
 *
 * Strict Finite State Machine with rhythmic, geometric, 100% fair bullet-hell patterns.
 *
 * Phase 1 (100% - 50% HP):
 *  - Floats gracefully between arena anchor positions.
 *  - Geometric Rings with guaranteed open corridors (`choir_rings`).
 *  - Stained-Glass Rain from above with pre-highlighted golden SAFE zones (`stained_rain`).
 *  - Telegraphed accelerating golden spears (`vesper_spears`).
 *
 * Phase 2 (< 50% HP — Awakening of the Choir, after 1.5s bullet-clearing transition):
 *  - Rhythmic Jump -> Dash -> Jump choreography (`rhythm_waves`).
 *  - Pulsing Rings + brief-homing choir embers (`pulsing_rings`).
 *  - Shifting Double Stained-Glass Rain (`stained_rain_p2`).
 */
export class CathedralAmalgam extends BaseBoss {
  /**
   * @param {number} centerX
   * @param {number} floorY
   * @param {{left:number, right:number, top:number, bottom:number}} arena
   */
  constructor(centerX, floorY, arena) {
    const w = 46;
    const h = 48;
    super({
      id: 'cathedral-amalgam',
      name: 'АМАЛЬГАМА СОБОРА',
      title: 'Мутировавший хор • Венец Витражей',
      x: centerX - w * 0.5,
      y: floorY - 160,
      w,
      h,
      maxHp: 520,
      phaseThresholds: [0.5],
    });

    this.floorY = floorY;
    this.arena = arena;
    this.arenaCenterX = (arena.left + arena.right) * 0.5;
    this.animTime = 0;

    // Hover target position
    this.targetX = this.x;
    this.targetY = floorY - 160;

    // State machine
    this.smState = 'idle';
    this.smTimer = 0;
    this.patternIndex = 0;
    this.subStep = 0;
    this.ringGapAngle = Math.PI * 0.5;
    this.safeZones = [];
    this.rhythmBeat = 0;
    this.spearHeights = [];
  }

  reset() {
    super.reset();
    this.animTime = 0;
    this.targetX = this.spawnX;
    this.targetY = this.floorY - 160;
    this.smState = 'idle';
    this.smTimer = 0;
    this.patternIndex = 0;
    this.subStep = 0;
    this.safeZones.length = 0;
    this.spearHeights.length = 0;
  }

  activate() {
    super.activate();
    this.smState = 'intro';
    this.smTimer = 0.9;
    this.targetX = this.arenaCenterX - this.w * 0.5;
    this.targetY = this.floorY - 156;
    this.stateVisual = 'idle';
  }

  onHit(_amount, hitInfo, effects) {
    const isHeavy = hitInfo && hitInfo.step === 2;
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.5;
    effects.shakeCamera(isHeavy ? 3.8 : 2.2, isHeavy ? 0.12 : 0.08);
    effects.triggerHitstop(isHeavy ? 0.04 : 0.024);
    effects.spawnBurst(cx, cy, isHeavy ? 12 : 7, '#e6bd67', 115);
    effects.spawnBurst(cx, cy, isHeavy ? 10 : 5, '#c91d36', 95);
    effects.audio.playHit(isHeavy);
  }

  onPhaseChange(_newPhase, effects) {
    this.smState = 'phase_transition';
    this.targetX = this.arenaCenterX - this.w * 0.5;
    this.targetY = this.floorY - 170;
    if (effects.audio && effects.audio.playPhaseRoar) {
      effects.audio.playPhaseRoar();
    } else if (effects.audio) {
      effects.audio.playGateSlam();
    }
  }

  onPhaseTransitionComplete(_newPhase, context) {
    this.patternIndex = 0;
    this._startRhythmWaves(context);
  }

  onDefeated(effects) {
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.5;
    effects.shakeCamera(8.5, 0.48);
    effects.triggerHitstop(0.12);
    effects.spawnBurst(cx, cy, 32, '#f5efe4', 180);
    effects.spawnBurst(cx, cy, 28, '#c91d36', 165);
    effects.spawnBurst(cx, cy, 24, '#e6bd67', 150);
    effects.audio.playVictory();
  }

  update(dt, context) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.animTime += dt;
    if (this.defeated || !this.active) {
      super.update(dt, context);
      return;
    }

    // Smooth hovering glide toward current anchor (strictly bounded inside arena)
    const glideSpeed = this.smState === 'rings_move' ? 8.0 : this.smState === 'vulnerable' ? 4.8 : 3.2;
    this.x += (this.targetX - this.x) * Math.min(1, glideSpeed * dt);
    const bob = Math.sin(this.animTime * 2.6) * 4;
    this.y += (this.targetY + bob - this.y) * Math.min(1, glideSpeed * dt);
    this.x = clamp(this.x, this.arena.left + 16, this.arena.right - this.w - 16);
    this.y = clamp(this.y, this.arena.top + 12, this.floorY - this.h - 6);

    // Pause AI during 1.5s phase transition
    if (super.update(dt, context)) {
      return;
    }

    const { player, bullets, effects } = context;
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.5;

    switch (this.smState) {
      case 'intro': {
        this.stateVisual = 'idle';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          this._chooseNextPattern(context);
        }
        break;
      }

      case 'vulnerable': {
        // Lowers down so player can easily combo from floor or side platforms!
        this.stateVisual = 'vulnerable';
        this.targetY = this.floorY - 64;
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          this._chooseNextPattern(context);
        }
        break;
      }

      // =====================================================
      // PATTERN 1: ХОРАЛЬНЫЕ КОЛЬЦА (Geometric Rings with Gaps)
      // =====================================================
      case 'rings_move': {
        this.stateVisual = 'idle';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          this.smState = 'rings_telegraph';
          this.smTimer = 0.62;
          this.stateVisual = 'telegraph';
          bullets.spawnTelegraph({
            kind: 'ring',
            x: cx,
            y: cy,
            radius: 46,
            duration: 0.62,
            color: '#e6bd67',
          });
        }
        break;
      }

      case 'rings_telegraph': {
        this.stateVisual = 'telegraph';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          this._fireGappedRing(bullets, effects, cx, cy, 14, this.ringGapAngle, this.phase === 2 ? 120 : 108, 'cross');
          this.ringGapAngle += 0.95;
          this.subStep += 1;
          if (this.subStep < 3) {
            this.smState = 'rings_gap';
            this.smTimer = this.phase === 2 ? 0.48 : 0.58;
          } else if (this.phase === 2) {
            this.smState = 'rings_p2_homing';
            this.smTimer = 0.48;
            bullets.spawnTelegraph({ kind: 'ring', x: cx - 22, y: cy, radius: 14, duration: 0.48, color: '#e6bd67' });
            bullets.spawnTelegraph({ kind: 'ring', x: cx + 22, y: cy, radius: 14, duration: 0.48, color: '#e6bd67' });
          } else {
            this._enterVulnerable(1.15);
          }
        }
        break;
      }

      case 'rings_gap': {
        this.stateVisual = 'attack';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          const bType = this.subStep % 2 === 1 ? 'bone' : 'cross';
          this._fireGappedRing(bullets, effects, cx, cy, 14, this.ringGapAngle, this.phase === 2 ? 120 : 108, bType);
          this.ringGapAngle += 0.95;
          this.subStep += 1;
          if (this.subStep < 3) {
            this.smTimer = this.phase === 2 ? 0.48 : 0.58;
          } else if (this.phase === 2) {
            this.smState = 'rings_p2_homing';
            this.smTimer = 0.48;
            bullets.spawnTelegraph({ kind: 'ring', x: cx - 22, y: cy, radius: 14, duration: 0.48, color: '#e6bd67' });
            bullets.spawnTelegraph({ kind: 'ring', x: cx + 22, y: cy, radius: 14, duration: 0.48, color: '#e6bd67' });
          } else {
            this._enterVulnerable(1.15);
          }
        }
        break;
      }

      case 'rings_p2_homing': {
        this.stateVisual = 'telegraph';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          const px = player.x + player.w * 0.5;
          const py = player.y + player.h * 0.5;
          for (let s = -1; s <= 1; s += 2) {
            bullets.spawnBullet({
              type: 'homing',
              x: cx + s * 22,
              y: cy,
              angle: Math.atan2(py - cy, px - (cx + s * 22)) + s * 0.4,
              speed: 102,
              visualRadius: 6,
              damage: 15,
              homingDuration: 0.8,
              turnRate: 1.9,
              life: 4.5,
            });
          }
          this._enterVulnerable(1.35);
        }
        break;
      }

      // =====================================================
      // PATTERN 2: ДОЖДЬ ВИТРАЖЕЙ (Stained-Glass Rain + Safe Zones)
      // =====================================================
      case 'rain_telegraph': {
        this.stateVisual = 'telegraph';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          this._fireStainedRainWave(bullets, effects);
          this.subStep += 1;
          if (this.phase === 2 && this.subStep < 2) {
            // Second shifted safe-zone wave in Phase 2
            this.smState = 'rain_shift_pause';
            this.smTimer = 0.55;
          } else {
            this.smState = 'rain_settle';
            this.smTimer = 0.72;
          }
        }
        break;
      }

      case 'rain_shift_pause': {
        this.stateVisual = 'idle';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          this._prepareStainedRainTelegraph(bullets, 0.8);
          this.smState = 'rain_telegraph';
          this.smTimer = 0.8;
        }
        break;
      }

      case 'rain_settle': {
        this.stateVisual = 'attack';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          this._enterVulnerable(1.45);
        }
        break;
      }

      // =====================================================
      // PATTERN 3 (Phase 1): ВЕЧЕРНИЕ КОПЬЯ (Horizontal Spears)
      // =====================================================
      case 'spears_telegraph': {
        this.stateVisual = 'telegraph';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          for (let i = 0; i < this.spearHeights.length; i++) {
            const sp = this.spearHeights[i];
            bullets.spawnBullet({
              type: 'spear',
              x: sp.fromLeft ? this.arena.left + 8 : this.arena.right - 8,
              y: sp.y,
              angle: sp.fromLeft ? 0 : Math.PI,
              speed: 72,
              accel: 265,
              maxSpeed: 310,
              visualRadius: 5.5,
              damage: 15,
              life: 3.5,
            });
          }
          effects.spawnBurst(cx, cy, 10, '#e6bd67', 85);
          this.smState = 'spears_settle';
          this.smTimer = 0.65;
        }
        break;
      }

      case 'spears_settle': {
        this.stateVisual = 'attack';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          this._enterVulnerable(1.35);
        }
        break;
      }

      // =====================================================
      // PHASE 2 SIGNATURE: РИТМ «ПРЫЖОК — ДЭШ — ПРЫЖОК»
      // =====================================================
      case 'rhythm_beat1_telegraph': {
        // Beat 1: Low horizontal spears -> JUMP!
        this.stateVisual = 'telegraph';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          bullets.spawnBullet({
            type: 'spear',
            x: this.arena.left + 8,
            y: this.floorY - 14,
            angle: 0,
            speed: 85,
            accel: 250,
            maxSpeed: 295,
            visualRadius: 5.5,
            damage: 15,
            life: 3.5,
          });
          bullets.spawnBullet({
            type: 'spear',
            x: this.arena.right - 8,
            y: this.floorY - 14,
            angle: Math.PI,
            speed: 85,
            accel: 250,
            maxSpeed: 295,
            visualRadius: 5.5,
            damage: 15,
            life: 3.5,
          });
          this.smState = 'rhythm_beat1_pause';
          this.smTimer = 0.85; // Clean separation so Beat 1 spears clear before Beat 2 beam activates
        }
        break;
      }

      case 'rhythm_beat1_pause': {
        this.stateVisual = 'attack';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          // Beat 2: Combined vertical + horizontal cathedral beam grid (no safe zone markers!)
          const beamX = clamp(player.x + player.w * 0.5, this.arena.left + 64, this.arena.right - 64);
          bullets.spawnBeam({
            x1: beamX,
            y1: this.arena.top,
            x2: beamX,
            y2: this.floorY,
            visualWidth: 30,
            damage: 20,
            telegraphTime: 0.6,
            activeTime: 0.36,
          });
          const sideBeamX = beamX < this.arenaCenterX ? beamX + 170 : beamX - 170;
          bullets.spawnBeam({
            x1: clamp(sideBeamX, this.arena.left + 40, this.arena.right - 40),
            y1: this.arena.top,
            x2: clamp(sideBeamX, this.arena.left + 40, this.arena.right - 40),
            y2: this.floorY,
            visualWidth: 28,
            damage: 20,
            telegraphTime: 0.6,
            activeTime: 0.36,
          });
          bullets.spawnBeam({
            x1: this.arena.left,
            y1: this.floorY - 94,
            x2: this.arena.right,
            y2: this.floorY - 94,
            visualWidth: 26,
            damage: 20,
            telegraphTime: 0.64,
            activeTime: 0.34,
          });
          if (effects.spawnGothicVfx) {
            effects.spawnGothicVfx('cross', beamX, this.floorY - 128, 6);
          }
          this.smState = 'rhythm_beat2_wait';
          this.smTimer = 0.92;
        }
        break;
      }

      case 'rhythm_beat2_wait': {
        this.stateVisual = this.smTimer > 0.36 ? 'telegraph' : 'attack';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          // Beat 3 telegraph: low spears + pulsing ring -> JUMP!
          bullets.spawnTelegraph({
            kind: 'line',
            x: this.arena.left + 4,
            y: this.floorY - 14,
            x2: this.arena.right - 4,
            y2: this.floorY - 14,
            duration: 0.58,
            color: '#e6bd67',
          });
          bullets.spawnTelegraph({
            kind: 'ring',
            x: cx,
            y: cy,
            radius: 36,
            duration: 0.58,
            color: '#c91d36',
          });
          this.smState = 'rhythm_beat3_telegraph';
          this.smTimer = 0.58;
        }
        break;
      }

      case 'rhythm_beat3_telegraph': {
        this.stateVisual = 'telegraph';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          // Beat 3 fire: low horizontal spears + wide-gap upper ring
          bullets.spawnBullet({
            type: 'spear',
            x: this.arena.left + 8,
            y: this.floorY - 14,
            angle: 0,
            speed: 90,
            accel: 250,
            maxSpeed: 300,
            visualRadius: 5.5,
            damage: 15,
            life: 3.5,
          });
          bullets.spawnBullet({
            type: 'spear',
            x: this.arena.right - 8,
            y: this.floorY - 14,
            angle: Math.PI,
            speed: 90,
            accel: 250,
            maxSpeed: 300,
            visualRadius: 5.5,
            damage: 15,
            life: 3.5,
          });
          this._fireGappedRing(bullets, effects, cx, cy, 12, Math.PI * 0.5, 112, 'cross');
          if (effects.spawnGothicVfx) {
            effects.spawnGothicVfx('shockring', cx, cy, 2, { color: '#c91d36', maxRadius: 96 });
            effects.spawnGothicVfx('bone', cx, cy, 10);
          }
          this.smState = 'rhythm_settle';
          this.smTimer = 0.58;
        }
        break;
      }

      case 'rhythm_settle': {
        this.stateVisual = 'attack';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          this._enterVulnerable(1.15);
        }
        break;
      }

      default: {
        // Fail-safe recovery prevents any possible state-machine softlock
        this._enterVulnerable(1.2);
        break;
      }
    }
  }

  _enterVulnerable(duration) {
    this.smState = 'vulnerable';
    this.smTimer = duration;
    this.stateVisual = 'vulnerable';
    // Choose a fresh horizontal anchor within comfortable reach of platforms
    const anchors = [this.arenaCenterX - 130, this.arenaCenterX, this.arenaCenterX + 130];
    this.targetX = anchors[this.patternIndex % anchors.length] - this.w * 0.5;
    this.targetY = this.floorY - 64;
  }

  _chooseNextPattern(context) {
    if (this.phase === 1) {
      const order = ['rings', 'rain', 'spears'];
      const pick = order[this.patternIndex % order.length];
      this.patternIndex++;
      if (pick === 'rings') this._startChoirRings(context);
      else if (pick === 'rain') this._startStainedRain(context);
      else this._startVesperSpears(context);
    } else {
      const order = ['rhythm', 'rings', 'rain'];
      const pick = order[this.patternIndex % order.length];
      this.patternIndex++;
      if (pick === 'rhythm') this._startRhythmWaves(context);
      else if (pick === 'rings') this._startChoirRings(context);
      else this._startStainedRain(context);
    }
  }

  _startChoirRings(_context) {
    this.targetX = this.arenaCenterX - this.w * 0.5;
    this.targetY = this.floorY - 160;
    this.subStep = 0;
    this.ringGapAngle = Math.PI * 0.5;
    // Glide into center first so the telegraph ring aligns 1:1 with the bullet origin
    this.smState = 'rings_move';
    this.smTimer = 0.36;
    this.stateVisual = 'idle';
  }

  _fireGappedRing(bullets, effects, cx, cy, count, gapCenterAngle, speed, bulletType = 'orb') {
    const gapHalfRad = 0.58; // ~66 degree guaranteed open corridor!
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + gapCenterAngle * 0.15;
      let diff = a - gapCenterAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < gapHalfRad) continue;

      bullets.spawnBullet({
        type: bulletType,
        x: cx + Math.cos(a) * 16,
        y: cy + Math.sin(a) * 16,
        angle: a,
        speed,
        visualRadius: 5.8,
        damage: 15,
        life: 5.2,
      });
    }
    effects.spawnBurst(cx, cy, 10, '#cca352', 85);
    if (effects.spawnGothicVfx) {
      effects.spawnGothicVfx('cross', cx, cy, 4);
      effects.spawnGothicVfx('blood', cx, cy, 8);
    }
  }

  _startStainedRain({ bullets }) {
    this.targetX = this.arenaCenterX - this.w * 0.5;
    this.targetY = this.floorY - 192;
    this.subStep = 0;
    this._prepareStainedRainTelegraph(bullets, 0.85);
    this.smState = 'rain_telegraph';
    this.smTimer = 0.85;
    this.stateVisual = 'telegraph';
  }

  _prepareStainedRainTelegraph(bullets, duration) {
    // Open gaps remain physically navigable, but NO glowing safe_zone markers are shown!
    const arenaW = this.arena.right - this.arena.left;
    const zoneW = 80;
    const shift = (this.patternIndex + this.subStep) % 2 === 0 ? 0 : 76;
    const z1 = this.arena.left + 58 + shift;
    const z2 = this.arena.left + arenaW - 138 - shift;
    this.safeZones = [
      { left: z1, right: z1 + zoneW },
      { left: z2, right: z2 + zoneW },
    ];

    // Draw warning drop lines for danger columns + add a horizontal beam sweep on wave 2!
    const spacing = 40;
    for (let x = this.arena.left + 22; x < this.arena.right - 18; x += spacing) {
      if (this._isInsideSafeZone(x)) continue;
      bullets.spawnTelegraph({
        kind: 'line',
        x,
        y: this.arena.top,
        x2: x,
        y2: this.floorY,
        duration,
        color: '#c91d36',
      });
    }
    if (this.phase === 2) {
      bullets.spawnBeam({
        x1: this.arena.left,
        y1: this.floorY - (this.subStep % 2 === 0 ? 32 : 98),
        x2: this.arena.right,
        y2: this.floorY - (this.subStep % 2 === 0 ? 32 : 98),
        visualWidth: 28,
        damage: 20,
        telegraphTime: duration,
        activeTime: 0.34,
      });
    }
  }

  _isInsideSafeZone(x) {
    const margin = 10;
    for (let i = 0; i < this.safeZones.length; i++) {
      const z = this.safeZones[i];
      if (x >= z.left - margin && x <= z.right + margin) return true;
    }
    return false;
  }

  _fireStainedRainWave(bullets, effects) {
    const spacing = 40;
    for (let x = this.arena.left + 22; x < this.arena.right - 18; x += spacing) {
      if (this._isInsideSafeZone(x)) continue;
      bullets.spawnBullet({
        type: 'spear',
        x,
        y: this.arena.top + 8,
        angle: Math.PI * 0.5,
        speed: 75,
        accel: 220,
        maxSpeed: 295,
        visualRadius: 5.5,
        damage: 15,
        life: 3.0,
        colorOuter: '#d41e3a',
      });
    }
    effects.shakeCamera(2.8, 0.14);
  }

  _startVesperSpears({ bullets }) {
    this.targetY = this.floorY - 166;
    // 3 horizontal spears at readable heights with wide gaps (floor/mid/high)
    const layouts = [
      [
        { y: this.floorY - 14, fromLeft: true },
        { y: this.floorY - 74, fromLeft: false },
        { y: this.floorY - 132, fromLeft: true },
      ],
      [
        { y: this.floorY - 14, fromLeft: false },
        { y: this.floorY - 74, fromLeft: true },
        { y: this.floorY - 132, fromLeft: false },
      ],
    ];
    this.spearHeights = layouts[this.patternIndex % layouts.length];
    const dur = 0.65;
    for (let i = 0; i < this.spearHeights.length; i++) {
      const sp = this.spearHeights[i];
      bullets.spawnTelegraph({
        kind: 'line',
        x: this.arena.left + 4,
        y: sp.y,
        x2: this.arena.right - 4,
        y2: sp.y,
        duration: dur,
        color: '#e6bd67',
      });
    }
    this.smState = 'spears_telegraph';
    this.smTimer = dur;
    this.stateVisual = 'telegraph';
  }

  _startRhythmWaves({ bullets }) {
    this.targetX = this.arenaCenterX - this.w * 0.5;
    this.targetY = this.floorY - 164;
    const dur = 0.58;
    // Telegraph Beat 1 (low spears -> JUMP)
    bullets.spawnTelegraph({
      kind: 'line',
      x: this.arena.left + 4,
      y: this.floorY - 14,
      x2: this.arena.right - 4,
      y2: this.floorY - 14,
      duration: dur,
      color: '#e6bd67',
    });
    this.smState = 'rhythm_beat1_telegraph';
    this.smTimer = dur;
    this.stateVisual = 'telegraph';
  }

  render(ctx, time) {
    const cx = Math.round(this.x + this.w * 0.5);
    const cy = Math.round(this.y + this.h * 0.5);

    if (this.defeated) {
      this.renderFloatingNumbers(ctx);
      return;
    }

    this.renderStateHalo(ctx, cx, cy, 38, time);

    const flash = this.hitFlashTimer > 0;
    const isTelegraph = this.stateVisual === 'telegraph';
    const isPhase2 = this.phase >= 2;

    ctx.save();
    ctx.translate(cx, cy);

    // Rotating tarnished gold stained-glass halo behind choir
    ctx.save();
    ctx.rotate(time * (isPhase2 ? 1.1 : 0.45));
    ctx.strokeStyle = flash ? '#ffffff' : isTelegraph ? '#fff3cf' : '#9e7b38';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 27, 0, Math.PI * 2);
    ctx.stroke();

    const spokes = isPhase2 ? 8 : 6;
    for (let k = 0; k < spokes; k++) {
      const a = (k * Math.PI * 2) / spokes;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 18, Math.sin(a) * 18);
      ctx.lineTo(Math.cos(a) * 32, Math.sin(a) * 32);
      ctx.stroke();
    }
    ctx.restore();

    // Flowing ceremonial crimson choir ribbons hanging below
    for (let r = -1; r <= 1; r++) {
      const sway = Math.sin(time * 4.5 + r * 1.4) * 5;
      ctx.fillStyle = flash ? '#ffffff' : '#8a1224';
      ctx.beginPath();
      ctx.moveTo(r * 10 - 3, 14);
      ctx.lineTo(r * 10 + 3, 14);
      ctx.lineTo(r * 10 + sway, 38);
      ctx.closePath();
      ctx.fill();
    }

    // Obsidian cathedral reliquary core
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(18, -6);
    ctx.lineTo(14, 18);
    ctx.lineTo(-14, 18);
    ctx.lineTo(-18, -6);
    ctx.closePath();
    ctx.fillStyle = flash ? '#ffffff' : '#1b1626';
    ctx.fill();
    ctx.strokeStyle = isTelegraph ? '#f5d487' : '#cca352';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Central crimson stained-glass eye
    ctx.beginPath();
    ctx.arc(0, -2, isPhase2 ? 9 : 7, 0, Math.PI * 2);
    ctx.fillStyle = flash ? '#ffffff' : isTelegraph ? '#ff526d' : '#c91d36';
    ctx.fill();
    ctx.fillStyle = '#fff6e8';
    ctx.fillRect(-1, -7, 2, 10);

    // Three floating Choir Bone Masks orbiting the reliquary
    const maskCount = 3;
    for (let m = 0; m < maskCount; m++) {
      const a = time * (isPhase2 ? -1.4 : -0.75) + (m * Math.PI * 2) / maskCount;
      const mx = Math.round(Math.cos(a) * 24);
      const my = Math.round(Math.sin(a) * 16);
      ctx.fillStyle = flash ? '#ffffff' : '#e0d6c5';
      ctx.fillRect(mx - 4, my - 5, 8, 10);
      ctx.fillStyle = isPhase2 ? '#ff2a48' : '#120f1a';
      ctx.fillRect(mx - 2, my - 2, 2, 2);
      ctx.fillRect(mx + 1, my - 2, 2, 2);
      ctx.fillRect(mx - 1, my + 2, 2, 2); // singing mouth
    }

    ctx.restore();
    this.renderFloatingNumbers(ctx);
  }
}
