import { BaseBoss } from './baseBoss.js';
import { clamp } from '../core/physics.js';

/**
 * Shared Gothic Boss helper base for multi-floor bosses (arena-relative Y, strict clamping, rich VFX).
 */
class ArenaBoss extends BaseBoss {
  constructor(cfg, floorY, arena) {
    super(cfg);
    this.floorY = floorY;
    this.arena = arena;
    this.arenaCenterX = (arena.left + arena.right) * 0.5;
    this.facing = -1;
    this.animTime = 0;
    this.smState = 'idle';
    this.smTimer = 0;
    this.patternIndex = 0;
    this.subStep = 0;
    this.targetX = this.x;
    this.targetY = this.y;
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
    this.targetY = this.spawnY;
  }

  activate() {
    super.activate();
    this.smState = 'intro';
    this.smTimer = 0.78;
    this.stateVisual = 'idle';
  }

  onHit(_amount, hitInfo, effects) {
    const isHeavy = hitInfo && hitInfo.step === 2;
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.45;
    effects.shakeCamera(isHeavy ? 3.8 : 2.2, isHeavy ? 0.12 : 0.08);
    effects.triggerHitstop(isHeavy ? 0.04 : 0.024);
    effects.spawnBurst(cx, cy, isHeavy ? 12 : 7, '#d8cfc0', 115);
    effects.spawnBurst(cx, cy, isHeavy ? 10 : 5, '#c91d36', 100);
    effects.audio.playHit(isHeavy);
  }

  onPhaseChange(_newPhase, effects) {
    this.smState = 'phase_transition';
    this.smTimer = 0;
    this.subStep = 0;
    if (effects.audio && effects.audio.playPhaseRoar) {
      effects.audio.playPhaseRoar();
    } else if (effects.audio) {
      effects.audio.playGateSlam();
    }
  }

  onPhaseTransitionComplete(_newPhase, _context) {
    this.patternIndex = 0;
    this.smState = 'choose';
    this.smTimer = 0.25;
    this.stateVisual = 'idle';
  }

  onDefeated(effects) {
    this.smState = 'defeated';
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.5;
    effects.shakeCamera(8.5, 0.45);
    effects.triggerHitstop(0.12);
    effects.spawnBurst(cx, cy, 28, '#e6bd67', 165);
    effects.spawnBurst(cx, cy, 26, '#c91d36', 155);
    effects.audio.playVictory();
  }

  _clampToArena() {
    this.x = clamp(this.x, this.arena.left + 10, this.arena.right - this.w - 10);
    this.y = clamp(this.y, this.arena.top + 10, this.floorY - this.h);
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

  _enterVulnerable(duration) {
    this.smState = 'vulnerable';
    this.smTimer = duration;
    this.stateVisual = 'vulnerable';
  }
}

/**
 * Floor 1B Boss: ПАЛАЧ КОЛОКОЛЬНИ (Bell Executioner)
 * Hooded prison executioner wielding a colossal cracked bronze torture bell.
 */
export class BellExecutioner extends ArenaBoss {
  constructor(centerX, floorY, arena) {
    const w = 38;
    const h = 58;
    super(
      {
        id: 'bell-executioner',
        name: 'ПАЛАЧ КОЛОКОЛЬНИ',
        title: 'Звонарь Казней • Этаж I',
        x: centerX - w * 0.5,
        y: floorY - h,
        w,
        h,
        maxHp: 430,
        phaseThresholds: [0.55],
      },
      floorY,
      arena
    );
    this.leapStartX = this.x;
    this.leapTargetX = this.x;
    this.leapElapsed = 0;
    this.leapDuration = 0.44;
  }

  update(dt, context) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.animTime += dt;
    if (this.defeated || !this.active) {
      super.update(dt, context);
      return;
    }
    if (super.update(dt, context)) {
      this._glideToward(this.arenaCenterX - this.w * 0.5, this.floorY - this.h, 160, dt);
      return;
    }

    const { player, bullets, effects } = context;
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.45;
    const px = player.x + player.w * 0.5;
    this.contactHitboxes.length = 0;
    this.facing = px >= cx ? 1 : -1;

    if (this.smState === 'intro') {
      this.smTimer -= dt;
      if (this.smTimer <= 0) this.smState = 'choose';
      return;
    }

    if (this.smState === 'choose') {
      const order =
        this.phase === 1
          ? ['bell_slam', 'toll_rings', 'chain_beams']
          : ['toll_rings', 'bell_slam', 'chain_beams', 'blood_knell'];
      const pick = order[this.patternIndex % order.length];
      this.patternIndex += 1;
      this.subStep = 0;

      if (pick === 'bell_slam') {
        const tx = clamp(px, this.arena.left + 48, this.arena.right - 48);
        this.leapTargetX = tx - this.w * 0.5;
        this.smState = 'slam_telegraph';
        this.smTimer = this.phase === 2 ? 0.54 : 0.62;
        this.stateVisual = 'telegraph';
        bullets.spawnTelegraph({
          kind: 'floor_zone',
          x: tx,
          y: this.floorY,
          w: 66,
          h: 96,
          duration: this.smTimer,
        });
      } else if (pick === 'toll_rings') {
        this.smState = 'toll_telegraph';
        this.smTimer = 0.56;
        this.stateVisual = 'telegraph';
        bullets.spawnTelegraph({ kind: 'ring', x: cx, y: cy, radius: 42, duration: 0.56, color: '#e6bd67' });
      } else if (pick === 'chain_beams') {
        this.smState = 'beams_fire';
        this.smTimer = 0.1;
        this.stateVisual = 'telegraph';
      } else {
        this.smState = 'knell_telegraph';
        this.smTimer = 0.58;
        this.stateVisual = 'telegraph';
        bullets.spawnTelegraph({ kind: 'ring', x: cx, y: cy, radius: 52, duration: 0.58, color: '#ff2a48' });
      }
      return;
    }

    if (this.smState === 'slam_telegraph') {
      this.stateVisual = 'telegraph';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        this.leapStartX = this.x;
        this.leapElapsed = 0;
        this.smState = 'slam_air';
      }
      return;
    }

    if (this.smState === 'slam_air') {
      this.stateVisual = 'attack';
      this.leapElapsed += dt;
      const t = clamp(this.leapElapsed / this.leapDuration, 0, 1);
      this.x = this.leapStartX + (this.leapTargetX - this.leapStartX) * t;
      this.y = this.floorY - this.h - Math.sin(t * Math.PI) * 130;
      this._clampToArena();

      if (t > 0.72) {
        this.contactHitboxes.push({ x: this.x - 6, y: this.y + 12, w: this.w + 12, h: this.h - 10, damage: 20 });
      }
      if (t >= 1) {
        this.y = this.floorY - this.h;
        const lcx = this.x + this.w * 0.5;
        effects.shakeCamera(7.0, 0.28);
        effects.audio.playGateSlam();
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('blood', lcx, this.floorY - 12, 18);
          effects.spawnGothicVfx('bone', lcx, this.floorY - 10, 12);
          effects.spawnGothicVfx('cross', lcx, this.floorY - 22, 6);
          effects.spawnGothicVfx('shockring', lcx, this.floorY - 6, 2, { color: '#cca352', maxRadius: 94 });
        }
        const wspd = this.phase === 2 ? 220 : 188;
        for (const dir of [-1, 1]) {
          bullets.spawnBullet({ type: 'wave', x: lcx + dir * 16, y: this.floorY, vx: dir * wspd, vy: 0, visualW: 26, visualH: 16, damage: 16, life: 3.2 });
        }
        const fan = this.phase === 2 ? 6 : 4;
        for (let k = 0; k < fan; k++) {
          const a = -Math.PI * 0.85 + (k / (fan - 1)) * Math.PI * 0.7;
          bullets.spawnBullet({ type: k % 2 === 0 ? 'bone' : 'cross', x: lcx, y: this.floorY - 20, angle: a, speed: 122, visualRadius: 5.5, damage: 15, life: 3.6 });
        }
        this._enterVulnerable(1.0);
      }
      return;
    }

    if (this.smState === 'toll_telegraph') {
      this.stateVisual = 'telegraph';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        const count = this.phase === 2 ? 12 : 10;
        const offset = this.subStep * 0.32;
        for (let k = 0; k < count; k++) {
          const a = (k / count) * Math.PI * 2 + offset;
          bullets.spawnBullet({
            type: this.subStep % 2 === 0 ? 'cross' : 'orb',
            x: cx,
            y: cy,
            angle: a,
            speed: this.phase === 2 ? 122 : 106,
            visualRadius: 5.8,
            damage: 15,
            life: 4.5,
          });
        }
        effects.shakeCamera(3.6, 0.14);
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('shockring', cx, cy, 1, { color: '#e6bd67', maxRadius: 76 });
          effects.spawnGothicVfx('cross', cx, cy, 4);
        }
        this.subStep += 1;
        if (this.subStep < (this.phase === 2 ? 3 : 2)) {
          this.smTimer = 0.56;
        } else {
          this._enterVulnerable(1.05);
        }
      }
      return;
    }

    if (this.smState === 'beams_fire') {
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        // Combined wider Vertical + Horizontal laser grid (NO safe_zone hints!)
        const lanes = 5;
        const arenaW = this.arena.right - this.arena.left;
        const lw = arenaW / lanes;
        const parity = this.subStep % 2;
        for (let i = 0; i < lanes; i++) {
          const lx = this.arena.left + i * lw;
          if (i % 2 === parity) {
            bullets.spawnBeam({
              x1: lx + lw * 0.5,
              y1: this.arena.top,
              x2: lx + lw * 0.5,
              y2: this.floorY,
              visualWidth: 30,
              damage: 20,
              telegraphTime: 0.64,
              activeTime: 0.34,
            });
          }
        }
        // Simultaneous horizontal sweep laser at alternating jump/mid height!
        const horizY = this.subStep % 2 === 0 ? this.floorY - 30 : this.floorY - 94;
        bullets.spawnBeam({
          x1: this.arena.left,
          y1: horizY,
          x2: this.arena.right,
          y2: horizY,
          visualWidth: 28,
          damage: 20,
          telegraphTime: 0.68,
          activeTime: 0.34,
        });
        this.subStep += 1;
        if (this.phase === 2 && this.subStep < 2) {
          this.smTimer = 0.88;
        } else {
          this.smState = 'beams_wait';
          this.smTimer = 0.84;
        }
      }
      return;
    }

    if (this.smState === 'beams_wait') {
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      if (this.smTimer <= 0) this._enterVulnerable(1.05);
      return;
    }

    if (this.smState === 'knell_telegraph') {
      this.stateVisual = 'telegraph';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        for (let s = -1; s <= 1; s += 2) {
          bullets.spawnBullet({
            type: 'homing',
            x: cx + s * 22,
            y: cy - 12,
            angle: Math.atan2(player.y - cy, px - cx) + s * 0.45,
            speed: 118,
            visualRadius: 6,
            damage: 15,
            homingDuration: 0.85,
            turnRate: 2.0,
            life: 4.4,
          });
        }
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2 + this.subStep * 0.25;
          bullets.spawnBullet({ type: 'bone', x: cx, y: cy, angle: a, speed: 124, visualRadius: 5.5, damage: 15, life: 4.0 });
        }
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('blood', cx, cy, 14);
          effects.spawnGothicVfx('cross', cx, cy, 6);
        }
        this._enterVulnerable(1.0);
      }
      return;
    }

    if (this.smState === 'vulnerable') {
      this.stateVisual = 'vulnerable';
      this.y = this.floorY - this.h;
      this.smTimer -= dt;
      if (this.smTimer <= 0) this.smState = 'choose';
    }
  }

  render(ctx, time) {
    if (this.defeated) {
      this.renderFloatingNumbers(ctx);
      return;
    }
    const cx = Math.round(this.x + this.w * 0.5);
    const cy = Math.round(this.y + this.h * 0.5);
    const bottomY = Math.round(this.y + this.h);
    const flash = this.hitFlashTimer > 0;

    this.renderStateHalo(ctx, cx, cy, 31, time);

    ctx.save();
    ctx.translate(cx, bottomY);
    ctx.scale(this.facing, 1);

    // Heavy crimson executioner robe
    ctx.fillStyle = flash ? '#ffffff' : '#1a1322';
    ctx.fillRect(-14, -44, 28, 44);
    ctx.fillStyle = flash ? '#ff3858' : '#8f1328';
    ctx.fillRect(-12, -44, 24, 26);
    ctx.fillStyle = '#cca352';
    ctx.fillRect(-2, -42, 4, 34);

    // Tall pointed executioner hood with iron eye-slit
    ctx.fillStyle = flash ? '#ffffff' : '#7a1022';
    ctx.beginPath();
    ctx.moveTo(-9, -44);
    ctx.lineTo(0, -64);
    ctx.lineTo(9, -44);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff5e0';
    ctx.fillRect(2, -51, 4, 2);

    // Colossal Cracked Bronze Torture Bell held at side/overhead
    const swing = Math.sin(time * (this.stateVisual === 'telegraph' ? 22 : 4)) * 4;
    const bx = 18;
    const by = this.stateVisual === 'telegraph' ? -44 : -24 + swing;
    ctx.fillStyle = flash ? '#ffffff' : '#9e7b38';
    ctx.beginPath();
    ctx.moveTo(bx - 7, by - 12);
    ctx.lineTo(bx + 7, by - 12);
    ctx.lineTo(bx + 13, by + 10);
    ctx.lineTo(bx - 13, by + 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e6bd67';
    ctx.fillRect(bx - 14, by + 8, 28, 3);
    ctx.fillStyle = '#ff2a48';
    ctx.beginPath();
    ctx.arc(bx, by + 13, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    this.renderFloatingNumbers(ctx);
  }
}

/**
 * Floor 2B Boss: ВДОВА МОЩЕЙ (Reliquary Widow)
 * Spectral floating ossuary matriarch wrapped in bone ribs and golden chains.
 */
export class ReliquaryWidow extends ArenaBoss {
  constructor(centerX, floorY, arena) {
    const w = 36;
    const h = 54;
    super(
      {
        id: 'reliquary-widow',
        name: 'ВДОВА МОЩЕЙ',
        title: 'Хранительница Костницы • Этаж II',
        x: centerX - w * 0.5,
        y: floorY - 140,
        w,
        h,
        maxHp: 510,
        phaseThresholds: [0.52],
      },
      floorY,
      arena
    );
    this.aimAngle = Math.PI;
  }

  update(dt, context) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.animTime += dt;
    if (this.defeated || !this.active) {
      super.update(dt, context);
      return;
    }
    if (super.update(dt, context)) {
      this._glideToward(this.arenaCenterX - this.w * 0.5, this.floorY - 145, 190, dt);
      return;
    }

    const { player, bullets, effects } = context;
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.5;
    const px = player.x + player.w * 0.5;
    const py = player.y + player.h * 0.5;
    this.contactHitboxes.length = 0;
    this.facing = px >= cx ? 1 : -1;

    if (this.smState === 'intro') {
      this.smTimer -= dt;
      if (this.smTimer <= 0) this.smState = 'choose';
      return;
    }

    if (this.smState === 'choose') {
      const order =
        this.phase === 1
          ? ['bone_fans', 'shrine_blink', 'rib_cage']
          : ['shrine_blink', 'bone_fans', 'rib_cage'];
      const pick = order[this.patternIndex % order.length];
      this.patternIndex += 1;
      this.subStep = 0;

      if (pick === 'bone_fans') {
        this.targetX = (px > this.arenaCenterX ? this.arena.left + 90 : this.arena.right - 130);
        this.targetY = this.floorY - 136;
        this.smState = 'fans_telegraph';
        this.smTimer = 0.54;
        this.stateVisual = 'telegraph';
        this.aimAngle = Math.atan2(py - cy, px - cx);
      } else if (pick === 'shrine_blink') {
        this.smState = 'blink_step';
        this.smTimer = 0.45;
        this.stateVisual = 'telegraph';
      } else {
        this.targetX = this.arenaCenterX - this.w * 0.5;
        this.targetY = this.floorY - 144;
        this.smState = 'cage_telegraph';
        this.smTimer = 0.58;
        this.stateVisual = 'telegraph';
        bullets.spawnTelegraph({ kind: 'ring', x: this.arenaCenterX, y: this.floorY - 116, radius: 52, duration: 0.58, color: '#f0e9dc' });
      }
      return;
    }

    if (this.smState === 'fans_telegraph') {
      this._glideToward(this.targetX, this.targetY, 260, dt);
      this.stateVisual = this.subStep === 0 ? 'telegraph' : 'attack';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        const aim = Math.atan2(py - cy, px - cx);
        const count = this.phase === 2 ? 6 : 5;
        for (let i = 0; i < count; i++) {
          const a = aim + (i - (count - 1) * 0.5) * 0.25;
          bullets.spawnBullet({
            type: i % 2 === 0 ? 'bone' : 'cross',
            x: cx,
            y: cy,
            angle: a,
            speed: this.phase === 2 ? 148 : 132,
            visualRadius: 5.6,
            damage: 15,
            life: 4.2,
          });
        }
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('bone', cx, cy, 8);
          effects.spawnGothicVfx('blood', cx, cy, 8);
        }
        this.subStep += 1;
        if (this.subStep < 3) {
          this.smTimer = 0.44;
        } else {
          this._enterVulnerable(1.1);
        }
      }
      return;
    }

    if (this.smState === 'blink_step') {
      this.stateVisual = 'telegraph';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        // Leave wide vertical beam AND alternating horizontal beam at departure point!
        bullets.spawnBeam({
          x1: cx,
          y1: this.arena.top,
          x2: cx,
          y2: this.floorY,
          visualWidth: 28,
          damage: 20,
          telegraphTime: 0.6,
          activeTime: 0.34,
        });
        if (this.subStep % 2 === 1) {
          bullets.spawnBeam({
            x1: this.arena.left,
            y1: this.floorY - (this.subStep === 1 ? 32 : 96),
            x2: this.arena.right,
            y2: this.floorY - (this.subStep === 1 ? 32 : 96),
            visualWidth: 26,
            damage: 20,
            telegraphTime: 0.62,
            activeTime: 0.34,
          });
        }
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('cross', cx, cy, 5);
          effects.spawnGothicVfx('bone', cx, cy, 6);
        }
        const spots = [
          this.arena.left + 72,
          this.arena.right - this.w - 72,
          this.arenaCenterX - this.w * 0.5,
          this.arena.left + 170,
        ];
        this.x = spots[(this.patternIndex + this.subStep) % spots.length];
        this.y = this.floorY - 124 - (this.subStep % 2) * 38;
        this._clampToArena();
        effects.spawnBurst(this.x + this.w * 0.5, this.y + this.h * 0.5, 10, '#f0e9dc', 100);

        if (this.phase === 2) {
          bullets.spawnBullet({
            type: 'homing',
            x: this.x + this.w * 0.5,
            y: this.y + this.h * 0.5,
            angle: Math.atan2(py - this.y, px - this.x),
            speed: 112,
            visualRadius: 6,
            damage: 15,
            homingDuration: 0.75,
            turnRate: 1.9,
            life: 4.0,
          });
        }
        this.subStep += 1;
        const maxBlinks = this.phase === 2 ? 4 : 3;
        if (this.subStep < maxBlinks) {
          this.smTimer = 0.52;
        } else {
          this._enterVulnerable(1.15);
        }
      }
      return;
    }

    if (this.smState === 'cage_telegraph') {
      this._glideToward(this.targetX, this.targetY, 240, dt);
      this.stateVisual = 'telegraph';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        const count = this.phase === 2 ? 16 : 13;
        const gapAngle = Math.PI * 0.5 + (this.subStep % 2 === 0 ? -0.35 : 0.35);
        for (let k = 0; k < count; k++) {
          const a = (k / count) * Math.PI * 2;
          let diff = a - gapAngle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          if (Math.abs(diff) < 0.52) continue;
          bullets.spawnBullet({
            type: k % 2 === 0 ? 'bone' : 'cross',
            x: cx + Math.cos(a) * 16,
            y: cy + Math.sin(a) * 16,
            angle: a,
            speed: this.phase === 2 ? 128 : 110,
            visualRadius: 5.5,
            damage: 15,
            life: 4.4,
          });
        }
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('shockring', cx, cy, 2, { color: '#f0e9dc', maxRadius: 96 });
          effects.spawnGothicVfx('blood', cx, cy, 12);
        }
        this.subStep += 1;
        if (this.subStep < 2) {
          this.smTimer = 0.62;
        } else {
          this._enterVulnerable(1.15);
        }
      }
      return;
    }

    if (this.smState === 'vulnerable') {
      this.stateVisual = 'vulnerable';
      this._glideToward(this.x, this.floorY - this.h - 4, 210, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) this.smState = 'choose';
    }
  }

  render(ctx, time) {
    if (this.defeated) {
      this.renderFloatingNumbers(ctx);
      return;
    }
    const cx = Math.round(this.x + this.w * 0.5);
    const cy = Math.round(this.y + this.h * 0.5);
    const bob = Math.sin(time * 3.8) * 4;
    const flash = this.hitFlashTimer > 0;

    this.renderStateHalo(ctx, cx, cy + bob, 30, time);

    ctx.save();
    ctx.translate(cx, cy + Math.round(bob));

    // Orbiting floating rib-bones behind the Widow
    for (let i = 0; i < 4; i++) {
      const a = time * 2.2 + (i * Math.PI) / 2;
      const rx = Math.round(Math.cos(a) * 24);
      const ry = Math.round(Math.sin(a) * 14);
      ctx.fillStyle = '#f0e9dc';
      ctx.fillRect(rx - 4, ry - 1, 8, 2);
      ctx.fillStyle = '#c91d36';
      ctx.fillRect(rx - 1, ry - 1, 2, 2);
    }

    // Flowing tattered obsidian-crimson funeral shroud
    ctx.fillStyle = flash ? '#ffffff' : '#140f1c';
    ctx.beginPath();
    ctx.moveTo(-13, 24);
    ctx.lineTo(-9, -18);
    ctx.lineTo(9, -18);
    ctx.lineTo(13, 24);
    ctx.lineTo(5, 18);
    ctx.lineTo(0, 26);
    ctx.lineTo(-5, 18);
    ctx.closePath();
    ctx.fill();

    // Ribcage corset & crimson reliquary heart
    ctx.fillStyle = '#d8cfc0';
    ctx.fillRect(-7, -12, 14, 2);
    ctx.fillRect(-6, -7, 12, 2);
    ctx.fillRect(-5, -2, 10, 2);
    ctx.fillStyle = '#ff2a48';
    ctx.fillRect(-2, -10, 4, 6);

    // Veiled bone crown & weeping crimson eyes
    ctx.fillStyle = flash ? '#ffffff' : '#f0e9dc';
    ctx.fillRect(-6, -27, 12, 10);
    ctx.fillStyle = '#cca352';
    ctx.fillRect(-8, -29, 16, 3);
    ctx.fillStyle = '#ff2a48';
    ctx.fillRect(-4, -23, 2, 4);
    ctx.fillRect(2, -23, 2, 4);

    ctx.restore();
    this.renderFloatingNumbers(ctx);
  }
}

/**
 * Floor 3A Boss: КОСТЯНОЙ СЕРАФИМ (Ossuary Seraph)
 * Six-winged skeletal cathedral angel wielding twin crimson cross-swords.
 */
export class OssuarySeraph extends ArenaBoss {
  constructor(centerX, floorY, arena) {
    const w = 42;
    const h = 54;
    super(
      {
        id: 'ossuary-seraph',
        name: 'КОСТЯНОЙ СЕРАФИМ',
        title: 'Шестикрылый Судья • Этаж III',
        x: centerX - w * 0.5,
        y: floorY - 154,
        w,
        h,
        maxHp: 570,
        phaseThresholds: [0.52],
      },
      floorY,
      arena
    );
    this.diveStartX = this.x;
    this.diveTargetX = this.x;
    this.diveElapsed = 0;
    this.spiralAngle = 0;
    this.spiralTimer = 0;
  }

  update(dt, context) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.animTime += dt;
    if (this.defeated || !this.active) {
      super.update(dt, context);
      return;
    }
    if (super.update(dt, context)) {
      this._glideToward(this.arenaCenterX - this.w * 0.5, this.floorY - 156, 200, dt);
      return;
    }

    const { player, bullets, effects } = context;
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.5;
    const px = player.x + player.w * 0.5;
    this.contactHitboxes.length = 0;
    this.facing = px >= cx ? 1 : -1;

    if (this.smState === 'intro') {
      this.smTimer -= dt;
      if (this.smTimer <= 0) this.smState = 'choose';
      return;
    }

    if (this.smState === 'choose') {
      const order =
        this.phase === 1
          ? ['wing_dive', 'seraph_crosses', 'radiant_cross']
          : ['seraph_spiral', 'wing_dive', 'radiant_cross', 'seraph_crosses'];
      const pick = order[this.patternIndex % order.length];
      this.patternIndex += 1;
      this.subStep = 0;

      if (pick === 'wing_dive') {
        const goRight = px >= this.arenaCenterX;
        this.diveStartX = goRight ? this.arena.left + 26 : this.arena.right - this.w - 26;
        this.diveTargetX = goRight ? this.arena.right - this.w - 26 : this.arena.left + 26;
        this.smState = 'dive_telegraph';
        this.smTimer = 0.58;
        this.stateVisual = 'telegraph';
        bullets.spawnTelegraph({
          kind: 'line',
          x: this.diveStartX + this.w * 0.5,
          y: this.floorY - 128,
          x2: this.diveTargetX + this.w * 0.5,
          y2: this.floorY - 128,
          duration: 0.58,
          color: '#f5d487',
        });
      } else if (pick === 'seraph_crosses') {
        this.targetX = this.arenaCenterX - this.w * 0.5;
        this.targetY = this.floorY - 152;
        this.smState = 'crosses_fire';
        this.smTimer = 0.52;
        this.stateVisual = 'telegraph';
      } else if (pick === 'radiant_cross') {
        this.targetX = this.arenaCenterX - this.w * 0.5;
        this.targetY = this.floorY - 148;
        this.smState = 'radiant_prep';
        this.smTimer = 0.48;
        this.stateVisual = 'telegraph';
      } else {
        this.targetX = this.arenaCenterX - this.w * 0.5;
        this.targetY = this.floorY - 148;
        this.smState = 'spiral_prep';
        this.smTimer = 0.56;
        this.stateVisual = 'telegraph';
        bullets.spawnTelegraph({ kind: 'ring', x: this.arenaCenterX, y: this.floorY - 120, radius: 48, duration: 0.56, color: '#ff2a48' });
      }
      return;
    }

    if (this.smState === 'dive_telegraph') {
      this._glideToward(this.diveStartX, this.floorY - 160, 280, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        this.diveElapsed = 0;
        this.diveStartX = this.x;
        this.smState = 'dive_swoop';
        effects.audio.playDash();
      }
      return;
    }

    if (this.smState === 'dive_swoop') {
      this.stateVisual = 'attack';
      this.diveElapsed += dt;
      const dur = 0.58;
      const t = clamp(this.diveElapsed / dur, 0, 1);
      this.x = this.diveStartX + (this.diveTargetX - this.diveStartX) * t;
      this.y = this.floorY - 158 + Math.sin(t * Math.PI) * 58;
      this._clampToArena();

      // Drop downward golden spears & bones along the swoop arc
      if (Math.floor(t * 7) > this.subStep) {
        this.subStep = Math.floor(t * 7);
        bullets.spawnBullet({
          type: this.subStep % 2 === 0 ? 'spear' : 'bone',
          x: this.x + this.w * 0.5,
          y: this.y + this.h,
          angle: Math.PI * 0.5,
          speed: 90,
          accel: 185,
          maxSpeed: 265,
          visualRadius: 5.5,
          damage: 15,
          life: 2.8,
        });
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('bone', this.x + this.w * 0.5, this.y + this.h, 3);
        }
      }
      if (t >= 1) {
        this._enterVulnerable(1.05);
      }
      return;
    }

    if (this.smState === 'crosses_fire') {
      this._glideToward(this.targetX, this.targetY, 240, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        const count = this.phase === 2 ? 12 : 10;
        const off = this.subStep * (Math.PI / count);
        for (let k = 0; k < count; k++) {
          const a = (k / count) * Math.PI * 2 + off;
          bullets.spawnBullet({
            type: 'cross',
            x: cx,
            y: cy,
            angle: a,
            speed: this.phase === 2 ? 132 : 114,
            visualRadius: 6,
            damage: 15,
            life: 4.2,
          });
        }
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('cross', cx, cy, 8);
          effects.spawnGothicVfx('blood', cx, cy, 10);
        }
        this.subStep += 1;
        if (this.subStep < 3) {
          this.smTimer = 0.54;
        } else {
          this._enterVulnerable(1.1);
        }
      }
      return;
    }

    if (this.smState === 'radiant_prep') {
      this._glideToward(this.targetX, this.targetY, 250, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        const reach = 380;
        const angles = this.subStep === 0 ? [0, Math.PI * 0.5] : [Math.PI * 0.25, Math.PI * 0.75];
        for (const a of angles) {
          bullets.spawnBeam({
            x1: cx - Math.cos(a) * reach,
            y1: cy - Math.sin(a) * reach,
            x2: cx + Math.cos(a) * reach,
            y2: cy + Math.sin(a) * reach,
            visualWidth: 30,
            damage: 20,
            telegraphTime: 0.62,
            activeTime: 0.36,
          });
        }
        // Combine with low horizontal + flanking vertical pillars!
        if (this.subStep === 0) {
          bullets.spawnBeam({
            x1: this.arena.left,
            y1: this.floorY - 28,
            x2: this.arena.right,
            y2: this.floorY - 28,
            visualWidth: 26,
            damage: 20,
            telegraphTime: 0.66,
            activeTime: 0.34,
          });
        } else {
          for (const vx of [this.arena.left + 86, this.arena.right - 86]) {
            bullets.spawnBeam({
              x1: vx,
              y1: this.arena.top,
              x2: vx,
              y2: this.floorY,
              visualWidth: 26,
              damage: 20,
              telegraphTime: 0.64,
              activeTime: 0.34,
            });
          }
        }
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('shockring', cx, cy, 2, { color: '#e6bd67', maxRadius: 105 });
          effects.spawnGothicVfx('cross', cx, cy, 8);
        }
        this.subStep += 1;
        if (this.subStep < 2) {
          this.smTimer = 0.88;
        } else {
          this.smState = 'radiant_wait';
          this.smTimer = 0.82;
        }
      }
      return;
    }

    if (this.smState === 'radiant_wait') {
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      if (this.smTimer <= 0) this._enterVulnerable(1.05);
      return;
    }

    if (this.smState === 'spiral_prep') {
      this._glideToward(this.targetX, this.targetY, 250, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        this.smState = 'spiral_fire';
        this.smTimer = 2.6;
        this.spiralAngle = 0;
        this.spiralTimer = 0;
      }
      return;
    }

    if (this.smState === 'spiral_fire') {
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      this.spiralAngle += dt * 1.5;
      this.spiralTimer -= dt;
      if (this.spiralTimer <= 0) {
        this.spiralTimer = 0.22;
        for (let k = 0; k < 6; k++) {
          const a = this.spiralAngle + (k * Math.PI * 2) / 6;
          bullets.spawnBullet({
            type: k % 2 === 0 ? 'cross' : 'bone',
            x: cx,
            y: cy,
            angle: a,
            speed: 120,
            visualRadius: 5.5,
            damage: 15,
            life: 4.2,
          });
        }
      }
      if (this.smTimer <= 0) this._enterVulnerable(1.15);
      return;
    }

    if (this.smState === 'vulnerable') {
      this.stateVisual = 'vulnerable';
      this._glideToward(this.x, this.floorY - this.h - 4, 210, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) this.smState = 'choose';
    }
  }

  render(ctx, time) {
    if (this.defeated) {
      this.renderFloatingNumbers(ctx);
      return;
    }
    const cx = Math.round(this.x + this.w * 0.5);
    const cy = Math.round(this.y + this.h * 0.5);
    const flap = Math.sin(time * 7.5) * 6;
    const flash = this.hitFlashTimer > 0;

    this.renderStateHalo(ctx, cx, cy, 34, time);

    ctx.save();
    ctx.translate(cx, cy);

    // Six skeletal ivory wings (3 pairs!)
    ctx.fillStyle = flash ? '#ffffff' : '#d8cfc0';
    for (let pair = -1; pair <= 1; pair++) {
      const yOff = pair * 10;
      const span = pair === 0 ? 34 : 26;
      const f = flap * (pair === 0 ? 1 : 0.7);
      // Left wing
      ctx.beginPath();
      ctx.moveTo(-8, yOff);
      ctx.lineTo(-span, yOff - 10 + f);
      ctx.lineTo(-span + 8, yOff + 6 + f * 0.4);
      ctx.closePath();
      ctx.fill();
      // Right wing
      ctx.beginPath();
      ctx.moveTo(8, yOff);
      ctx.lineTo(span, yOff - 10 + f);
      ctx.lineTo(span - 8, yOff + 6 + f * 0.4);
      ctx.closePath();
      ctx.fill();
    }

    // Crimson seraph body & gilded spine cross
    ctx.fillStyle = flash ? '#ffffff' : '#8f1328';
    ctx.fillRect(-10, -18, 20, 38);
    ctx.fillStyle = '#e6bd67';
    ctx.fillRect(-2, -18, 4, 34);
    ctx.fillRect(-9, -8, 18, 3);

    // Golden skull-halo & glowing skull visage
    ctx.strokeStyle = '#f5d487';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -22, 13, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = flash ? '#ffffff' : '#f5efe4';
    ctx.fillRect(-6, -28, 12, 11);
    ctx.fillStyle = '#ff2a48';
    ctx.fillRect(-4, -24, 3, 2);
    ctx.fillRect(1, -24, 3, 2);

    ctx.restore();
    this.renderFloatingNumbers(ctx);
  }
}

export { ArenaBoss };
