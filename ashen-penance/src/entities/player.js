import { resolveSolidMovement, moveTowards, clamp } from '../core/physics.js';
import { drawAdditiveGlow, drawGroundShadow } from '../core/gfx.js';

const CONSTANTS = Object.freeze({
  WIDTH: 14,
  HEIGHT: 28,
  MAX_HP: 100,

  RUN_SPEED: 168,
  GROUND_ACCEL: 1900,
  GROUND_DECEL: 2300,
  AIR_ACCEL: 1300,
  AIR_DECEL: 720,

  GRAVITY_UP: 920,
  GRAVITY_DOWN: 1340,
  MAX_FALL_SPEED: 420,
  JUMP_VELOCITY: -348,
  JUMP_CUT_MULTIPLIER: 0.46,
  JUMP_CUT_MIN_VY: -90,

  COYOTE_TIME: 0.12,
  JUMP_BUFFER_TIME: 0.12,

  DASH_SPEED: 415,
  DASH_DURATION: 0.18,
  DASH_IFRAMES: 0.25,
  DASH_COOLDOWN: 0.6,
  DASH_BUFFER_TIME: 0.08,
  GHOST_INTERVAL: 0.026,
  MAX_GHOSTS: 10,

  ATTACK_BUFFER_TIME: 0.14,
  COMBO_WINDOW: 0.3,
  RECOIL_SPEED: 118,
  RECOIL_DURATION: 0.09,

  DAMAGE_IFRAMES: 1.0,
  HURT_STUN_TIME: 0.16,

  BASE_MAX_FLASKS: 2,
  FLASK_HEAL_AMOUNT: 35,
  FLASK_COOLDOWN: 0.55,
  DROP_THROUGH_TIME: 0.22,
  GRAZE_DASH_REFUND: 0.18,
  POGO_VELOCITY: -365,
  POGO_GRACE_TIME: 0.18,
});

const DIRECTIONAL_ATTACK_SPEC = Object.freeze({
  up: {
    startup: 0.015,
    active: 0.12,
    recovery: 0.095,
    damage: 20,
    w: 42,
    h: 38,
  },
  down: {
    startup: 0.0,
    active: 0.145,
    recovery: 0.075,
    damage: 20,
    w: 44,
    h: 42,
  },
});

const ATTACK_SPECS = Object.freeze({
  1: {
    startup: 0.035,
    active: 0.085,
    recovery: 0.12,
    damage: 18,
    reachX: 36,
    height: 24,
    offsetY: 2,
    lunge: 32,
  },
  2: {
    startup: 0.045,
    active: 0.105,
    recovery: 0.16,
    damage: 28,
    reachX: 46,
    height: 30,
    offsetY: -2,
    lunge: 58,
  },
});

export class Player {
  /**
   * @param {number} spawnX
   * @param {number} spawnY
   */
  constructor(spawnX, spawnY) {
    this.w = CONSTANTS.WIDTH;
    this.h = CONSTANTS.HEIGHT;
    this.baseMaxHp = CONSTANTS.MAX_HP;
    this.maxHp = CONSTANTS.MAX_HP;
    this.spawnX = spawnX;
    this.spawnY = spawnY;

    // Relic upgrades (persisted across stage transition, cleared on full run reset)
    this.relics = [];
    this.damageMultiplier = 1;
    this.hasDoubleJump = false;
    this.dashCooldownMultiplier = 1;
    this.hasBloodCenser = false;
    this.hasCrimsonCrest = false;
    this.hasThornCrown = false;
    this.hasOssifiedAegis = false;
    this.aegisCooldown = 0;
    this.moveSpeedMultiplier = 1;
    this.pogoMultiplier = 1;
    this.baseMaxFlasks = CONSTANTS.BASE_MAX_FLASKS;
    this.maxFlasks = CONSTANTS.BASE_MAX_FLASKS;
    this.flaskCharges = this.maxFlasks;
    this.airJumpsRemaining = 0;

    // Run telemetry
    this.perfectDashes = 0;
    this.meleeHitCount = 0;

    // Visual cape nodes (8 fluid Celeste-style trailing ribbon joints)
    this.capeNodes = [];
    for (let i = 0; i < 8; i++) {
      this.capeNodes.push({ x: spawnX, y: spawnY + 8 + i * 2.5 });
    }
    this.afterimages = [];
    /** @type {Array<{x:number,y:number,rx:number,ry:number,maxRx:number,maxRy:number,color:string,life:number,maxLife:number}>} */
    this.ripples = [];
    this._stepDustTimer = 0;

    this.reset(spawnX, spawnY);
  }

  clearRelics() {
    this.relics.length = 0;
    this.damageMultiplier = 1;
    this.hasDoubleJump = false;
    this.dashCooldownMultiplier = 1;
    this.hasBloodCenser = false;
    this.hasCrimsonCrest = false;
    this.hasThornCrown = false;
    this.hasOssifiedAegis = false;
    this.aegisCooldown = 0;
    this.moveSpeedMultiplier = 1;
    this.pogoMultiplier = 1;
    this.maxHp = this.baseMaxHp;
    this.maxFlasks = this.baseMaxFlasks;
    this.flaskCharges = this.maxFlasks;
    this.perfectDashes = 0;
    this.meleeHitCount = 0;
  }

  /**
   * Apply a chosen relic upgrade between Boss stages.
   * @param {{id:string, name:string, shortLabel:string}} relic
   */
  applyRelic(relic) {
    this.relics.push(relic);
    if (relic.id === 'heretic_blade') {
      this.damageMultiplier *= 1.35;
    } else if (relic.id === 'ashen_wings') {
      this.hasDoubleJump = true;
    } else if (relic.id === 'shadow_oath') {
      this.dashCooldownMultiplier *= 0.65;
    } else if (relic.id === 'penance_chalice') {
      this.maxHp += 35;
      this.hp = this.maxHp;
    } else if (relic.id === 'blood_censer') {
      this.hasBloodCenser = true;
    } else if (relic.id === 'crimson_crest') {
      this.hasCrimsonCrest = true;
    } else if (relic.id === 'martyr_flask') {
      this.maxFlasks += 2;
      this.flaskCharges = this.maxFlasks;
    } else if (relic.id === 'thorn_crown') {
      this.hasThornCrown = true;
    } else if (relic.id === 'ossified_aegis') {
      this.hasOssifiedAegis = true;
      this.aegisCooldown = 0;
    } else if (relic.id === 'zealot_spurs') {
      this.moveSpeedMultiplier *= 1.2;
      this.pogoMultiplier *= 1.12;
    }
  }

  hasRelic(id) {
    for (let i = 0; i < this.relics.length; i++) {
      if (this.relics[i].id === id) return true;
    }
    return false;
  }

  getDashCooldownDuration() {
    return CONSTANTS.DASH_COOLDOWN * this.dashCooldownMultiplier;
  }

  /**
   * @param {number} x
   * @param {number} y
   */
  reset(x = this.spawnX, y = this.spawnY) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.facing = 1; // 1 = right, -1 = left

    this.hp = this.maxHp;
    this.flaskCharges = this.maxFlasks;
    this.flaskCooldownTimer = 0;
    this.aegisCooldown = 0;
    this.healFlashTimer = 0;
    this.grazeFlashTimer = 0;
    this.empoweredStrike = false;
    this.currentSwingEmpowered = false;
    this.isDead = false;
    this.hitsTaken = 0;

    // Physics state flags
    this.grounded = false;
    this.wasGrounded = false;
    this.hitCeiling = false;
    this.hitWallLeft = false;
    this.hitWallRight = false;
    this.standingOn = null;
    this.dropThroughTimer = 0;

    // Jump responsiveness timers
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.jumpCutApplied = false;
    this.airJumpsRemaining = this.hasDoubleJump ? 1 : 0;

    // Dash state
    this.isDashing = false;
    this.dashDir = 1;
    this.dashTimer = 0;
    this.dashIFrameTimer = 0;
    this.dashCooldownTimer = 0;
    this.dashBufferTimer = 0;
    this.ghostSpawnTimer = 0;
    this.afterimages.length = 0;
    this.ripples.length = 0;
    this._stepDustTimer = 0;

    // Melee 2-hit combo + directional Up/Down (Pogo) state
    this.attackStep = 0; // 0 = idle, 1 = slash 1, 2 = heavy cleave 2
    this.attackDir = 'side'; // 'side' | 'up' | 'down'
    this.attackTimer = 0;
    this.attackDuration = 0;
    this.attackSwingId = 0;
    this.pogoUsedSwingId = -1;
    this.pogoGraceTimer = 0;
    this.attackBufferTimer = 0;
    this.comboWindowTimer = 0;
    this.comboNextStep = 1;
    this.recoilTimer = 0;

    // Damage & invulnerability
    this.damageInvulnTimer = 0;
    this.hurtStunTimer = 0;
    this.hurtFlashTimer = 0;

    // Animation & juice
    this.animTime = 0;
    this.runCycle = 0;
    this.scaleX = 1;
    this.scaleY = 1;

    this.lastSafePos = { x, y };
    for (let i = 0; i < this.capeNodes.length; i++) {
      this.capeNodes[i].x = x + this.w * 0.5 - this.facing * i * 3;
      this.capeNodes[i].y = y + 8 + i * 3;
    }
  }

  /**
   * True when protected by either dash i-frames (0.25s) or post-hit i-frames (1.0s).
   * @returns {boolean}
   */
  isInvulnerable() {
    return this.dashIFrameTimer > 0 || this.damageInvulnTimer > 0;
  }

  /**
   * Dash cooldown ratio in [0..1], where 1 = ready.
   * @returns {number}
   */
  getDashReadyRatio() {
    if (this.dashCooldownTimer <= 0) return 1;
    return clamp(1 - this.dashCooldownTimer / this.getDashCooldownDuration(), 0, 1);
  }

  /**
   * Returns active melee hitbox if currently in active swing frames, else null.
   * Supports horizontal ('side'), overhead ('up'), and downward pogo ('down') slashes.
   * @returns {{x:number, y:number, w:number, h:number, damage:number, step:number, swingId:number, dir:number, attackDir:'side'|'up'|'down', empowered:boolean}|null}
   */
  getActiveAttackHitbox() {
    if (this.attackStep === 0 || this.isDead) return null;

    const empowerMult = this.currentSwingEmpowered ? 1.75 : 1;
    const cx = this.x + this.w * 0.5;

    if (this.attackDir === 'up' || this.attackDir === 'down') {
      const dSpec = DIRECTIONAL_ATTACK_SPEC[this.attackDir];
      if (this.attackTimer < dSpec.startup || this.attackTimer > dSpec.startup + dSpec.active) {
        return null;
      }
      const damage = Math.round(dSpec.damage * this.damageMultiplier * empowerMult);
      if (this.attackDir === 'up') {
        return {
          x: cx - dSpec.w * 0.5,
          y: this.y - dSpec.h + 8,
          w: dSpec.w,
          h: dSpec.h,
          damage,
          step: this.attackStep,
          swingId: this.attackSwingId,
          dir: this.facing,
          attackDir: 'up',
          empowered: this.currentSwingEmpowered,
        };
      }
      return {
        x: cx - dSpec.w * 0.5,
        y: this.y + this.h - 10,
        w: dSpec.w,
        h: dSpec.h,
        damage,
        step: this.attackStep,
        swingId: this.attackSwingId,
        dir: this.facing,
        attackDir: 'down',
        empowered: this.currentSwingEmpowered,
      };
    }

    const spec = ATTACK_SPECS[this.attackStep];
    const activeStart = spec.startup;
    const activeEnd = spec.startup + spec.active;
    if (this.attackTimer < activeStart || this.attackTimer > activeEnd) {
      return null;
    }

    const damage = Math.round(spec.damage * this.damageMultiplier * empowerMult);

    const overlapBack = 6;
    const x =
      this.facing === 1
        ? this.x + this.w - overlapBack
        : this.x + overlapBack - spec.reachX;
    const y = this.y + spec.offsetY;

    return {
      x,
      y,
      w: spec.reachX,
      h: spec.height,
      damage,
      step: this.attackStep,
      swingId: this.attackSwingId,
      dir: this.facing,
      attackDir: 'side',
      empowered: this.currentSwingEmpowered,
    };
  }

  /**
   * Pogo bounce off iron spikes, enemies, or bosses when hitting with a downward slash!
   * Launches the player cleanly upward without ever being cut by variable-jump release,
   * refreshes double-jump, and grants brief spike grace.
   * @param {number} impactX
   * @param {number} impactY
   * @param {boolean} isSpike
   * @param {object} effects
   * @returns {boolean}
   */
  onPogoBounce(impactX, impactY, isSpike, effects) {
    if (this.isDead || this.attackDir !== 'down') return false;
    if (this.pogoUsedSwingId === this.attackSwingId) return false;
    this.pogoUsedSwingId = this.attackSwingId;

    this.vy = CONSTANTS.POGO_VELOCITY * this.pogoMultiplier;
    if (isSpike && this.y + this.h > impactY) {
      this.y = impactY - this.h;
    }
    this.grounded = false;
    this.coyoteTimer = 0;
    // CRITICAL: mark jumpCutApplied=true so releasing Jump never cuts a Pogo bounce!
    this.jumpCutApplied = true;
    this.airJumpsRemaining = this.hasDoubleJump ? 1 : 0;
    this.pogoGraceTimer = CONSTANTS.POGO_GRACE_TIME;
    this.comboNextStep = 1;
    this.scaleX = 0.82;
    this.scaleY = 1.24;
    this._spawnRipple(impactX, impactY, 22, 7, isSpike ? '#f5d487' : '#ff3858');

    if (effects) {
      if (isSpike) {
        effects.shakeCamera(2.4, 0.08);
        effects.spawnBurst(impactX, impactY, 10, '#f5d487', 125);
        effects.spawnBurst(impactX, impactY, 6, '#ffffff', 95);
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('spark', impactX, impactY, 8);
        }
      } else {
        effects.spawnBurst(impactX, impactY, 8, '#c91d36', 110);
      }
      if (effects.audio && effects.audio.playPogo) {
        effects.audio.playPogo();
      }
    }
    return true;
  }

  /**
   * Consume one Ashen Flask charge to restore +35 HP.
   * @param {object} effects
   * @returns {boolean}
   */
  tryUseFlask(effects) {
    if (this.isDead || this.flaskCharges <= 0 || this.flaskCooldownTimer > 0) return false;
    if (this.hp >= this.maxHp) return false;

    this.flaskCharges -= 1;
    this.flaskCooldownTimer = CONSTANTS.FLASK_COOLDOWN;
    this.healFlashTimer = 0.34;
    this.hp = Math.min(this.maxHp, this.hp + CONSTANTS.FLASK_HEAL_AMOUNT);

    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.45;
    effects.spawnBurst(cx, cy, 14, '#e6bd67', 95);
    effects.spawnBurst(cx, cy, 8, '#ff4d6a', 75);
    if (effects.audio && effects.audio.playHeal) {
      effects.audio.playHeal();
    }
    return true;
  }

  /**
   * Triggered when the player dashes cleanly through an active projectile or beam with dash i-frames.
   * Refunds dash cooldown, increments run stats, and empowers next melee strike with Crimson Crest.
   * @param {number} bx
   * @param {number} by
   * @param {object} effects
   */
  onPerfectDash(bx, by, effects) {
    if (this.isDead || this.dashIFrameTimer <= 0) return false;
    this.perfectDashes += 1;
    this.dashCooldownTimer = Math.max(0, this.dashCooldownTimer - CONSTANTS.GRAZE_DASH_REFUND);
    this.grazeFlashTimer = 0.28;
    if (this.hasCrimsonCrest) {
      this.empoweredStrike = true;
    }
    const cx = (this.x + this.w * 0.5 + bx) * 0.5;
    const cy = (this.y + this.h * 0.5 + by) * 0.5;
    effects.spawnBurst(cx, cy, 9, '#f5d487', 105);
    effects.spawnBurst(cx, cy, 5, '#ffffff', 80);
    if (effects.audio && effects.audio.playGraze) {
      effects.audio.playGraze();
    }
    return true;
  }

  /**
   * Called by the combat loop when the player's melee hitbox connects with a target.
   * Applies short satisfying recoil away from the target and triggers Blood Censer lifesteal.
   * @param {number} targetCenterX
   * @param {object} [effects]
   */
  onMeleeHit(targetCenterX, effects = null) {
    const playerCenterX = this.x + this.w * 0.5;
    const awayDir = targetCenterX >= playerCenterX ? -1 : 1;
    this.vx = awayDir * CONSTANTS.RECOIL_SPEED;
    this.recoilTimer = CONSTANTS.RECOIL_DURATION;
    if (!this.grounded) {
      this.vy = Math.min(this.vy, -65);
    }

    this.meleeHitCount += 1;
    if (this.hasBloodCenser && this.meleeHitCount % 4 === 0 && this.hp < this.maxHp && !this.isDead) {
      this.hp = Math.min(this.maxHp, this.hp + 6);
      this.healFlashTimer = 0.22;
      if (effects) {
        effects.spawnBurst(playerCenterX, this.y + this.h * 0.45, 7, '#ff4d6a', 75);
        effects.spawnBurst(playerCenterX, this.y + this.h * 0.45, 4, '#e6bd67', 65);
        if (effects.audio && effects.audio.playHeal) {
          effects.audio.playHeal();
        }
      }
    }
  }

  /**
   * Deal damage to the player with 1.0s invulnerability and knockback.
   * @param {number} amount
   * @param {number} sourceX
   * @param {{
   *   shakeCamera: (intensity: number, duration: number) => void,
   *   triggerHitstop: (duration: number) => void,
   *   spawnBurst: (x:number, y:number, count:number, color:string, speed?:number) => void,
   *   audio: import('../core/audio.js').SoundFX
   * }} effects
   * @param {boolean} [ignoreIFrames=false]
   * @returns {boolean} True if damage was actually applied.
   */
  takeDamage(amount, sourceX, effects, ignoreIFrames = false) {
    if (this.isDead) return false;
    if (!ignoreIFrames && this.isInvulnerable()) return false;

    // Ossified Aegis relic: absorbs 1 hit every 18s without HP loss!
    if (!ignoreIFrames && this.hasOssifiedAegis && this.aegisCooldown <= 0) {
      this.aegisCooldown = 18.0;
      this.damageInvulnTimer = CONSTANTS.DAMAGE_IFRAMES;
      const cx = this.x + this.w * 0.5;
      const cy = this.y + this.h * 0.45;
      effects.shakeCamera(3.5, 0.14);
      effects.triggerHitstop(0.035);
      effects.spawnBurst(cx, cy, 14, '#f5efe4', 120);
      if (effects.spawnGothicVfx) {
        effects.spawnGothicVfx('bone', cx, cy, 8);
        effects.spawnGothicVfx('shockring', cx, cy, 1, { color: '#f5d487', maxRadius: 56 });
      }
      if (effects.audio && effects.audio.playPogo) {
        effects.audio.playPogo();
      }
      return false;
    }

    this.hp = Math.max(0, this.hp - amount);
    this.hitsTaken += 1;
    this.damageInvulnTimer = CONSTANTS.DAMAGE_IFRAMES;
    this.hurtStunTimer = CONSTANTS.HURT_STUN_TIME;
    this.hurtFlashTimer = 0.14;

    // Cancel active dash/attack on hit
    this.isDashing = false;
    this.dashTimer = 0;
    this.attackStep = 0;

    const playerCenterX = this.x + this.w * 0.5;
    const knockDir = sourceX >= playerCenterX ? -1 : 1;
    this.vx = knockDir * 155;
    this.vy = -175;
    this.grounded = false;
    this.coyoteTimer = 0;

    effects.shakeCamera(5.5, 0.22);
    effects.triggerHitstop(0.045);
    effects.spawnBurst(playerCenterX, this.y + this.h * 0.45, 14, '#c91d36', 140);
    effects.spawnBurst(playerCenterX, this.y + this.h * 0.45, 6, '#e8dfd0', 95);

    if (this.hp <= 0) {
      this.isDead = true;
      effects.audio.playDeath();
    } else {
      effects.audio.playPlayerHurt();
    }
    return true;
  }

  /**
   * Handle falling into an abyssal pit: deal damage and return to last safe stone ledge.
   * @param {object} effects
   */
  handlePitFall(effects) {
    if (this.isDead) return;
    this.takeDamage(20, this.x + this.w * 0.5, effects, true);
    if (!this.isDead) {
      this.x = Number.isFinite(this.lastSafePos.x) ? this.lastSafePos.x : this.spawnX;
      this.y = (Number.isFinite(this.lastSafePos.y) ? this.lastSafePos.y : this.spawnY) - 2;
      this.vx = 0;
      this.vy = 0;
      this.hurtStunTimer = 0.08;
      this.isDashing = false;
      this.dashTimer = 0;
      effects.spawnBurst(this.x + this.w * 0.5, this.y + this.h * 0.5, 16, '#d8cfc0', 85);
    }
  }

  /**
   * Main fixed-step update.
   * @param {number} dt
   * @param {import('../core/input.js').Input} input
   * @param {Array<object>} solids
   * @param {object} effects
   */
  update(dt, input, solids, effects) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.animTime += dt;
    this.wasGrounded = this.grounded;

    // Decay visual squash/stretch smoothly
    this.scaleX = moveTowards(this.scaleX, 1, dt * 4.5);
    this.scaleY = moveTowards(this.scaleY, 1, dt * 4.5);

    // Update ghost trail fade & Celeste air-ripples
    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      this.afterimages[i].life -= dt;
      if (this.afterimages[i].life <= 0) {
        this.afterimages.splice(i, 1);
      }
    }
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.ripples.splice(i, 1);
        continue;
      }
      const p = 1 - r.life / r.maxLife;
      r.rx = 4 + (r.maxRx - 4) * p;
      r.ry = 2 + (r.maxRy - 2) * p;
    }

    if (this.isDead) {
      // Settle onto ground even when fallen
      this.vx = moveTowards(this.vx, 0, CONSTANTS.GROUND_DECEL * 0.6 * dt);
      this.vy = Math.min(this.vy + CONSTANTS.GRAVITY_DOWN * dt, CONSTANTS.MAX_FALL_SPEED);
      resolveSolidMovement(this, solids, dt);
      this._updateCape(dt);
      return;
    }

    // --- Tick timers ---
    if (this.coyoteTimer > 0) this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    if (this.jumpBufferTimer > 0) this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    if (this.dashCooldownTimer > 0) this.dashCooldownTimer = Math.max(0, this.dashCooldownTimer - dt);
    if (this.dashIFrameTimer > 0) this.dashIFrameTimer = Math.max(0, this.dashIFrameTimer - dt);
    if (this.dashBufferTimer > 0) this.dashBufferTimer = Math.max(0, this.dashBufferTimer - dt);
    if (this.attackBufferTimer > 0) this.attackBufferTimer = Math.max(0, this.attackBufferTimer - dt);
    if (this.comboWindowTimer > 0) this.comboWindowTimer = Math.max(0, this.comboWindowTimer - dt);
    if (this.damageInvulnTimer > 0) this.damageInvulnTimer = Math.max(0, this.damageInvulnTimer - dt);
    if (this.hurtStunTimer > 0) this.hurtStunTimer = Math.max(0, this.hurtStunTimer - dt);
    if (this.hurtFlashTimer > 0) this.hurtFlashTimer = Math.max(0, this.hurtFlashTimer - dt);
    if (this.recoilTimer > 0) this.recoilTimer = Math.max(0, this.recoilTimer - dt);
    if (this.flaskCooldownTimer > 0) this.flaskCooldownTimer = Math.max(0, this.flaskCooldownTimer - dt);
    if (this.healFlashTimer > 0) this.healFlashTimer = Math.max(0, this.healFlashTimer - dt);
    if (this.grazeFlashTimer > 0) this.grazeFlashTimer = Math.max(0, this.grazeFlashTimer - dt);
    if (this.dropThroughTimer > 0) this.dropThroughTimer = Math.max(0, this.dropThroughTimer - dt);
    if (this.pogoGraceTimer > 0) this.pogoGraceTimer = Math.max(0, this.pogoGraceTimer - dt);
    if (this.aegisCooldown > 0) this.aegisCooldown = Math.max(0, this.aegisCooldown - dt);

    // --- Capture buffered inputs ---
    const moveX = input.getHorizontalAxis();
    const holdingDown = input.isHeld('down');
    const holdingUp = input.isHeld('up');
    if (input.wasPressed('heal')) {
      this.tryUseFlask(effects);
    }
    if (input.wasPressed('jump')) {
      if (holdingDown && this.grounded && this.standingOn && this.standingOn.oneWay) {
        // Drop cleanly through one-way gothic ledge!
        this.dropThroughTimer = CONSTANTS.DROP_THROUGH_TIME;
        this.grounded = false;
        this.coyoteTimer = 0;
        this.standingOn = null;
        this.y += 3;
        this.vy = 65;
      } else {
        this.jumpBufferTimer = CONSTANTS.JUMP_BUFFER_TIME;
      }
    }
    if (input.wasPressed('dash')) {
      this.dashBufferTimer = CONSTANTS.DASH_BUFFER_TIME;
    }
    if (input.wasPressed('attack')) {
      this.attackBufferTimer = CONSTANTS.ATTACK_BUFFER_TIME;
    }

    // --- Update active attack timeline ---
    if (this.attackStep !== 0) {
      this.attackTimer += dt;
      if (this.attackTimer >= this.attackDuration) {
        const finishedStep = this.attackStep;
        this.attackStep = 0;
        this.attackTimer = 0;
        if (finishedStep === 1) {
          this.comboWindowTimer = CONSTANTS.COMBO_WINDOW;
          this.comboNextStep = 2;
        } else {
          this.comboWindowTimer = 0;
          this.comboNextStep = 1;
        }
      }
    } else if (this.comboWindowTimer <= 0) {
      this.comboNextStep = 1;
    }

    // --- Trigger Dash (highest priority evade, can cancel attack recovery) ---
    if (this.dashBufferTimer > 0 && this.dashCooldownTimer <= 0 && !this.isDashing && this.hurtStunTimer <= 0) {
      this._startDash(moveX, effects);
    }

    // --- Trigger Melee Attack (2-hit side combo + fast repeatable Up/Down pogo slash) ---
    if (this.attackBufferTimer > 0 && !this.isDashing && this.hurtStunTimer <= 0) {
      const isDirectionalAir = holdingDown && (!this.grounded || (this.standingOn && this.standingOn.unsafe));
      const canStartFresh = this.attackStep === 0;
      const canCancelIntoCombo2 =
        this.attackStep === 1 &&
        this.attackDir === 'side' &&
        this.attackTimer >= ATTACK_SPECS[1].startup + ATTACK_SPECS[1].active;
      const canChainPogo =
        this.attackDir === 'down' &&
        isDirectionalAir &&
        this.attackTimer >= DIRECTIONAL_ATTACK_SPEC.down.active;

      if (canStartFresh || canCancelIntoCombo2 || canChainPogo) {
        const aimDir = isDirectionalAir ? 'down' : holdingUp ? 'up' : 'side';
        const nextStep = aimDir === 'side' ? (canCancelIntoCombo2 ? 2 : this.comboNextStep) : 1;
        this._startAttack(nextStep, moveX, effects, aimDir);
      }
    }

    // --- Trigger Jump (with Coyote Time, Jump Buffering, and optional Relic Double Jump) ---
    if (this.jumpBufferTimer > 0 && this.hurtStunTimer <= 0) {
      if (this.coyoteTimer > 0) {
        this._executeJump(effects, false);
      } else if (this.airJumpsRemaining > 0) {
        this.airJumpsRemaining -= 1;
        this._executeJump(effects, true);
      }
    }

    // --- Horizontal & Vertical velocity integration ---
    if (this.isDashing) {
      this.dashTimer -= dt;
      this.vx = this.dashDir * CONSTANTS.DASH_SPEED;
      this.vy = 0;

      this.ghostSpawnTimer -= dt;
      if (this.ghostSpawnTimer <= 0) {
        this.ghostSpawnTimer = CONSTANTS.GHOST_INTERVAL;
        this._pushAfterimage();
    this._spawnRipple(this.x + this.w * 0.5, this.y + this.h * 0.5, 9, 22, '#ff3858');
      }

      if (this.dashTimer <= 0) {
        this.isDashing = false;
        this.vx = this.dashDir * CONSTANTS.RUN_SPEED * 1.1;
      }
    } else {
      // Facing update (locked during active attack frames so swings stay true)
      if (moveX !== 0 && this.hurtStunTimer <= 0 && this.attackStep === 0) {
        this.facing = moveX;
      }

      if (this.hurtStunTimer <= 0 && this.recoilTimer <= 0) {
        // Slight movement damping during ground swing for weighty feel
        const speedMult = this.attackStep !== 0 && this.grounded ? 0.42 : 1.0;
        const targetVx = moveX * CONSTANTS.RUN_SPEED * this.moveSpeedMultiplier * speedMult;
        const accel = this.grounded
          ? moveX !== 0
            ? CONSTANTS.GROUND_ACCEL
            : CONSTANTS.GROUND_DECEL
          : moveX !== 0
            ? CONSTANTS.AIR_ACCEL
            : CONSTANTS.AIR_DECEL;

        this.vx = moveTowards(this.vx, targetVx, accel * dt);
      } else if (this.recoilTimer > 0) {
        this.vx = moveTowards(this.vx, 0, 520 * dt);
      }

      // Variable-height jump: releasing jump while ascending cuts upward velocity
      if (!input.isHeld('jump') && this.vy < CONSTANTS.JUMP_CUT_MIN_VY && !this.jumpCutApplied) {
        this.vy *= CONSTANTS.JUMP_CUT_MULTIPLIER;
        this.jumpCutApplied = true;
      }

      const gravity = this.vy < 0 ? CONSTANTS.GRAVITY_UP : CONSTANTS.GRAVITY_DOWN;
      this.vy = Math.min(this.vy + gravity * dt, CONSTANTS.MAX_FALL_SPEED);
    }

    // --- Resolve solid world collisions ---
    const preVy = this.vy;
    resolveSolidMovement(this, solids, dt);

    // Stop dash early if slamming directly into a solid wall
    if (this.isDashing && (this.hitWallLeft || this.hitWallRight)) {
      this.isDashing = false;
      this.dashTimer = 0;
      effects.spawnBurst(
        this.hitWallRight ? this.x + this.w : this.x,
        this.y + this.h * 0.5,
        6,
        '#9c9284',
        70
      );
    }

    // Landing feedback & coyote refresh
    if (this.grounded) {
      this.coyoteTimer = CONSTANTS.COYOTE_TIME;
      this.jumpCutApplied = false;
      this.airJumpsRemaining = this.hasDoubleJump ? 1 : 0;

      if (!this.wasGrounded && preVy > 110) {
        this.scaleX = 1.2;
        this.scaleY = 0.82;
        effects.spawnBurst(this.x + this.w * 0.5, this.y + this.h, 5, '#8c8376', 45);
      }

      // Record safe checkpoint if standing firmly on a non-hazard solid floor
      if (this.standingOn && !this.standingOn.oneWay && !this.standingOn.unsafe) {
        const margin = 8;
        if (
          this.x >= this.standingOn.x + margin &&
          this.x + this.w <= this.standingOn.x + this.standingOn.w - margin
        ) {
          this.lastSafePos.x = this.x;
          this.lastSafePos.y = this.y;
        }
      }
    }

    // Run cycle animation & crisp Celeste-style footstep ash puffs
    if (this.grounded && Math.abs(this.vx) > 35 && !this.isDashing) {
      this.runCycle += dt * (Math.abs(this.vx) / 14);
      this._stepDustTimer -= dt;
      if (this._stepDustTimer <= 0) {
        this._stepDustTimer = 0.16;
        effects.spawnBurst(this.x + this.w * 0.5 - this.facing * 4, this.y + this.h - 1, 2, '#9c9284', 32);
      }
    } else {
      this.runCycle = 0;
      this._stepDustTimer = 0.04;
    }

    this._updateCape(dt);
  }

  _startDash(moveX, effects) {
    this.dashBufferTimer = 0;
    this.isDashing = true;
    this.dashDir = moveX !== 0 ? moveX : this.facing;
    this.facing = this.dashDir;
    this.dashTimer = CONSTANTS.DASH_DURATION;
    this.dashIFrameTimer = CONSTANTS.DASH_IFRAMES;
    this.dashCooldownTimer = this.getDashCooldownDuration();
    this.ghostSpawnTimer = 0;

    // Cancel any ongoing swing cleanly
    this.attackStep = 0;
    this.attackTimer = 0;
    this.currentSwingEmpowered = false;

    this.vx = this.dashDir * CONSTANTS.DASH_SPEED;
    this.vy = 0;
    this.scaleX = 1.28;
    this.scaleY = 0.78;

    this._pushAfterimage();
    this._spawnRipple(this.x + this.w * 0.5, this.y + this.h * 0.5, 9, 22, '#ff3858');
    effects.spawnBurst(
      this.x + this.w * 0.5,
      this.y + this.h * 0.6,
      9,
      '#c91d36',
      90
    );
    effects.spawnBurst(
      this.x + this.w * 0.5,
      this.y + this.h * 0.6,
      5,
      '#d8cfc0',
      65
    );
    effects.audio.playDash();
  }

  _startAttack(step, moveX, effects, aimDir = 'side') {
    if (moveX !== 0) {
      this.facing = moveX;
    }
    const spec =
      aimDir === 'up' || aimDir === 'down' ? DIRECTIONAL_ATTACK_SPEC[aimDir] : ATTACK_SPECS[step];
    this.attackStep = step;
    this.attackDir = aimDir;
    this.attackTimer = 0;
    this.attackDuration = spec.startup + spec.active + spec.recovery;
    this.attackSwingId += 1;
    this.attackBufferTimer = 0;
    this.comboWindowTimer = 0;
    this.currentSwingEmpowered = this.empoweredStrike;
    this.empoweredStrike = false;

    // Crisp forward lunge only on grounded horizontal slash
    if (this.grounded && aimDir === 'side') {
      this.vx = this.facing * ATTACK_SPECS[step].lunge;
    }

    // Thorn Crown relic: heavy Combo 2 cleave releases a piercing crimson-gold Ash Wave!
    if (this.hasThornCrown && step === 2 && aimDir === 'side' && effects && effects.spawnPlayerWave) {
      const waveDamage = Math.round(20 * this.damageMultiplier * (this.currentSwingEmpowered ? 1.5 : 1));
      effects.spawnPlayerWave({
        x: this.x + this.w * 0.5 + this.facing * 14,
        y: this.y + this.h * 0.45,
        dir: this.facing,
        damage: waveDamage,
        swingId: this.attackSwingId,
      });
    }
    effects.audio.playSlash(step);
  }

  _executeJump(effects, isDoubleJump = false) {
    this.vy = isDoubleJump ? CONSTANTS.JUMP_VELOCITY * 0.94 : CONSTANTS.JUMP_VELOCITY;
    this.grounded = false;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.jumpCutApplied = false;

    // Jumping cancels dash movement while preserving dash i-frames!
    if (this.isDashing) {
      this.isDashing = false;
      this.dashTimer = 0;
      this.vx = this.dashDir * CONSTANTS.RUN_SPEED * 1.12;
    }

    this.scaleX = 0.82;
    this.scaleY = 1.22;
    if (isDoubleJump) {
      this._spawnRipple(this.x + this.w * 0.5, this.y + this.h, 24, 7, '#f5d487');
    }
    effects.spawnBurst(
      this.x + this.w * 0.5,
      this.y + this.h,
      isDoubleJump ? 10 : 6,
      isDoubleJump ? '#e6bd67' : '#9c9284',
      isDoubleJump ? 75 : 55
    );
    effects.audio.playJump();
  }

  _pushAfterimage() {
    if (this.afterimages.length >= CONSTANTS.MAX_GHOSTS) {
      this.afterimages.shift();
    }
    this.afterimages.push({
      x: this.x,
      y: this.y,
      facing: this.facing,
      life: 0.24,
      maxLife: 0.24,
    });
  }

  _spawnRipple(x, y, maxRx, maxRy, color) {
    if (this.ripples.length >= 10) {
      this.ripples.shift();
    }
    this.ripples.push({
      x,
      y,
      rx: 4,
      ry: 2,
      maxRx,
      maxRy,
      color,
      life: 0.22,
      maxLife: 0.22,
    });
  }

  _updateCape(dt) {
    const anchorX = this.x + this.w * 0.5 - this.facing * 2;
    const anchorY = this.y + 9;
    this.capeNodes[0].x = anchorX;
    this.capeNodes[0].y = anchorY;

    const windX = -this.facing * 32 - this.vx * 0.28 + Math.sin(this.animTime * 6.4) * 10;
    const windY = 16 - this.vy * 0.1 + Math.cos(this.animTime * 4.5) * 4;
    const segLen = 3.2;

    for (let i = 1; i < this.capeNodes.length; i++) {
      const prev = this.capeNodes[i - 1];
      const cur = this.capeNodes[i];
      cur.x += windX * dt;
      cur.y += windY * dt;

      const dx = cur.x - prev.x;
      const dy = cur.y - prev.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      if (dist > segLen) {
        cur.x = prev.x + (dx / dist) * segLen;
        cur.y = prev.y + (dy / dist) * segLen;
      }
    }
  }

  /**
   * Procedural high-contrast gothic render of the Penitent Prisoner (Blasphemous x Celeste x Dead Cells).
   * @param {CanvasRenderingContext2D} ctx
   */
  render(ctx) {
    // 0. Subtle ground contact shadow & Celeste air-ripple shock rings
    if (this.grounded && !this.isDead) {
      drawGroundShadow(ctx, this.x + this.w * 0.5, this.y + this.h, 16, 0.52);
    }
    for (let i = 0; i < this.ripples.length; i++) {
      const r = this.ripples[i];
      const alpha = clamp(r.life / r.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(Math.round(r.x), Math.round(r.y), r.rx, r.ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 1. Render Dead Cells-style luminescent Dash Afterimage Trails
    for (let i = 0; i < this.afterimages.length; i++) {
      const g = this.afterimages[i];
      const alpha = (g.life / g.maxLife) * 0.62;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha;
      const cx = Math.round(g.x + this.w * 0.5);
      const bottomY = Math.round(g.y + this.h);
      ctx.translate(cx, bottomY);
      ctx.scale(g.facing, 1);

      ctx.fillStyle = '#d41e3a';
      ctx.fillRect(-6, -24, 12, 22);
      ctx.beginPath();
      ctx.moveTo(-4, -24);
      ctx.lineTo(1, -34);
      ctx.lineTo(5, -24);
      ctx.closePath();
      ctx.fillStyle = '#f5d487';
      ctx.fill();
      ctx.restore();
    }

    // 2. Render flowing tattered crimson-gold physics cape (behind body)
    const blinkHide =
      this.damageInvulnTimer > 0 &&
      !this.isDead &&
      Math.floor(this.damageInvulnTimer * 18) % 2 === 0;

    if (!blinkHide) {
      this._renderCape(ctx);
    }

    // 3. Render player body with Celeste dash-readiness color cue & Dead Cells rim glow
    if (!blinkHide) {
      const cx = Math.round(this.x + this.w * 0.5);
      const bottomY = Math.round(this.y + this.h);
      const dashReady = this.dashCooldownTimer <= 0;

      // Subtle Dead Cells ambient character rim glow
      if (!this.isDead) {
        const glowColor = this.empoweredStrike
          ? 'rgba(245, 212, 135, 0.28)'
          : this.dashIFrameTimer > 0
            ? 'rgba(255, 56, 88, 0.32)'
            : dashReady
              ? 'rgba(201, 29, 54, 0.14)'
              : 'rgba(108, 136, 168, 0.12)';
        drawAdditiveGlow(ctx, cx, bottomY - 16, 26, glowColor);
      }

      ctx.save();
      ctx.translate(cx, bottomY);
      ctx.scale(this.facing * this.scaleX, this.scaleY);

      if (this.isDead) {
        ctx.fillStyle = '#18141f';
        ctx.fillRect(-10, -10, 20, 10);
        ctx.fillStyle = '#8a1224';
        ctx.fillRect(-12, -8, 14, 7);
        ctx.fillStyle = '#d8cfc0';
        ctx.fillRect(4, -11, 7, 6);
        ctx.restore();
        return;
      }

      const isHurtFlash = this.hurtFlashTimer > 0;
      const isDashGlow = this.dashIFrameTimer > 0;

      // Subtle dash i-frame halo / heal / aegis / graze aura
      if (this.healFlashTimer > 0) {
        ctx.fillStyle = 'rgba(230, 189, 103, 0.34)';
        ctx.beginPath();
        ctx.arc(0, -14, 16, 0, Math.PI * 2);
        ctx.fill();
      } else if (this.hasOssifiedAegis && this.aegisCooldown <= 0) {
        ctx.strokeStyle = 'rgba(240, 233, 220, 0.65)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(0, -15, 16, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (this.grazeFlashTimer > 0 || this.empoweredStrike) {
        ctx.strokeStyle = this.empoweredStrike ? 'rgba(245, 212, 135, 0.85)' : 'rgba(255, 246, 224, 0.65)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, -15, 14, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (isDashGlow) {
        ctx.globalAlpha = 0.9;
      }

      // Crisp 1px obsidian silhouette backing for razor Celeste contrast
      ctx.fillStyle = '#06040a';
      ctx.fillRect(-6, -22, 12, 16);

      // Animated boots/legs
      const stride = this.grounded ? Math.sin(this.runCycle) * 4.2 : 3;
      const backLegX = -3 - stride * 0.7;
      const frontLegX = 1 + stride * 0.7;
      ctx.fillStyle = isHurtFlash ? '#ffffff' : '#12101a';
      ctx.fillRect(Math.round(backLegX), -8, 3, 8);
      ctx.fillRect(Math.round(frontLegX), -8, 3, 8);
      // Warm shin-guard glint
      ctx.fillStyle = '#5c4d3c';
      ctx.fillRect(Math.round(frontLegX) + 1, -6, 1, 4);

      // Obsidian armored tunic
      ctx.fillStyle = isHurtFlash ? '#ffffff' : '#1c1826';
      ctx.fillRect(-5, -20, 10, 13);

      // Crisp bone-colored chest rib/harness highlight
      ctx.fillStyle = isHurtFlash ? '#ff2a48' : '#e0d6c5';
      ctx.fillRect(-3, -18, 6, 2);
      ctx.fillRect(-2, -14, 5, 1);

      // Tarnished gold waist clasp & flowing crimson sash
      ctx.fillStyle = isDashGlow ? '#fff3cf' : '#cca352';
      ctx.fillRect(-5, -10, 10, 2);
      ctx.fillStyle = '#b81a32';
      ctx.fillRect(-4, -9, 3, 6);

      // Shoulder mantle (crimson with gold rim-light!)
      ctx.fillStyle = isHurtFlash ? '#ffffff' : '#c91d36';
      ctx.fillRect(-6, -21, 12, 4);
      ctx.fillStyle = '#f5d487';
      ctx.fillRect(-5, -21, 10, 1);

      // Pointed gothic penitent helm / mask (Blasphemous silhouette)
      ctx.beginPath();
      ctx.moveTo(-5, -21);
      ctx.lineTo(0, -35);
      ctx.lineTo(6, -21);
      ctx.closePath();
      ctx.fillStyle = '#07050c';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(-4, -21);
      ctx.lineTo(0, -34);
      ctx.lineTo(5, -21);
      ctx.closePath();
      ctx.fillStyle = isHurtFlash ? '#ffffff' : '#302a40';
      ctx.fill();

      // Bone-white mask faceplate (high contrast focal point!)
      ctx.fillStyle = isHurtFlash ? '#ffffff' : '#f5efe4';
      ctx.fillRect(0, -26, 4, 5);

      // Celeste-style Dash Readiness Eye & Crest Indicator:
      // Bright crimson-gold when Dash is ready, cool ashen-blue while on cooldown!
      ctx.fillStyle = this.empoweredStrike
        ? '#fff5c2'
        : isDashGlow
          ? '#ffd978'
          : dashReady
            ? '#ff3858'
            : '#6c88a8';
      ctx.fillRect(2, -25, 2, 1);

      // Rim highlight along conical helm edge
      ctx.fillStyle = isDashGlow ? '#fff9ee' : dashReady ? '#e6bd67' : '#7b8fa8';
      ctx.fillRect(1, -31, 1, 5);

      // Ornate barbed penitent sword held at side when not swinging
      if (this.attackStep === 0) {
        ctx.fillStyle = this.empoweredStrike ? '#fff5c2' : '#e8dfd0';
        ctx.fillRect(-7, -14, 15, 2);
        ctx.fillStyle = '#cca352';
        ctx.fillRect(-1, -17, 2, 7);
      }

      ctx.restore();
    }

    // 4. Render Dead Cells-style Multi-Layer Emissive Melee Slash Arc VFX
    if (this.attackStep !== 0 && !this.isDead) {
      this._renderAttackArc(ctx);
    }
  }

  _renderCape(ctx) {
    ctx.save();
    const n = this.capeNodes;
    // Outer tattered crimson cloak
    ctx.beginPath();
    ctx.moveTo(Math.round(n[0].x), Math.round(n[0].y));
    for (let i = 1; i < n.length; i++) {
      ctx.lineTo(Math.round(n[i].x), Math.round(n[i].y));
    }
    for (let i = n.length - 1; i >= 0; i--) {
      ctx.lineTo(Math.round(n[i].x - this.facing * 2), Math.round(n[i].y + 5.5 + i * 0.65));
    }
    ctx.closePath();
    ctx.fillStyle = this.dashIFrameTimer > 0 ? '#ff3858' : this.empoweredStrike ? '#b81a32' : '#8a1224';
    ctx.fill();

    // Luminous top silk trim (gold when empowered, bone-bright during dash, scarlet normally)
    ctx.strokeStyle = this.empoweredStrike
      ? '#f5d487'
      : this.dashIFrameTimer > 0
        ? '#fff6e8'
        : '#d92642';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(Math.round(n[0].x), Math.round(n[0].y));
    for (let i = 1; i < n.length; i++) {
      ctx.lineTo(Math.round(n[i].x), Math.round(n[i].y));
    }
    ctx.stroke();
    ctx.restore();
  }

  _renderAttackArc(ctx) {
    const spec =
      this.attackDir === 'up' || this.attackDir === 'down'
        ? DIRECTIONAL_ATTACK_SPEC[this.attackDir]
        : ATTACK_SPECS[this.attackStep];
    if (this.attackTimer < spec.startup) return;
    const progress = clamp(
      (this.attackTimer - spec.startup) / (spec.active + spec.recovery * 0.45),
      0,
      1
    );
    if (progress >= 1) return;

    const alpha = 1 - progress * progress;
    const cx = Math.round(this.x + this.w * 0.5);
    const cy = Math.round(this.y + this.h * 0.46);

    ctx.save();
    ctx.translate(cx, cy);
    if (this.attackDir === 'up') {
      ctx.rotate(-Math.PI * 0.5);
    } else if (this.attackDir === 'down') {
      ctx.rotate(Math.PI * 0.5);
    } else {
      ctx.scale(this.facing, 1);
    }
    ctx.globalAlpha = alpha;

    // Dead Cells additive crimson/gold plasma halo behind the blade arc!
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * 0.52;
    ctx.strokeStyle = this.currentSwingEmpowered ? '#f5d487' : '#ff2a48';
    ctx.lineWidth = this.attackStep === 2 ? 9 : 6;
    ctx.beginPath();
    ctx.arc(5, 0, this.attackStep === 2 ? 36 : 29, -0.88, 0.82);
    ctx.stroke();
    ctx.restore();

    if (this.attackStep === 1) {
      // Fast horizontal-downward / directional bone & crimson slash
      ctx.beginPath();
      ctx.arc(4, 0, 31, -0.82, 0.76);
      ctx.arc(0, 0, 17, 0.68, -0.74, true);
      ctx.closePath();
      ctx.fillStyle = this.currentSwingEmpowered ? '#e6bd67' : '#d41e3a';
      ctx.fill();

      // Razor bright bone-white cutting edge
      ctx.beginPath();
      ctx.arc(5, 0, 31, -0.76, 0.72);
      ctx.strokeStyle = '#fff9ee';
      ctx.lineWidth = this.currentSwingEmpowered ? 3.2 : 2.6;
      ctx.stroke();
    } else {
      // Combo 2: heavy wider upward crimson-gold cleave
      ctx.beginPath();
      ctx.arc(6, -1, 39, -1.08, 0.94);
      ctx.arc(-1, -1, 21, 0.86, -1.0, true);
      ctx.closePath();
      ctx.fillStyle = this.currentSwingEmpowered ? '#e6bd67' : '#b81430';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(6, -1, 35, -0.98, 0.88);
      ctx.strokeStyle = '#f5d487';
      ctx.lineWidth = 2.8;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(7, -1, 39, -1.02, 0.9);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    ctx.restore();
  }
}
