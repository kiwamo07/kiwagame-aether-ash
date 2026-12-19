import { ArenaBoss } from './floorBossesA.js';
import { clamp } from '../core/physics.js';

/**
 * Floor 3B Boss: КАДИЛЬЩИК БЕЗДНЫ (Abyssal Censer)
 * Colossal floating bronze thurible-monk swinging 3 blazing crimson-gold censers.
 */
export class AbyssalCenser extends ArenaBoss {
  constructor(centerX, floorY, arena) {
    const w = 40;
    const h = 58;
    super(
      {
        id: 'abyssal-censer',
        name: 'КАДИЛЬЩИК БЕЗДНЫ',
        title: 'Хранитель Пламени • Этаж III',
        x: centerX - w * 0.5,
        y: floorY - 146,
        w,
        h,
        maxHp: 580,
        phaseThresholds: [0.52],
      },
      floorY,
      arena
    );
    this.pendulumPhase = 0;
    this.fireTimer = 0;
    this.sweepDir = 1;
  }

  update(dt, context) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.animTime += dt;
    if (this.defeated || !this.active) {
      super.update(dt, context);
      return;
    }
    if (super.update(dt, context)) {
      this._glideToward(this.arenaCenterX - this.w * 0.5, this.floorY - 150, 190, dt);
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
          ? ['pendulum_arc', 'incense_pillars', 'ember_waves']
          : ['incense_pillars', 'pendulum_arc', 'ember_waves'];
      const pick = order[this.patternIndex % order.length];
      this.patternIndex += 1;
      this.subStep = 0;

      if (pick === 'pendulum_arc') {
        this.targetX = this.arenaCenterX - this.w * 0.5;
        this.targetY = this.floorY - 160;
        this.smState = 'pendulum_prep';
        this.smTimer = 0.52;
        this.stateVisual = 'telegraph';
        bullets.spawnTelegraph({ kind: 'ring', x: this.arenaCenterX, y: this.floorY - 130, radius: 46, duration: 0.52, color: '#e6bd67' });
      } else if (pick === 'incense_pillars') {
        this.targetX = this.arenaCenterX - this.w * 0.5;
        this.targetY = this.floorY - 166;
        this.sweepDir = px >= this.arenaCenterX ? -1 : 1;
        this.smState = 'pillars_march';
        this.smTimer = 0.35;
        this.stateVisual = 'telegraph';
      } else {
        this.targetX = this.arenaCenterX - this.w * 0.5;
        this.targetY = this.floorY - this.h;
        this.smState = 'ember_prep';
        this.smTimer = 0.56;
        this.stateVisual = 'telegraph';
      }
      return;
    }

    if (this.smState === 'pendulum_prep') {
      this._glideToward(this.targetX, this.targetY, 240, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        this.smState = 'pendulum_fire';
        this.smTimer = this.phase === 2 ? 2.5 : 2.1;
        this.pendulumPhase = 0;
        this.fireTimer = 0;
      }
      return;
    }

    if (this.smState === 'pendulum_fire') {
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      this.pendulumPhase += dt * 3.1;
      this.fireTimer -= dt;
      if (this.fireTimer <= 0) {
        this.fireTimer = this.phase === 2 ? 0.22 : 0.27;
        const baseA = Math.PI * 0.5 + Math.sin(this.pendulumPhase) * 0.95;
        for (let k = -1; k <= 1; k++) {
          bullets.spawnBullet({
            type: k === 0 ? 'cross' : 'orb',
            x: cx,
            y: cy + 12,
            angle: baseA + k * 0.34,
            speed: this.phase === 2 ? 142 : 122,
            visualRadius: 5.5,
            damage: 15,
            life: 4.0,
          });
        }
        if (effects.spawnGothicVfx && Math.random() < 0.45) {
          effects.spawnGothicVfx('cross', cx, cy, 2);
          effects.spawnGothicVfx('blood', cx, cy, 4);
        }
      }
      if (this.smTimer <= 0) this._enterVulnerable(1.05);
      return;
    }

    if (this.smState === 'pillars_march') {
      this._glideToward(this.targetX, this.targetY, 240, dt);
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        const steps = this.phase === 2 ? 6 : 5;
        const arenaW = this.arena.right - this.arena.left - 80;
        const frac = this.subStep / Math.max(1, steps - 1);
        const bx =
          this.sweepDir === 1
            ? this.arena.left + 40 + frac * arenaW
            : this.arena.right - 40 - frac * arenaW;
        bullets.spawnBeam({
          x1: bx,
          y1: this.arena.top,
          x2: bx,
          y2: this.floorY,
          visualWidth: 30,
          damage: 20,
          telegraphTime: 0.6,
          activeTime: 0.32,
        });
        // Combine sweeping vertical beams with horizontal flame lasers on alternate beats!
        if (this.subStep % 2 === 1) {
          const hy = this.subStep === 1 ? this.floorY - 30 : this.floorY - 96;
          bullets.spawnBeam({
            x1: this.arena.left,
            y1: hy,
            x2: this.arena.right,
            y2: hy,
            visualWidth: 26,
            damage: 20,
            telegraphTime: 0.62,
            activeTime: 0.32,
          });
        }
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('cross', bx, this.floorY - 90, 3);
        }
        this.subStep += 1;
        if (this.subStep < steps) {
          this.smTimer = this.phase === 2 ? 0.34 : 0.4;
        } else {
          this.smState = 'pillars_wait';
          this.smTimer = 0.75;
        }
      }
      return;
    }

    if (this.smState === 'pillars_wait') {
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      if (this.smTimer <= 0) this._enterVulnerable(1.1);
      return;
    }

    if (this.smState === 'ember_prep') {
      this._glideToward(this.targetX, this.targetY, 240, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        for (const dir of [-1, 1]) {
          bullets.spawnBullet({
            type: 'wave',
            x: cx + dir * 16,
            y: this.floorY,
            vx: dir * (this.phase === 2 ? 225 : 195),
            vy: 0,
            visualW: 24,
            visualH: 15,
            damage: 16,
            life: 3.0,
          });
        }
        const count = this.phase === 2 ? 10 : 7;
        for (let k = 0; k < count; k++) {
          const a = -Math.PI * 0.9 + (k / (count - 1)) * Math.PI * 0.8;
          bullets.spawnBullet({
            type: k % 2 === 0 ? 'bone' : 'cross',
            x: cx,
            y: cy,
            angle: a,
            speed: 126,
            visualRadius: 5.5,
            damage: 15,
            life: 4.0,
          });
        }
        effects.shakeCamera(6.5, 0.25);
        effects.audio.playGateSlam();
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('blood', cx, this.floorY - 16, 18);
          effects.spawnGothicVfx('bone', cx, this.floorY - 12, 10);
          effects.spawnGothicVfx('shockring', cx, this.floorY - 12, 2, { color: '#c91d36', maxRadius: 96 });
        }
        this._enterVulnerable(1.05);
      }
      return;
    }

    if (this.smState === 'vulnerable') {
      this.stateVisual = 'vulnerable';
      this._glideToward(this.x, this.floorY - this.h, 210, dt);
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
    const bob = Math.sin(time * 3.4) * 3;
    const flash = this.hitFlashTimer > 0;

    this.renderStateHalo(ctx, cx, cy + bob, 33, time);

    ctx.save();
    ctx.translate(cx, cy + Math.round(bob));

    // 3 orbiting blazing iron censers
    for (let i = 0; i < 3; i++) {
      const a = time * (this.phase === 2 ? 2.8 : 1.9) + (i * Math.PI * 2) / 3;
      const ox = Math.round(Math.cos(a) * 32);
      const oy = Math.round(Math.sin(a) * 16);
      ctx.strokeStyle = '#6f5527';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(ox, oy);
      ctx.stroke();
      ctx.fillStyle = '#cca352';
      ctx.fillRect(ox - 4, oy - 4, 8, 8);
      ctx.fillStyle = '#ff2a48';
      ctx.fillRect(ox - 2, oy - 2, 4, 4);
    }

    // Colossal bronze-and-crimson thurible-monk body
    ctx.fillStyle = flash ? '#ffffff' : '#18111f';
    ctx.beginPath();
    ctx.moveTo(-15, 28);
    ctx.lineTo(-10, -22);
    ctx.lineTo(10, -22);
    ctx.lineTo(15, 28);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = flash ? '#ff3858' : '#7a1022';
    ctx.fillRect(-10, -18, 20, 32);
    ctx.fillStyle = '#e6bd67';
    ctx.fillRect(-3, -20, 6, 40);

    // Tall hooded censer helm with glowing crimson furnace grille
    ctx.fillStyle = flash ? '#ffffff' : '#9e7b38';
    ctx.fillRect(-8, -32, 16, 13);
    ctx.fillStyle = '#ff3858';
    ctx.fillRect(-5, -28, 10, 5);
    ctx.fillStyle = '#fff5e0';
    ctx.fillRect(-3, -27, 6, 2);

    ctx.restore();
    this.renderFloatingNumbers(ctx);
  }
}

/**
 * Floor 4A Boss: АЛЫЙ ПАЛАДИН (Crimson Paladin)
 * Relentless fallen cathedral knight wielding a gigantic crimson cross-greatsword.
 */
export class CrimsonPaladin extends ArenaBoss {
  constructor(centerX, floorY, arena) {
    const w = 36;
    const h = 58;
    super(
      {
        id: 'crimson-paladin',
        name: 'АЛЫЙ ПАЛАДИН',
        title: 'Падший Рыцарь Креста • Этаж IV',
        x: centerX - w * 0.5,
        y: floorY - h,
        w,
        h,
        maxHp: 640,
        phaseThresholds: [0.52],
      },
      floorY,
      arena
    );
    this.dashStartX = this.x;
    this.dashTargetX = this.x;
    this.dashElapsed = 0;
    this.leapStartX = this.x;
    this.leapTargetX = this.x;
    this.leapElapsed = 0;
    this.trailCount = 0;
  }

  update(dt, context) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.animTime += dt;
    if (this.defeated || !this.active) {
      super.update(dt, context);
      return;
    }
    if (super.update(dt, context)) {
      this._glideToward(this.arenaCenterX - this.w * 0.5, this.floorY - this.h, 200, dt);
      return;
    }

    const { player, bullets, effects } = context;
    const cx = this.x + this.w * 0.5;
    const px = player.x + player.w * 0.5;
    this.contactHitboxes.length = 0;
    if (this.smState !== 'dash_run') {
      this.facing = px >= cx ? 1 : -1;
    }

    if (this.smState === 'intro') {
      this.smTimer -= dt;
      if (this.smTimer <= 0) this.smState = 'choose';
      return;
    }

    if (this.smState === 'choose') {
      const order =
        this.phase === 1
          ? ['heretic_dash', 'altar_cleave', 'blade_walls']
          : ['heretic_dash', 'blade_walls', 'altar_cleave'];
      const pick = order[this.patternIndex % order.length];
      this.patternIndex += 1;
      this.subStep = 0;

      if (pick === 'heretic_dash') {
        const goRight = px >= this.arenaCenterX;
        this.dashStartX = goRight ? this.arena.left + 24 : this.arena.right - this.w - 24;
        this.dashTargetX = goRight ? this.arena.right - this.w - 24 : this.arena.left + 24;
        this.smState = 'dash_telegraph';
        this.smTimer = 0.56;
        this.stateVisual = 'telegraph';
        bullets.spawnTelegraph({
          kind: 'line',
          x: this.dashStartX + this.w * 0.5,
          y: this.floorY - 26,
          x2: this.dashTargetX + this.w * 0.5,
          y2: this.floorY - 26,
          duration: 0.56,
          color: '#ff2a48',
        });
      } else if (pick === 'altar_cleave') {
        const tx = clamp(px, this.arena.left + 52, this.arena.right - 52);
        this.leapTargetX = tx - this.w * 0.5;
        this.smState = 'cleave_telegraph';
        this.smTimer = 0.54;
        this.stateVisual = 'telegraph';
        bullets.spawnTelegraph({ kind: 'floor_zone', x: tx, y: this.floorY, w: 68, h: 100, duration: 0.54 });
      } else {
        this.smState = 'walls_fire';
        this.smTimer = 0.45;
        this.stateVisual = 'telegraph';
      }
      return;
    }

    if (this.smState === 'dash_telegraph') {
      this._glideToward(this.dashStartX, this.floorY - this.h, 300, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        this.dashStartX = this.x;
        this.dashElapsed = 0;
        this.trailCount = 0;
        this.facing = this.dashTargetX >= this.x ? 1 : -1;
        this.smState = 'dash_run';
        effects.audio.playDash();
      }
      return;
    }

    if (this.smState === 'dash_run') {
      this.stateVisual = 'attack';
      this.dashElapsed += dt;
      const t = clamp(this.dashElapsed / 0.36, 0, 1);
      this.x = this.dashStartX + (this.dashTargetX - this.dashStartX) * t;
      this.y = this.floorY - this.h;
      this._clampToArena();

      this.contactHitboxes.push({
        x: this.facing === 1 ? this.x + 6 : this.x - 24,
        y: this.y + 8,
        w: this.w + 18,
        h: this.h - 10,
        damage: 20,
      });

      // Leave telegraphed crimson pillar beams behind the blade dash!
      if (Math.floor(t * 4) > this.trailCount && t < 0.92) {
        this.trailCount = Math.floor(t * 4);
        bullets.spawnBeam({
          x1: this.x + this.w * 0.5,
          y1: this.arena.top,
          x2: this.x + this.w * 0.5,
          y2: this.floorY,
          visualWidth: 28,
          damage: 20,
          telegraphTime: 0.62,
          activeTime: 0.32,
        });
        if (this.trailCount === 2) {
          bullets.spawnBeam({
            x1: this.arena.left,
            y1: this.floorY - 30,
            x2: this.arena.right,
            y2: this.floorY - 30,
            visualWidth: 26,
            damage: 20,
            telegraphTime: 0.64,
            activeTime: 0.32,
          });
        }
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('blood', this.x + this.w * 0.5, this.floorY - 18, 6);
          effects.spawnGothicVfx('cross', this.x + this.w * 0.5, this.floorY - 24, 2);
        }
      }

      if (t >= 1) {
        this.subStep += 1;
        if (this.phase === 2 && this.subStep < 2) {
          // Chain reverse blade-dash in Phase 2!
          const tmp = this.dashStartX;
          this.dashStartX = this.x;
          this.dashTargetX = tmp;
          this.smState = 'dash_telegraph';
          this.smTimer = 0.52;
          bullets.spawnTelegraph({
            kind: 'line',
            x: this.x + this.w * 0.5,
            y: this.floorY - 26,
            x2: this.dashTargetX + this.w * 0.5,
            y2: this.floorY - 26,
            duration: 0.52,
            color: '#f5d487',
          });
        } else {
          this._enterVulnerable(0.95);
        }
      }
      return;
    }

    if (this.smState === 'cleave_telegraph') {
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        this.leapStartX = this.x;
        this.leapElapsed = 0;
        this.smState = 'cleave_air';
      }
      return;
    }

    if (this.smState === 'cleave_air') {
      this.stateVisual = 'attack';
      this.leapElapsed += dt;
      const t = clamp(this.leapElapsed / 0.42, 0, 1);
      this.x = this.leapStartX + (this.leapTargetX - this.leapStartX) * t;
      this.y = this.floorY - this.h - Math.sin(t * Math.PI) * 140;
      this._clampToArena();

      if (t > 0.72) {
        this.contactHitboxes.push({ x: this.x - 8, y: this.y + 8, w: this.w + 16, h: this.h - 8, damage: 22 });
      }
      if (t >= 1) {
        this.y = this.floorY - this.h;
        const lcx = this.x + this.w * 0.5;
        effects.shakeCamera(8.0, 0.3);
        effects.audio.playGateSlam();
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('blood', lcx, this.floorY - 12, 24);
          effects.spawnGothicVfx('bone', lcx, this.floorY - 10, 14);
          effects.spawnGothicVfx('cross', lcx, this.floorY - 24, 8);
          effects.spawnGothicVfx('shockring', lcx, this.floorY - 8, 2, { color: '#ff2a48', maxRadius: 105 });
        }
        if (effects.triggerScreenFlash) effects.triggerScreenFlash('#c91d36', 0.2);

        for (const dir of [-1, 1]) {
          bullets.spawnBullet({ type: 'wave', x: lcx + dir * 16, y: this.floorY, vx: dir * 235, vy: 0, visualW: 26, visualH: 16, damage: 16, life: 3.0 });
        }
        const fan = this.phase === 2 ? 7 : 5;
        for (let k = 0; k < fan; k++) {
          const a = -Math.PI * 0.88 + (k / (fan - 1)) * Math.PI * 0.76;
          bullets.spawnBullet({ type: k % 2 === 0 ? 'cross' : 'bone', x: lcx, y: this.floorY - 20, angle: a, speed: 138, visualRadius: 5.5, damage: 15, life: 3.8 });
        }
        this._enterVulnerable(0.95);
      }
      return;
    }

    if (this.smState === 'walls_fire') {
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        const fromLeft = this.subStep % 2 === 0;
        const heights = [this.floorY - 16, this.floorY - 76, this.floorY - 134];
        for (let i = 0; i < heights.length; i++) {
          bullets.spawnBullet({
            type: 'spear',
            x: fromLeft ? this.arena.left + 8 : this.arena.right - 8,
            y: heights[i],
            angle: fromLeft ? 0 : Math.PI,
            speed: 95,
            accel: 265,
            maxSpeed: 320,
            visualRadius: 5.5,
            damage: 15,
            life: 3.4,
          });
        }
        if (this.phase === 2) {
          bullets.spawnBullet({
            type: 'homing',
            x: cx,
            y: this.y + 14,
            angle: Math.atan2(player.y - this.y, px - cx),
            speed: 122,
            visualRadius: 6,
            damage: 15,
            homingDuration: 0.75,
            turnRate: 2.0,
            life: 4.0,
          });
        }
        this.subStep += 1;
        if (this.subStep < 3) {
          this.smTimer = 0.62;
        } else {
          this._enterVulnerable(1.0);
        }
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

    this.renderStateHalo(ctx, cx, cy, 32, time);

    ctx.save();
    ctx.translate(cx, bottomY);
    ctx.scale(this.facing, 1);

    // Tattered crimson war-cape
    const wave = Math.sin(time * 8) * 4;
    ctx.fillStyle = '#8a1224';
    ctx.beginPath();
    ctx.moveTo(-6, -44);
    ctx.lineTo(-22 - wave, -4);
    ctx.lineTo(-8, -6);
    ctx.closePath();
    ctx.fill();

    // Heavy obsidian-gold knight plate armor
    ctx.fillStyle = flash ? '#ffffff' : '#1b1726';
    ctx.fillRect(-12, -44, 24, 44);
    ctx.fillStyle = flash ? '#ff3858' : '#b81430';
    ctx.fillRect(-10, -42, 20, 22);
    // Gold breastplate cross
    ctx.fillStyle = '#f5d487';
    ctx.fillRect(-2, -40, 4, 20);
    ctx.fillRect(-8, -33, 16, 3);

    // Great crowned paladin helm
    ctx.fillStyle = flash ? '#ffffff' : '#d8cfc0';
    ctx.fillRect(-7, -58, 14, 15);
    ctx.fillStyle = '#cca352';
    ctx.fillRect(-9, -62, 18, 4);
    ctx.fillStyle = '#ff2a48';
    ctx.fillRect(-4, -52, 10, 3);

    // Massive Crimson Cross-Greatsword
    const isDash = this.smState === 'dash_run';
    ctx.save();
    ctx.translate(10, -24);
    ctx.rotate(isDash ? 1.45 : -0.35 + Math.sin(time * 3) * 0.06);
    ctx.fillStyle = '#cca352';
    ctx.fillRect(-8, -2, 16, 4); // crossguard
    ctx.fillStyle = flash ? '#ffffff' : '#f0e9dc';
    ctx.fillRect(-2, -44, 5, 44);
    ctx.fillStyle = '#c91d36';
    ctx.fillRect(-1, -40, 3, 36);
    ctx.restore();

    ctx.restore();
    this.renderFloatingNumbers(ctx);
  }
}

/**
 * Floor 4B Boss: ЛИЧ ВИТРАЖЕЙ (Stained-Glass Lich)
 * Levitating gothic arch-sorcerer crowned with shattered cathedral glass prisms & crosses.
 */
export class StainedGlassLich extends ArenaBoss {
  constructor(centerX, floorY, arena) {
    const w = 38;
    const h = 56;
    super(
      {
        id: 'stained-glass-lich',
        name: 'ЛИЧ ВИТРАЖЕЙ',
        title: 'Владыка Осколков • Этаж IV',
        x: centerX - w * 0.5,
        y: floorY - 152,
        w,
        h,
        maxHp: 630,
        phaseThresholds: [0.52],
      },
      floorY,
      arena
    );
    this.prismPoints = [];
  }

  update(dt, context) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.animTime += dt;
    if (this.defeated || !this.active) {
      super.update(dt, context);
      return;
    }
    if (super.update(dt, context)) {
      this._glideToward(this.arenaCenterX - this.w * 0.5, this.floorY - 152, 200, dt);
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
          ? ['prism_burst', 'crimson_rain', 'bone_orbit']
          : ['prism_burst', 'shatter_cross', 'crimson_rain', 'bone_orbit'];
      const pick = order[this.patternIndex % order.length];
      this.patternIndex += 1;
      this.subStep = 0;

      if (pick === 'prism_burst') {
        this.targetX = this.arenaCenterX - this.w * 0.5;
        this.targetY = this.floorY - 156;
        this.prismPoints = [
          { x: this.arena.left + 120, y: this.floorY - 140 },
          { x: this.arenaCenterX, y: this.floorY - 172 },
          { x: this.arena.right - 120, y: this.floorY - 140 },
        ];
        for (const pt of this.prismPoints) {
          bullets.spawnTelegraph({ kind: 'ring', x: pt.x, y: pt.y, radius: 34, duration: 0.65, color: '#e6bd67' });
        }
        this.smState = 'prism_detonate';
        this.smTimer = 0.65;
        this.stateVisual = 'telegraph';
      } else if (pick === 'crimson_rain') {
        this.targetX = this.arenaCenterX - this.w * 0.5;
        this.targetY = this.floorY - 170;
        this.smState = 'rain_wave';
        this.smTimer = 0.1;
        this.stateVisual = 'telegraph';
      } else if (pick === 'shatter_cross') {
        this.targetX = this.arenaCenterX - this.w * 0.5;
        this.targetY = this.floorY - 150;
        this.smState = 'cross_fire';
        this.smTimer = 0.48;
        this.stateVisual = 'telegraph';
      } else {
        this.targetX = (px > this.arenaCenterX ? this.arena.left + 100 : this.arena.right - 140);
        this.targetY = this.floorY - 134;
        this.smState = 'bone_volley';
        this.smTimer = 0.46;
        this.stateVisual = 'telegraph';
      }
      return;
    }

    if (this.smState === 'prism_detonate') {
      this._glideToward(this.targetX, this.targetY, 240, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        const spokes = this.phase === 2 ? 8 : 6;
        for (let p = 0; p < this.prismPoints.length; p++) {
          const pt = this.prismPoints[p];
          for (let k = 0; k < spokes; k++) {
            const a = (k / spokes) * Math.PI * 2 + p * 0.35;
            bullets.spawnBullet({
              type: k % 2 === 0 ? 'cross' : 'spear',
              x: pt.x,
              y: pt.y,
              angle: a,
              speed: 122,
              visualRadius: 5.4,
              damage: 15,
              life: 3.8,
            });
          }
          if (effects.spawnGothicVfx) {
            effects.spawnGothicVfx('cross', pt.x, pt.y, 4);
            effects.spawnGothicVfx('shockring', pt.x, pt.y, 1, { color: '#e6bd67', maxRadius: 68 });
          }
        }
        effects.shakeCamera(4.8, 0.18);
        this._enterVulnerable(1.05);
      }
      return;
    }

    if (this.smState === 'rain_wave') {
      this._glideToward(this.targetX, this.targetY, 240, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        // Combined wide Vertical + Horizontal crimson laser grid (NO safe_zone markers!)
        const lanes = 6;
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
              telegraphTime: 0.62,
              activeTime: 0.34,
            });
          }
        }
        const hy = this.subStep % 2 === 0 ? this.floorY - 32 : this.floorY - 96;
        bullets.spawnBeam({
          x1: this.arena.left,
          y1: hy,
          x2: this.arena.right,
          y2: hy,
          visualWidth: 28,
          damage: 20,
          telegraphTime: 0.66,
          activeTime: 0.34,
        });
        this.subStep += 1;
        if (this.subStep < (this.phase === 2 ? 3 : 2)) {
          this.smTimer = 0.86;
        } else {
          this.smState = 'rain_wait';
          this.smTimer = 0.8;
        }
      }
      return;
    }

    if (this.smState === 'rain_wait') {
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      if (this.smTimer <= 0) this._enterVulnerable(1.05);
      return;
    }

    if (this.smState === 'cross_fire') {
      this._glideToward(this.targetX, this.targetY, 250, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        const reach = 380;
        for (const a of [Math.PI * 0.22, Math.PI * 0.78]) {
          bullets.spawnBeam({
            x1: cx - Math.cos(a) * reach,
            y1: cy - Math.sin(a) * reach,
            x2: cx + Math.cos(a) * reach,
            y2: cy + Math.sin(a) * reach,
            visualWidth: 28,
            damage: 20,
            telegraphTime: 0.62,
            activeTime: 0.36,
          });
        }
        bullets.spawnBeam({
          x1: this.arena.left,
          y1: this.floorY - 30,
          x2: this.arena.right,
          y2: this.floorY - 30,
          visualWidth: 26,
          damage: 20,
          telegraphTime: 0.66,
          activeTime: 0.34,
        });
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2;
          bullets.spawnBullet({ type: 'bone', x: cx, y: cy, angle: a, speed: 126, visualRadius: 5.5, damage: 15, life: 4.0 });
        }
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('shockring', cx, cy, 2, { color: '#ff2a48', maxRadius: 100 });
          effects.spawnGothicVfx('cross', cx, cy, 8);
        }
        this._enterVulnerable(1.05);
      }
      return;
    }

    if (this.smState === 'bone_volley') {
      this._glideToward(this.targetX, this.targetY, 240, dt);
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        const aim = Math.atan2(py - cy, px - cx);
        for (let k = -2; k <= 2; k++) {
          bullets.spawnBullet({
            type: k === 0 ? 'homing' : 'bone',
            x: cx,
            y: cy,
            angle: aim + k * 0.26,
            speed: k === 0 ? 118 : 148,
            visualRadius: 5.5,
            damage: 15,
            homingDuration: 0.75,
            turnRate: 1.9,
            life: 4.2,
          });
        }
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('bone', cx, cy, 8);
          effects.spawnGothicVfx('blood', cx, cy, 8);
        }
        this.subStep += 1;
        if (this.subStep < 3) {
          this.smTimer = 0.5;
        } else {
          this._enterVulnerable(1.05);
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
    const bob = Math.sin(time * 4.0) * 4;
    const flash = this.hitFlashTimer > 0;

    this.renderStateHalo(ctx, cx, cy + bob, 32, time);

    ctx.save();
    ctx.translate(cx, cy + Math.round(bob));

    // Rotating ring of shattered stained-glass prisms behind the Lich
    for (let i = 0; i < 6; i++) {
      const a = time * 1.6 + (i * Math.PI) / 3;
      const px = Math.round(Math.cos(a) * 28);
      const py = Math.round(Math.sin(a) * 22);
      ctx.fillStyle = i % 2 === 0 ? '#c91d36' : '#e6bd67';
      ctx.beginPath();
      ctx.moveTo(px, py - 6);
      ctx.lineTo(px + 4, py);
      ctx.lineTo(px, py + 6);
      ctx.lineTo(px - 4, py);
      ctx.closePath();
      ctx.fill();
    }

    // Floating ragged crimson-indigo lich vestments
    ctx.fillStyle = flash ? '#ffffff' : '#130e21';
    ctx.beginPath();
    ctx.moveTo(-14, 26);
    ctx.lineTo(-9, -20);
    ctx.lineTo(9, -20);
    ctx.lineTo(14, 26);
    ctx.lineTo(0, 18);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#9c162b';
    ctx.fillRect(-8, -16, 16, 26);
    ctx.fillStyle = '#f5d487';
    ctx.fillRect(-2, -16, 4, 26);

    // Skeletal lich skull & fractured prism crown
    ctx.fillStyle = flash ? '#ffffff' : '#f0e9dc';
    ctx.fillRect(-6, -30, 12, 12);
    ctx.fillStyle = '#e6bd67';
    ctx.beginPath();
    ctx.moveTo(-10, -30);
    ctx.lineTo(-6, -40);
    ctx.lineTo(0, -34);
    ctx.lineTo(6, -40);
    ctx.lineTo(10, -30);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ff2a48';
    ctx.fillRect(-4, -26, 3, 3);
    ctx.fillRect(1, -26, 3, 3);

    ctx.restore();
    this.renderFloatingNumbers(ctx);
  }
}
