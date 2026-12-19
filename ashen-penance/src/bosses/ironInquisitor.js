import { BaseBoss } from './baseBoss.js';
import { clamp } from '../core/physics.js';

/**
 * Boss 1: Железный Инквизитор (Узник-надзиратель).
 *
 * Strict Finite State Machine — NEVER launches two incompatible attacks at once.
 * Every attack follows: Telegraph (0.55-0.75s) -> Active Pattern -> Vulnerable Punishment Window.
 *
 * Phase 1 (100% - 55% HP):
 *  1. Веер цепей (Chain Fan): 2 offset projectile fans with guaranteed dodge corridors.
 *  2. Карающий прыжок (Punishing Leap): telegraphed floor drop + jumpable ground shockwaves.
 *  3. Крест покаяния (Penance Cross): 2 perpendicular telegraphed beams leaving safe corners/ledges.
 *
 * Phase 2 (< 55% HP — Mutation, after 1.5s bullet-clearing transition):
 *  - Unfurls mutated bone/crimson wings & chain tendrils.
 *  - Adds Center-Arena Spiral Bullet Hell (slow, wide readable gaps for weaving & attacking).
 *  - Sequentially chains upgraded patterns with guaranteed recovery windows.
 */
export class IronInquisitor extends BaseBoss {
  /**
   * @param {number} centerX
   * @param {number} floorY
   * @param {{left:number, right:number, top:number, bottom:number}} arena
   */
  constructor(centerX, floorY, arena) {
    const w = 34;
    const h = 56;
    super({
      id: 'iron-inquisitor',
      name: 'ЖЕЛЕЗНЫЙ ИНКВИЗИТОР',
      title: 'Узник-надзиратель • Хранитель Цепей',
      x: centerX - w * 0.5,
      y: floorY - h,
      w,
      h,
      maxHp: 420,
      phaseThresholds: [0.55],
    });

    this.floorY = floorY;
    this.arena = arena;
    this.arenaCenterX = (arena.left + arena.right) * 0.5;
    this.facing = -1;
    this.animTime = 0;

    // Strict State Machine fields
    this.smState = 'idle';
    this.smTimer = 0;
    this.patternIndex = 0;

    // Leap trajectory state
    this.leapStartX = this.x;
    this.leapStartY = this.y;
    this.leapTargetX = this.x;
    this.leapDuration = 0.44;
    this.leapElapsed = 0;
    this.leapChainToCross = false;

    // Fan & spiral state
    this.aimAngle = Math.PI;
    this.spiralAngle = 0;
    this.spiralFireTimer = 0;
    this.spiralStartX = this.x;
    this.spiralStartY = this.y;
  }

  reset() {
    super.reset();
    this.facing = -1;
    this.animTime = 0;
    this.smState = 'idle';
    this.smTimer = 0;
    this.patternIndex = 0;
    this.leapChainToCross = false;
  }

  activate() {
    super.activate();
    this.smState = 'intro';
    this.smTimer = 0.85;
    this.stateVisual = 'idle';
  }

  onHit(_amount, hitInfo, effects) {
    const isHeavy = hitInfo && hitInfo.step === 2;
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.45;
    effects.shakeCamera(isHeavy ? 3.8 : 2.2, isHeavy ? 0.12 : 0.08);
    effects.triggerHitstop(isHeavy ? 0.04 : 0.024);
    effects.spawnBurst(cx, cy, isHeavy ? 12 : 7, '#d8cfc0', 110);
    effects.spawnBurst(cx, cy, isHeavy ? 10 : 5, '#c91d36', 95);
    effects.audio.playHit(isHeavy);
  }

  onPhaseChange(_newPhase, effects) {
    // Gently pull boss back toward ground during mutation pause
    this.smState = 'phase_transition';
    this.smTimer = 0;
    this.leapChainToCross = false;
    if (effects.audio && effects.audio.playPhaseRoar) {
      effects.audio.playPhaseRoar();
    } else if (effects.audio) {
      effects.audio.playGateSlam();
    }
  }

  onPhaseTransitionComplete(_newPhase, context) {
    // Start Phase 2 with the iconic Mutation Spiral!
    this.patternIndex = 0;
    this._startSpiralMove(context);
  }

  onDefeated(effects) {
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.5;
    effects.shakeCamera(8.0, 0.42);
    effects.triggerHitstop(0.11);
    effects.spawnBurst(cx, cy, 28, '#d8cfc0', 170);
    effects.spawnBurst(cx, cy, 26, '#c91d36', 160);
    effects.spawnBurst(cx, cy, 20, '#e6bd67', 145);
    effects.audio.playVictory();
  }

  update(dt, context) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.animTime += dt;
    if (this.defeated || !this.active) {
      super.update(dt, context);
      return;
    }

    // Lock AI during 1.5s phase transition pause
    if (super.update(dt, context)) {
      this.x = clamp(this.x, this.arena.left + 12, this.arena.right - this.w - 12);
      this.y += (this.floorY - this.h - this.y) * Math.min(1, dt * 6);
      return;
    }

    const { player, bullets, effects } = context;
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.45;
    const px = player.x + player.w * 0.5;
    const py = player.y + player.h * 0.5;

    this.contactHitboxes.length = 0;

    switch (this.smState) {
      case 'intro': {
        this.facing = px >= cx ? 1 : -1;
        this.stateVisual = 'idle';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          this._chooseNextPattern(context);
        }
        break;
      }

      case 'vulnerable': {
        // Explicit punishment window: boss rests, clearly glowing pale bone
        this.facing = px >= cx ? 1 : -1;
        this.stateVisual = 'vulnerable';
        this.y = this.floorY - this.h;
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          this._chooseNextPattern(context);
        }
        break;
      }

      // =====================================================
      // PATTERN 1: ВЕЕР ЦЕПЕЙ (Offset Double Chain Fan)
      // =====================================================
      case 'fan_telegraph': {
        this.facing = px >= cx ? 1 : -1;
        this.stateVisual = 'telegraph';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          this._fireFanVolley(bullets, effects, 5, 0, this.phase === 2 ? 148 : 128, 'cross');
          this.smState = 'fan_gap';
          this.smTimer = this.phase === 2 ? 0.36 : 0.44;
        }
        break;
      }

      case 'fan_gap': {
        this.stateVisual = 'attack';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          // Second volley offset by half step with spinning bone shards!
          this._fireFanVolley(bullets, effects, 6, 0.14, this.phase === 2 ? 152 : 130, 'bone');
          if (this.phase === 2) {
            this.smState = 'fan_p2_homing_wait';
            this.smTimer = 0.48;
            // Mandatory telegraph rings before homing orbs spawn
            bullets.spawnTelegraph({ kind: 'ring', x: cx - 18, y: cy - 12, radius: 15, duration: 0.48, color: '#e6bd67' });
            bullets.spawnTelegraph({ kind: 'ring', x: cx + 18, y: cy - 12, radius: 15, duration: 0.48, color: '#e6bd67' });
          } else {
            this._enterVulnerable(1.0);
          }
        }
        break;
      }

      case 'fan_p2_homing_wait': {
        this.stateVisual = 'telegraph';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          // Third quick cross fan + 2 limited-homing blood orbs
          this._fireFanVolley(bullets, effects, 5, 0, 142, 'cross');
          for (let s = -1; s <= 1; s += 2) {
            bullets.spawnBullet({
              type: 'homing',
              x: cx + s * 18,
              y: cy - 12,
              angle: Math.atan2(py - (cy - 12), px - (cx + s * 18)) + s * 0.38,
              speed: 122,
              visualRadius: 6,
              damage: 15,
              homingDuration: 0.85,
              turnRate: 2.1,
              life: 4.5,
            });
          }
          effects.spawnBurst(cx, cy - 10, 10, '#e6bd67', 95);
          if (effects.spawnGothicVfx) {
            effects.spawnGothicVfx('cross', cx, cy - 10, 4);
            effects.spawnGothicVfx('blood', cx, cy, 10);
          }
          this._enterVulnerable(0.95);
        }
        break;
      }

      // =====================================================
      // PATTERN 2: КАРАЮЩИЙ ПРЫЖОК (Telegraphed Leap + Waves)
      // =====================================================
      case 'leap_telegraph': {
        this.stateVisual = 'telegraph';
        this.facing = this.leapTargetX + this.w * 0.5 >= cx ? 1 : -1;
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          this.leapStartX = this.x;
          this.leapStartY = this.y;
          this.leapElapsed = 0;
          this.smState = 'leap_air';
        }
        break;
      }

      case 'leap_air': {
        this.stateVisual = 'attack';
        this.leapElapsed += dt;
        const t = clamp(this.leapElapsed / this.leapDuration, 0, 1);
        this.x = this.leapStartX + (this.leapTargetX - this.leapStartX) * t;
        const arcH = 128;
        this.y = this.floorY - this.h - Math.sin(t * Math.PI) * arcH;

        // Descending slam hurtbox (only during final drop quarter)
        if (t > 0.75) {
          this.contactHitboxes.push({
            x: this.x - 4,
            y: this.y + 12,
            w: this.w + 8,
            h: this.h - 10,
            damage: 20,
          });
        }

        if (t >= 1) {
          this.x = this.leapTargetX;
          this.y = this.floorY - this.h;
          const landCx = this.x + this.w * 0.5;
          effects.shakeCamera(7.0, 0.28);
          effects.spawnBurst(landCx, this.floorY - 2, 20, '#d8cfc0', 130);
          if (effects.spawnGothicVfx) {
            effects.spawnGothicVfx('blood', landCx, this.floorY - 10, 18);
            effects.spawnGothicVfx('bone', landCx, this.floorY - 8, 12);
            effects.spawnGothicVfx('cross', landCx, this.floorY - 22, 6);
            effects.spawnGothicVfx('shockring', landCx, this.floorY - 6, 2, { color: '#c91d36', maxRadius: 86 });
          }
          if (effects.triggerScreenFlash) {
            effects.triggerScreenFlash('#c91d36', 0.16);
          }
          effects.audio.playGateSlam();

          // Two fast jumpable shockwaves racing left and right along the floor
          const waveSpeed = this.phase === 2 ? 225 : 195;
          bullets.spawnBullet({
            type: 'wave',
            x: landCx - 16,
            y: this.floorY,
            vx: -waveSpeed,
            vy: 0,
            visualW: 24,
            visualH: 15,
            damage: 15,
            life: 3.2,
          });
          bullets.spawnBullet({
            type: 'wave',
            x: landCx + 16,
            y: this.floorY,
            vx: waveSpeed,
            vy: 0,
            visualW: 24,
            visualH: 15,
            damage: 15,
            life: 3.2,
          });

          // Erupt bone shards upward on slam!
          const shardCount = this.phase === 2 ? 5 : 3;
          for (let k = 0; k < shardCount; k++) {
            const a = -Math.PI * 0.82 + (k / (shardCount - 1)) * Math.PI * 0.64;
            bullets.spawnBullet({
              type: 'bone',
              x: landCx,
              y: this.floorY - 18,
              angle: a,
              speed: this.phase === 2 ? 128 : 112,
              visualRadius: 5.5,
              damage: 15,
              life: 3.4,
            });
          }

          if (this.leapChainToCross) {
            this.leapChainToCross = false;
            this.smState = 'leap_to_cross_pause';
            this.smTimer = 0.42;
          } else {
            this._enterVulnerable(1.05);
          }
        }
        break;
      }

      case 'leap_to_cross_pause': {
        // Strict sequential handoff: shockwaves pass before Cross telegraphs!
        this.stateVisual = 'idle';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          this._startPenanceCross(context);
        }
        break;
      }

      // =====================================================
      // PATTERN 3: КРЕСТ ПОКАЯНИЯ (Perpendicular Telegraphed Beams)
      // =====================================================
      case 'cross_wait': {
        this.stateVisual = this.smTimer > 0.45 ? 'telegraph' : 'attack';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          if (this.phase === 2 && !this._crossDiagFired) {
            this._crossDiagFired = true;
            // Follow orthogonal Penance Cross with a dramatic diagonal X-Cross + high horizontal laser!
            const reach = 380;
            const dcx = this.arenaCenterX;
            const dcy = this.floorY - 102;
            for (const a of [Math.PI * 0.23, Math.PI * 0.77]) {
              bullets.spawnBeam({
                x1: dcx - Math.cos(a) * reach,
                y1: dcy - Math.sin(a) * reach,
                x2: dcx + Math.cos(a) * reach,
                y2: dcy + Math.sin(a) * reach,
                visualWidth: 28,
                damage: 20,
                telegraphTime: 0.64,
                activeTime: 0.36,
              });
            }
            bullets.spawnBeam({
              x1: this.arena.left,
              y1: this.floorY - 96,
              x2: this.arena.right,
              y2: this.floorY - 96,
              visualWidth: 26,
              damage: 20,
              telegraphTime: 0.64,
              activeTime: 0.36,
            });
            if (effects.spawnGothicVfx) {
              effects.spawnGothicVfx('cross', dcx, dcy, 8);
              effects.spawnGothicVfx('shockring', dcx, dcy, 1, { color: '#e6bd67', maxRadius: 90 });
            }
            this.smTimer = 0.95;
          } else {
            this._enterVulnerable(this.phase === 2 ? 1.0 : 1.1);
          }
        }
        break;
      }

      // =====================================================
      // PHASE 2 SIGNATURE: СПИРАЛЬ МУТАЦИИ (Center Arena Spiral)
      // =====================================================
      case 'spiral_move': {
        this.stateVisual = 'idle';
        this.smTimer -= dt;
        const t = clamp(1 - this.smTimer / 0.55, 0, 1);
        const targetX = this.arenaCenterX - this.w * 0.5;
        const targetY = this.floorY - 140;
        this.x = this.spiralStartX + (targetX - this.spiralStartX) * t;
        this.y = this.spiralStartY + (targetY - this.spiralStartY) * t;
        if (this.smTimer <= 0) {
          this.x = targetX;
          this.y = targetY;
          this.smState = 'spiral_telegraph';
          this.smTimer = 0.65;
          bullets.spawnTelegraph({
            kind: 'ring',
            x: this.arenaCenterX,
            y: targetY + this.h * 0.5,
            radius: 44,
            duration: 0.65,
            color: '#e6bd67',
          });
        }
        break;
      }

      case 'spiral_telegraph': {
        this.stateVisual = 'telegraph';
        this.smTimer -= dt;
        if (this.smTimer <= 0) {
          this.smState = 'spiral_fire';
          this.smTimer = 3.0;
          this.spiralAngle = 0;
          this.spiralFireTimer = 0;
        }
        break;
      }

      case 'spiral_fire': {
        this.stateVisual = 'attack';
        this.smTimer -= dt;
        this.spiralFireTimer -= dt;
        // Gentle hover while spinning slow readable 5-arm crimson spiral
        this.y = this.floorY - 140 + Math.sin(this.animTime * 4) * 5;

        if (this.spiralFireTimer <= 0) {
          this.spiralFireTimer = 0.21;
          const scx = this.x + this.w * 0.5;
          const scy = this.y + this.h * 0.45;
          const arms = 5;
          const useCross = Math.floor(this.spiralAngle * 4) % 2 === 0;
          for (let k = 0; k < arms; k++) {
            const a = this.spiralAngle + (k * Math.PI * 2) / arms;
            bullets.spawnBullet({
              type: useCross ? 'cross' : 'bone',
              x: scx + Math.cos(a) * 14,
              y: scy + Math.sin(a) * 14,
              angle: a,
              speed: 108,
              visualRadius: 5.5,
              damage: 15,
              life: 4.8,
            });
          }
          if (effects.spawnGothicVfx && Math.random() < 0.45) {
            effects.spawnGothicVfx('cross', scx, scy, 1);
            effects.spawnGothicVfx('blood', scx, scy, 3);
          }
          this.spiralAngle += 0.29;
        }

        if (this.smTimer <= 0) {
          this.smState = 'spiral_land';
          this.smTimer = 0.35;
          this.spiralStartY = this.y;
        }
        break;
      }

      case 'spiral_land': {
        this.stateVisual = 'idle';
        this.smTimer -= dt;
        const t = clamp(1 - this.smTimer / 0.35, 0, 1);
        this.y = this.spiralStartY + (this.floorY - this.h - this.spiralStartY) * t;
        if (this.smTimer <= 0) {
          this.y = this.floorY - this.h;
          this._enterVulnerable(1.3);
        }
        break;
      }

      default: {
        // Fail-safe recovery prevents any possible state-machine softlock
        this.y = this.floorY - this.h;
        this._enterVulnerable(1.0);
        break;
      }
    }

    // Hard clamp inside arena bounds so boss can never leave the arena
    this.x = clamp(this.x, this.arena.left + 12, this.arena.right - this.w - 12);
    this.y = clamp(this.y, this.arena.top + 8, this.floorY - this.h);
  }

  _enterVulnerable(duration) {
    this.smState = 'vulnerable';
    this.smTimer = duration;
    this.stateVisual = 'vulnerable';
  }

  _chooseNextPattern(context) {
    if (this.phase === 1) {
      const order = ['fan', 'leap', 'cross'];
      const pick = order[this.patternIndex % order.length];
      this.patternIndex++;
      if (pick === 'fan') this._startChainFan(context);
      else if (pick === 'leap') this._startPunishingLeap(context, false);
      else this._startPenanceCross(context);
    } else {
      const order = ['spiral', 'fan', 'leap_cross'];
      const pick = order[this.patternIndex % order.length];
      this.patternIndex++;
      if (pick === 'spiral') this._startSpiralMove(context);
      else if (pick === 'fan') this._startChainFan(context);
      else this._startPunishingLeap(context, true);
    }
  }

  _startChainFan({ player, bullets }) {
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.42;
    const px = player.x + player.w * 0.5;
    const py = player.y + player.h * 0.5;
    this.aimAngle = Math.atan2(py - cy, px - cx);

    const telegraphDur = this.phase === 2 ? 0.55 : 0.62;
    this.smState = 'fan_telegraph';
    this.smTimer = telegraphDur;
    this.stateVisual = 'telegraph';

    // Draw telegraph rays for the first fan
    const spread = 0.28;
    for (let k = -2; k <= 2; k++) {
      const a = this.aimAngle + k * spread;
      bullets.spawnTelegraph({
        kind: 'line',
        x: cx,
        y: cy,
        x2: cx + Math.cos(a) * 165,
        y2: cy + Math.sin(a) * 165,
        duration: telegraphDur,
        color: '#e6bd67',
      });
    }
  }

  _fireFanVolley(bullets, effects, count, offsetRad, speed, bulletType = 'orb') {
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.42;
    const spread = 0.26;
    const half = (count - 1) * 0.5;
    for (let i = 0; i < count; i++) {
      const a = this.aimAngle + (i - half) * spread + offsetRad;
      bullets.spawnBullet({
        type: bulletType,
        x: cx,
        y: cy,
        angle: a,
        speed,
        visualRadius: 6,
        damage: 15,
        life: 4.5,
      });
    }
    effects.spawnBurst(cx, cy, 10, '#c91d36', 90);
    if (effects.spawnGothicVfx) {
      effects.spawnGothicVfx('blood', cx, cy, 7);
      effects.spawnGothicVfx('bone', cx, cy, 3);
    }
  }

  _startPunishingLeap({ player, bullets }, chainToCross) {
    const targetCenter = clamp(
      player.x + player.w * 0.5,
      this.arena.left + 44,
      this.arena.right - 44
    );
    this.leapTargetX = targetCenter - this.w * 0.5;
    this.leapChainToCross = chainToCross;

    const telegraphDur = this.phase === 2 ? 0.58 : 0.66;
    this.smState = 'leap_telegraph';
    this.smTimer = telegraphDur;
    this.stateVisual = 'telegraph';

    bullets.spawnTelegraph({
      kind: 'floor_zone',
      x: targetCenter,
      y: this.floorY,
      w: 58,
      h: 96,
      duration: telegraphDur,
    });
  }

  _startPenanceCross({ player, bullets }) {
    const crossX = clamp(
      player.x + player.w * 0.5,
      this.arena.left + 72,
      this.arena.right - 72
    );
    // Horizontal beam at ground running height + twin vertical pillars (combined V+H grid, no safe zones!)
    const crossY = this.floorY - 26;
    const telegraphTime = this.phase === 2 ? 0.68 : 0.74;
    const activeTime = 0.42;

    bullets.spawnBeam({
      x1: this.arena.left,
      y1: crossY,
      x2: this.arena.right,
      y2: crossY,
      visualWidth: 28,
      damage: 20,
      telegraphTime,
      activeTime,
    });
    bullets.spawnBeam({
      x1: crossX,
      y1: this.arena.top,
      x2: crossX,
      y2: this.floorY,
      visualWidth: 30,
      damage: 20,
      telegraphTime,
      activeTime,
    });
    const secondV = crossX < this.arenaCenterX ? crossX + 185 : crossX - 185;
    bullets.spawnBeam({
      x1: clamp(secondV, this.arena.left + 44, this.arena.right - 44),
      y1: this.arena.top,
      x2: clamp(secondV, this.arena.left + 44, this.arena.right - 44),
      y2: this.floorY,
      visualWidth: 28,
      damage: 20,
      telegraphTime,
      activeTime,
    });

    this.smState = 'cross_wait';
    this.smTimer = telegraphTime + activeTime + 0.14;
    this._crossDiagFired = false;
    this.stateVisual = 'telegraph';
  }

  _startSpiralMove(_context) {
    this.spiralStartX = this.x;
    this.spiralStartY = this.y;
    this.smState = 'spiral_move';
    this.smTimer = 0.55;
    this.stateVisual = 'idle';
  }

  render(ctx, time) {
    const cx = Math.round(this.x + this.w * 0.5);
    const bottomY = Math.round(this.y + this.h);
    const midY = Math.round(this.y + this.h * 0.5);

    if (this.defeated) {
      // Fallen iron mitre & shattered chains
      ctx.fillStyle = '#2a2436';
      ctx.fillRect(cx - 16, this.floorY - 8, 32, 8);
      ctx.fillStyle = '#9e7b38';
      ctx.fillRect(cx - 8, this.floorY - 14, 16, 6);
      this.renderFloatingNumbers(ctx);
      return;
    }

    this.renderStateHalo(ctx, cx, midY, 34, time);

    const flash = this.hitFlashTimer > 0;
    const isTelegraph = this.stateVisual === 'telegraph';
    const isVulnerable = this.stateVisual === 'vulnerable';
    const isMutated = this.phase >= 2;
    const kneel = isVulnerable ? 5 : 0;

    ctx.save();
    ctx.translate(cx, bottomY);
    ctx.scale(this.facing, 1);

    // Phase 2 Mutated Bone-Crimson Wings & Chain Tentacles (behind torso)
    if (isMutated) {
      const flap = Math.sin(time * 7.5) * 7;
      for (let side = -1; side <= 1; side += 2) {
        ctx.save();
        ctx.scale(side, 1);
        // Crimson fleshy wing membrane
        ctx.fillStyle = flash ? '#ffffff' : '#8a1224';
        ctx.beginPath();
        ctx.moveTo(6, -34 + kneel);
        ctx.lineTo(38, -54 + flap);
        ctx.lineTo(32, -26 + flap * 0.6);
        ctx.lineTo(12, -18 + kneel);
        ctx.closePath();
        ctx.fill();

        // Bone wing ribs
        ctx.strokeStyle = flash ? '#ffffff' : '#e0d6c5';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(6, -34 + kneel);
        ctx.lineTo(38, -54 + flap);
        ctx.moveTo(10, -30 + kneel);
        ctx.lineTo(33, -36 + flap * 0.7);
        ctx.stroke();

        // Swaying chain tendril
        const whip = Math.sin(time * 9 + side) * 6;
        ctx.strokeStyle = '#cca352';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(10, -24 + kneel);
        ctx.quadraticCurveTo(26, -16 + whip, 36, -6 - whip);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Heavy iron armored boots
    ctx.fillStyle = flash ? '#ffffff' : '#191524';
    ctx.fillRect(-12, -14, 9, 14);
    ctx.fillRect(3, -14, 9, 14);

    // Towering obsidian cathedral plate robe
    ctx.fillStyle = flash ? '#ffffff' : '#211c2d';
    ctx.fillRect(-15, -42 + kneel, 30, 30 - kneel);

    // Crimson inquisitor stole & tarnished gold trim
    ctx.fillStyle = flash ? '#ff2a48' : '#a8162c';
    ctx.fillRect(-5, -42 + kneel, 10, 32 - kneel);
    ctx.fillStyle = isTelegraph ? '#fff3cf' : '#cca352';
    ctx.fillRect(-15, -42 + kneel, 30, 3);
    ctx.fillRect(-6, -42 + kneel, 1, 30 - kneel);
    ctx.fillRect(5, -42 + kneel, 1, 30 - kneel);

    // Broad iron pauldrons with chains
    ctx.fillStyle = flash ? '#ffffff' : '#352e45';
    ctx.fillRect(-19, -43 + kneel, 10, 10);
    ctx.fillRect(9, -43 + kneel, 10, 10);
    ctx.fillStyle = '#9e7b38';
    ctx.fillRect(-18, -42 + kneel, 8, 2);
    ctx.fillRect(10, -42 + kneel, 8, 2);

    // Tall Iron Inquisitor Mitre / Cage Helm
    ctx.beginPath();
    ctx.moveTo(-9, -42 + kneel);
    ctx.lineTo(0, -62 + kneel);
    ctx.lineTo(9, -42 + kneel);
    ctx.closePath();
    ctx.fillStyle = flash ? '#ffffff' : '#2f293d';
    ctx.fill();

    // Bone face grate & burning crimson eyes
    ctx.fillStyle = flash ? '#ffffff' : '#e0d6c5';
    ctx.fillRect(-5, -50 + kneel, 10, 8);
    ctx.fillStyle = isTelegraph ? '#fff5e0' : isMutated ? '#ff2a48' : '#c91d36';
    ctx.fillRect(-3, -47 + kneel, 2, 2);
    ctx.fillRect(2, -47 + kneel, 2, 2);

    // Heavy iron censer-flail weapon
    const weaponLift = isTelegraph ? -16 : isVulnerable ? 6 : 0;
    ctx.fillStyle = '#9c9284';
    ctx.fillRect(12, -38 + kneel + weaponLift, 3, 28);
    ctx.fillStyle = isTelegraph ? '#f5d487' : '#c91d36';
    ctx.beginPath();
    ctx.arc(13, -40 + kneel + weaponLift, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    this.renderFloatingNumbers(ctx);
  }
}
