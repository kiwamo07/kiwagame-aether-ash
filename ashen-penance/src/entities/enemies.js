import { clamp } from '../core/physics.js';
import { drawAdditiveGlow, drawGroundShadow } from '../core/gfx.js';

/**
 * Base class for corridor enemies.
 */
class BaseEnemy {
  constructor({ type, x, y, w, h, maxHp }) {
    this.type = type;
    this.x = x;
    this.y = y;
    this.w = w;
    this.h = h;
    this.maxHp = maxHp;
    this.hp = maxHp;
    this.dead = false;
    this.facing = -1;
    this.state = 'idle';
    this.stateTimer = 0;
    this.hitFlashTimer = 0;
    this.lastHitSwingId = -1;
    this.animTime = Math.random() * 6;
  }

  getHitbox() {
    if (this.dead) return null;
    return { x: this.x, y: this.y, w: this.w, h: this.h };
  }

  /**
   * Returns active melee attack hitbox if currently attacking, else null.
   * @returns {{x:number,y:number,w:number,h:number,damage:number}|null}
   */
  getAttackHitbox() {
    return null;
  }

  takeDamage(amount, hitInfo, effects) {
    if (this.dead) return false;
    if (hitInfo && hitInfo.swingId === this.lastHitSwingId) return false;
    if (hitInfo) this.lastHitSwingId = hitInfo.swingId;

    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimer = 0.12;
    const isHeavy = hitInfo && hitInfo.step === 2;

    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.45;
    effects.shakeCamera(isHeavy ? 3.2 : 2.0, 0.09);
    effects.triggerHitstop(isHeavy ? 0.036 : 0.022);
    effects.spawnBurst(cx, cy, isHeavy ? 12 : 7, '#c91d36', 110);
    effects.spawnBurst(cx, cy, 5, '#e0d6c5', 85);
    effects.audio.playHit(isHeavy);

    if (this.hp <= 0) {
      this.dead = true;
      effects.spawnBurst(cx, cy, 18, '#d8cfc0', 135);
      effects.spawnBurst(cx, cy, 14, '#8a1224', 120);
    }
    return true;
  }

  _renderMiniHpBar(ctx) {
    if (this.dead || this.hp >= this.maxHp) return;
    const barW = 24;
    const bx = Math.round(this.x + this.w * 0.5 - barW * 0.5);
    const by = Math.round(this.y - 8);
    ctx.fillStyle = '#0a0810';
    ctx.fillRect(bx, by, barW, 4);
    ctx.fillStyle = '#c91d36';
    ctx.fillRect(bx + 1, by + 1, Math.round((barW - 2) * (this.hp / this.maxHp)), 2);
  }
}

/**
 * Кающийся (Penitent):
 * Slow chained prisoner who executes a clearly telegraphed lunging cleaver strike.
 * Teaches the player Dash i-frame timing.
 */
export class PenitentEnemy extends BaseEnemy {
  /**
   * @param {object} cfg
   * @param {number} cfg.x
   * @param {number} cfg.floorY
   * @param {number} cfg.minX
   * @param {number} cfg.maxX
   */
  constructor({ x, floorY, minX, maxX }) {
    const w = 18;
    const h = 30;
    super({
      type: 'penitent',
      x,
      y: floorY - h,
      w,
      h,
      maxHp: 45,
    });
    this.floorY = floorY;
    this.minX = minX;
    this.maxX = maxX - w;
    this.vx = 0;
    this.lungeDir = -1;
    this.state = 'patrol';
    this.patrolDir = -1;
  }

  getAttackHitbox() {
    if (this.dead || this.state !== 'lunge') return null;
    const reach = 16;
    return {
      x: this.lungeDir === 1 ? this.x + this.w - 4 : this.x - reach + 4,
      y: this.y + 4,
      w: reach,
      h: this.h - 6,
      damage: 15,
    };
  }

  update(dt, { player, bullets, effects }) {
    if (this.dead) return;
    this.animTime += dt;
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);

    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.5;
    const px = player.x + player.w * 0.5;
    const py = player.y + player.h * 0.5;
    const dx = px - cx;
    const dy = py - cy;

    if (this.state === 'patrol') {
      const patrolSpeed = 28;
      this.x += this.patrolDir * patrolSpeed * dt;
      if (this.x <= this.minX) {
        this.x = this.minX;
        this.patrolDir = 1;
      } else if (this.x >= this.maxX) {
        this.x = this.maxX;
        this.patrolDir = -1;
      }
      this.facing = this.patrolDir;

      // Spot player on same corridor elevation -> start clear telegraph!
      if (!player.isDead && Math.abs(dx) <= 155 && Math.abs(dy) <= 56) {
        this.state = 'telegraph';
        this.stateTimer = 0.58;
        this.lungeDir = dx >= 0 ? 1 : -1;
        this.facing = this.lungeDir;

        // Mandatory telegraph line showing lunge trajectory
        const lungeReach = clamp(
          this.x + this.lungeDir * 68,
          this.minX,
          this.maxX
        ) + this.w * 0.5 + this.lungeDir * 14;
        bullets.spawnTelegraph({
          kind: 'line',
          x: cx,
          y: this.y + 15,
          x2: lungeReach,
          y2: this.y + 15,
          duration: 0.58,
          color: '#e6bd67',
        });
      }
    } else if (this.state === 'telegraph') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.state = 'lunge';
        this.stateTimer = 0.22;
        effects.spawnBurst(cx, this.floorY - 2, 5, '#9c9284', 55);
      }
    } else if (this.state === 'lunge') {
      this.stateTimer -= dt;
      this.x = clamp(this.x + this.lungeDir * 255 * dt, this.minX, this.maxX);
      if (this.stateTimer <= 0) {
        this.state = 'recover';
        this.stateTimer = 0.8;
      }
    } else if (this.state === 'recover') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.state = 'patrol';
      }
    }
  }

  render(ctx) {
    if (this.dead) return;
    const cx = Math.round(this.x + this.w * 0.5);
    const bottomY = Math.round(this.y + this.h);
    const flash = this.hitFlashTimer > 0;
    const isTelegraph = this.state === 'telegraph';
    const isLunge = this.state === 'lunge';
    const isRecover = this.state === 'recover';

    drawGroundShadow(ctx, cx, bottomY, 18, 0.5);
    if (isTelegraph || isLunge) {
      drawAdditiveGlow(ctx, cx, bottomY - 18, 24, isLunge ? 'rgba(224, 40, 68, 0.34)' : 'rgba(245, 212, 135, 0.28)');
    }

    ctx.save();
    ctx.translate(cx, bottomY);
    ctx.scale(this.facing, 1);

    // Subtle telegraph gold-crimson warning aura
    if (isTelegraph) {
      ctx.fillStyle = 'rgba(230, 189, 103, 0.28)';
      ctx.fillRect(-13, -34, 26, 34);
    }

    // Hunched prisoner legs & dragging iron chain
    const walkBob = this.state === 'patrol' ? Math.sin(this.animTime * 6) * 2 : 0;
    ctx.fillStyle = '#332d40';
    ctx.fillRect(-10, -4, 7, 2); // ankle chain
    ctx.fillStyle = flash ? '#ffffff' : '#181421';
    ctx.fillRect(-5 - Math.round(walkBob * 0.5), -9, 4, 9);
    ctx.fillRect(1 + Math.round(walkBob * 0.5), -9, 4, 9);

    // Tattered penitent robe torso (lean forward during lunge, hunched during recover)
    const lean = isLunge ? 4 : isTelegraph ? -3 : isRecover ? 2 : 0;
    ctx.fillStyle = flash ? '#ffffff' : '#241e2e';
    ctx.fillRect(-7 + lean, -24, 14, 16);

    // Crimson penitent shroud & chains across chest
    ctx.fillStyle = flash ? '#ff2a48' : '#7a1224';
    ctx.fillRect(-7 + lean, -23, 14, 5);
    ctx.fillStyle = '#9c9284';
    ctx.fillRect(-5 + lean, -16, 10, 2);

    // Bone-iron prisoner cage mask
    ctx.fillStyle = flash ? '#ffffff' : '#d8cfc0';
    ctx.fillRect(-3 + lean, -31, 8, 8);
    ctx.fillStyle = isTelegraph ? '#ff2a48' : '#8a1224';
    ctx.fillRect(1 + lean, -28, 3, 2);

    // Heavy iron cleaver
    if (isTelegraph) {
      // Raised behind head with bright gold glint
      ctx.fillStyle = '#e6bd67';
      ctx.fillRect(-12, -36, 5, 16);
      ctx.fillStyle = '#fff5e0';
      ctx.fillRect(-11, -35, 2, 12);
    } else if (isLunge) {
      // Thrust forward with crimson trail
      ctx.fillStyle = '#c91d36';
      ctx.fillRect(4, -20, 18, 6);
      ctx.fillStyle = '#f5efe4';
      ctx.fillRect(6, -19, 15, 3);
    } else {
      ctx.fillStyle = '#9c9284';
      ctx.fillRect(4 + lean, -17, 10, 4);
    }

    ctx.restore();
    this._renderMiniHpBar(ctx);
  }
}

/**
 * Мутировавший Звонарь (Bell-Husk):
 * Hovers on elevated vantage points and fires a slow, readable 3-orb crimson fan.
 * Teaches the player to weave and jump between bullets.
 */
export class BellHuskEnemy extends BaseEnemy {
  /**
   * @param {object} cfg
   * @param {number} cfg.x
   * @param {number} cfg.y
   */
  constructor({ x, y }) {
    super({
      type: 'bell_husk',
      x,
      y,
      w: 22,
      h: 26,
      maxHp: 36,
    });
    this.anchorY = y;
    this.state = 'idle';
    this.stateTimer = 0.6;
    this.aimAngle = Math.PI;
  }

  update(dt, { player, bullets, effects }) {
    if (this.dead) return;
    this.animTime += dt;
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);

    // Gentle hover oscillation
    this.y = this.anchorY + Math.sin(this.animTime * 2.5) * 4;

    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.55;
    const px = player.x + player.w * 0.5;
    const py = player.y + player.h * 0.5;
    const dist = Math.hypot(px - cx, py - cy);
    this.facing = px >= cx ? 1 : -1;

    if (this.state === 'idle') {
      this.stateTimer -= dt;
      if (!player.isDead && this.stateTimer <= 0 && dist <= 290) {
        this.state = 'telegraph';
        this.stateTimer = 0.65;
        this.aimAngle = Math.atan2(py - cy, px - cx);

        // Telegraph all 3 fan trajectories so the player can plan their jump!
        const spread = 0.38; // ~22 deg wide corridors
        for (let k = -1; k <= 1; k++) {
          const a = this.aimAngle + k * spread;
          bullets.spawnTelegraph({
            kind: 'line',
            x: cx,
            y: cy,
            x2: cx + Math.cos(a) * 140,
            y2: cy + Math.sin(a) * 140,
            duration: 0.65,
            color: '#c91d36',
          });
        }
      }
    } else if (this.state === 'telegraph') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        // Fire slow readable 3-orb crimson fan
        const spread = 0.38;
        for (let k = -1; k <= 1; k++) {
          const a = this.aimAngle + k * spread;
          bullets.spawnBullet({
            type: 'orb',
            x: cx,
            y: cy,
            angle: a,
            speed: 112,
            visualRadius: 5.5,
            damage: 15,
            life: 4.0,
          });
        }
        effects.spawnBurst(cx, cy, 8, '#cca352', 75);
        this.state = 'idle';
        this.stateTimer = 1.7;
      }
    }
  }

  render(ctx) {
    if (this.dead) return;
    const cx = Math.round(this.x + this.w * 0.5);
    const cy = Math.round(this.y + this.h * 0.5);
    const flash = this.hitFlashTimer > 0;
    const isTelegraph = this.state === 'telegraph';
    const shakeX = isTelegraph ? Math.round(Math.sin(this.animTime * 48) * 1.5) : 0;

    drawAdditiveGlow(ctx, cx, cy + 6, 28, isTelegraph ? 'rgba(245, 212, 135, 0.34)' : 'rgba(201, 29, 54, 0.24)');

    ctx.save();
    ctx.translate(cx + shakeX, cy);

    // Mutated fluttering bone wings
    const flap = Math.sin(this.animTime * 9) * 4;
    ctx.fillStyle = flash ? '#ffffff' : '#bfb4a2';
    ctx.beginPath();
    ctx.moveTo(-8, -4);
    ctx.lineTo(-19, -11 + flap);
    ctx.lineTo(-14, 2 + flap * 0.4);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(8, -4);
    ctx.lineTo(19, -11 + flap);
    ctx.lineTo(14, 2 + flap * 0.4);
    ctx.closePath();
    ctx.fill();

    // Tarnished bronze gothic bell body
    ctx.beginPath();
    ctx.moveTo(-6, -11);
    ctx.lineTo(6, -11);
    ctx.lineTo(10, 7);
    ctx.lineTo(-10, 7);
    ctx.closePath();
    ctx.fillStyle = flash ? '#ffffff' : isTelegraph ? '#b88f3d' : '#7a5c28';
    ctx.fill();

    // Rim & crack detail
    ctx.fillStyle = flash ? '#ffffff' : '#cca352';
    ctx.fillRect(-11, 5, 22, 3);
    ctx.fillStyle = '#14101c';
    ctx.fillRect(-2, -6, 2, 8);

    // Glowing crimson bell clapper eye
    ctx.fillStyle = isTelegraph ? '#fff5e0' : '#ff2a48';
    ctx.beginPath();
    ctx.arc(0, 9, isTelegraph ? 4 : 3, 0, Math.PI * 2);
    ctx.fill();

    // Hanging chain below
    ctx.fillStyle = '#3b344a';
    ctx.fillRect(-1, 12, 2, 7);

    ctx.restore();
    this._renderMiniHpBar(ctx);
  }
}

/**
 * Кадильщик-Фанатик (Censer Acolyte):
 * Hooded cathedral caster who swings a burning iron censer and calls down a
 * telegraphed vertical Altar Pillar beam at the player's locked X coordinate.
 * Teaches proactive positioning and interrupting ranged casters.
 */
export class CenserAcolyteEnemy extends BaseEnemy {
  /**
   * @param {object} cfg
   * @param {number} cfg.x
   * @param {number} cfg.floorY
   */
  constructor({ x, floorY }) {
    const w = 18;
    const h = 32;
    super({
      type: 'censer_acolyte',
      x,
      y: floorY - h,
      w,
      h,
      maxHp: 42,
    });
    this.floorY = floorY;
    this.state = 'idle';
    this.stateTimer = 0.7;
    this.targetBeamX = x;
  }

  update(dt, { player, bullets, effects }) {
    if (this.dead) return;
    this.animTime += dt;
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);

    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.45;
    const px = player.x + player.w * 0.5;
    const py = player.y + player.h * 0.5;
    const dist = Math.hypot(px - cx, py - cy);
    this.facing = px >= cx ? 1 : -1;

    if (this.state === 'idle') {
      this.stateTimer -= dt;
      if (!player.isDead && this.stateTimer <= 0 && dist <= 285) {
        this.state = 'chant';
        this.stateTimer = 0.68;
        this.targetBeamX = px;

        // Spawn a telegraphed vertical crimson pillar at the player's locked X
        bullets.spawnBeam({
          x1: this.targetBeamX,
          y1: Math.max(24, this.floorY - 260),
          x2: this.targetBeamX,
          y2: this.floorY,
          visualWidth: 22,
          damage: 18,
          telegraphTime: 0.72,
          activeTime: 0.28,
          fadeTime: 0.16,
          colorCore: '#fff6e8',
          colorOuter: '#c91d36',
        });
        effects.spawnBurst(cx, cy - 10, 6, '#e6bd67', 60);
      }
    } else if (this.state === 'chant') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        // Release 2 slow horizontal ash embers from the censer
        for (const dir of [-1, 1]) {
          bullets.spawnBullet({
            type: 'orb',
            x: cx + dir * 8,
            y: cy,
            vx: dir * 95,
            vy: -12,
            visualRadius: 5,
            damage: 14,
            life: 2.6,
            colorOuter: '#cca352',
          });
        }
        effects.spawnBurst(cx, cy, 8, '#c91d36', 75);
        this.state = 'recover';
        this.stateTimer = 1.65;
      }
    } else if (this.state === 'recover') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.state = 'idle';
        this.stateTimer = 0.55;
      }
    }
  }

  render(ctx) {
    if (this.dead) return;
    const cx = Math.round(this.x + this.w * 0.5);
    const bottomY = Math.round(this.y + this.h);
    const flash = this.hitFlashTimer > 0;
    const isChant = this.state === 'chant';

    drawGroundShadow(ctx, cx, bottomY, 18, 0.5);
    drawAdditiveGlow(ctx, cx + this.facing * 8, bottomY - (isChant ? 26 : 14), isChant ? 32 : 20, isChant ? 'rgba(245, 212, 135, 0.36)' : 'rgba(224, 40, 68, 0.22)');

    ctx.save();
    ctx.translate(cx, bottomY);
    ctx.scale(this.facing, 1);

    if (isChant) {
      ctx.fillStyle = 'rgba(230, 189, 103, 0.24)';
      ctx.fillRect(-12, -36, 24, 36);
    }

    // Tall tapered crimson-obsidian ceremonial cassock
    ctx.fillStyle = flash ? '#ffffff' : '#1b1424';
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.lineTo(-5, -24);
    ctx.lineTo(5, -24);
    ctx.lineTo(8, 0);
    ctx.closePath();
    ctx.fill();

    // Gold stole & crimson mantle
    ctx.fillStyle = flash ? '#ff2a48' : '#8f1328';
    ctx.fillRect(-6, -24, 12, 8);
    ctx.fillStyle = '#cca352';
    ctx.fillRect(-2, -24, 4, 21);

    // Pointed inquisitor hood
    ctx.fillStyle = flash ? '#ffffff' : '#2a2136';
    ctx.beginPath();
    ctx.moveTo(-5, -24);
    ctx.lineTo(0, -35);
    ctx.lineTo(6, -24);
    ctx.closePath();
    ctx.fill();

    // Glowing eye slits
    ctx.fillStyle = isChant ? '#fff5e0' : '#ff2a48';
    ctx.fillRect(1, -28, 3, 2);

    // Swinging iron censer & glowing ember core
    const swing = Math.sin(this.animTime * (isChant ? 16 : 4)) * (isChant ? 5 : 2.5);
    const censerX = Math.round(9 + swing);
    const censerY = isChant ? -26 : -14;
    ctx.strokeStyle = '#9e7b38';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(5, -20);
    ctx.lineTo(censerX, censerY);
    ctx.stroke();

    ctx.fillStyle = isChant ? '#f5d487' : '#cca352';
    ctx.fillRect(censerX - 3, censerY - 2, 6, 5);
    ctx.fillStyle = isChant ? '#ffffff' : '#ff2a48';
    ctx.fillRect(censerX - 1, censerY - 1, 2, 3);

    ctx.restore();
    this._renderMiniHpBar(ctx);
  }
}

/**
 * Instantiate enemy list from level spawn definitions.
 * @param {Array<object>} spawns
 * @returns {Array<PenitentEnemy|BellHuskEnemy|CenserAcolyteEnemy>}
 */
export function createEnemiesFromSpawns(spawns) {
  const result = [];
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    if (s.type === 'penitent') {
      result.push(new PenitentEnemy(s));
    } else if (s.type === 'bell_husk') {
      result.push(new BellHuskEnemy(s));
    } else if (s.type === 'censer_acolyte') {
      result.push(new CenserAcolyteEnemy(s));
    }
  }
  return result;
}
