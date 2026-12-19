import { BaseBoss } from './baseBoss.js';
import { clamp } from '../core/physics.js';
import { drawAdditiveGlow } from '../core/gfx.js';

/**
 * TRUE FINAL BOSS (Hell Phase): АПОФЕОЗ БЕЗДНЫ (Hell Skeleton Demon)
 *
 * Colossal skeletal demon covered in dozens of tracking bloodshot eyes and pouring blood.
 * Features:
 * - Brand-new full HP bar (960 HP, 2 phases at 50% HP)
 * - Continuous erupting hellfire jets from the ground (`fireJets`)
 * - Summoned giant skeletal bone hands clawing up from hell & walls (`boneHands`)
 * - Combined wide vertical + horizontal laser grids (NO safe zones)
 * - 3x-4x denser bullet-hell storms (crosses, bones, spears, blood orbs, homing eyes)
 */
export class HellSkeletonDemon extends BaseBoss {
  /**
   * @param {number} centerX
   * @param {number} floorY
   * @param {{left:number, right:number, top:number, bottom:number}} arena
   */
  constructor(centerX, floorY, arena) {
    const w = 84;
    const h = 110;
    super({
      id: 'hell-skeleton-demon',
      name: 'АПОФЕОЗ БЕЗДНЫ',
      title: 'Демон-Скелет Преисподней • Истинный Финал',
      x: centerX - w * 0.5,
      y: floorY - 178,
      w,
      h,
      maxHp: 960,
      phaseThresholds: [0.5],
    });

    this.isHellBoss = true;
    this.floorY = floorY;
    this.arena = arena;
    this.arenaCenterX = (arena.left + arena.right) * 0.5;
    this.animTime = 0;

    this.targetX = this.x;
    this.targetY = floorY - 178;
    this.playerLookX = centerX - 120;
    this.playerLookY = floorY - 30;
    this.jawOpen = 0;

    // State machine
    this.smState = 'idle';
    this.smTimer = 0;
    this.patternIndex = 0;
    this.subStep = 0;
    this.stormAngle = 0;
    this.stormFireTimer = 0;
    this._bloodDripTimer = 0;

    // Active hellfire ground geysers: { x, w, maxH, phase:'telegraph'|'active'|'fade', timer, telegraphDur, activeDur, fadeDur }
    this.fireJets = [];
    this.geyserCooldown = 1.6;

    // Summoned giant skeletal bone hands: { kind:'floor'|'wall', x, y, dir, w, h, phase:'telegraph'|'erupt'|'hold'|'retract', timer, progress }
    this.boneHands = [];

    // Eye positions relative to boss center for creepy multi-eye tracking
    this.bodyEyes = [
      { ox: -13, oy: -28, r: 5.2 }, // main left socket
      { ox: 13, oy: -28, r: 5.2 },  // main right socket
      { ox: 0, oy: -40, r: 4.4 },   // third forehead eye
      { ox: -22, oy: -38, r: 3.2 },
      { ox: 22, oy: -38, r: 3.2 },
      { ox: -9, oy: -48, r: 2.8 },
      { ox: 9, oy: -48, r: 2.8 },
      { ox: -24, oy: -20, r: 3.0 },
      { ox: 24, oy: -20, r: 3.0 },
      { ox: -16, oy: 6, r: 3.6 },   // ribcage eyes!
      { ox: 16, oy: 6, r: 3.6 },
      { ox: 0, oy: 14, r: 4.2 },    // sternum eye
      { ox: -12, oy: 24, r: 3.0 },
      { ox: 12, oy: 24, r: 3.0 },
    ];
  }

  reset() {
    super.reset();
    this.animTime = 0;
    this.targetX = this.spawnX;
    this.targetY = this.floorY - 178;
    this.smState = 'idle';
    this.smTimer = 0;
    this.patternIndex = 0;
    this.subStep = 0;
    this.jawOpen = 0;
    this.fireJets.length = 0;
    this.boneHands.length = 0;
    this.geyserCooldown = 1.6;
  }

  activate() {
    super.activate();
    this.smState = 'intro';
    this.smTimer = 0.95;
    this.stateVisual = 'idle';
  }

  onHit(_amount, hitInfo, effects) {
    const isHeavy = hitInfo && hitInfo.step === 2;
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.48;
    effects.shakeCamera(isHeavy ? 4.4 : 2.5, isHeavy ? 0.13 : 0.08);
    effects.triggerHitstop(isHeavy ? 0.042 : 0.024);
    effects.spawnBurst(cx, cy, isHeavy ? 14 : 8, '#ff2a48', 135);
    effects.spawnBurst(cx, cy, isHeavy ? 10 : 5, '#f0e9dc', 110);
    effects.audio.playHit(isHeavy);
  }

  onPhaseChange(_newPhase, effects) {
    this.smState = 'phase_transition';
    this.smTimer = 0;
    this.subStep = 0;
    this.fireJets.length = 0;
    this.boneHands.length = 0;
    this.targetX = this.arenaCenterX - this.w * 0.5;
    this.targetY = this.floorY - 176;
    if (effects.audio && effects.audio.playHellDrag) {
      effects.audio.playHellDrag();
    } else if (effects.audio && effects.audio.playPhaseRoar) {
      effects.audio.playPhaseRoar();
    }
  }

  onPhaseTransitionComplete(_newPhase, _context) {
    this.patternIndex = 0;
    this.smState = 'choose';
    this.smTimer = 0.2;
    this.stateVisual = 'idle';
  }

  onDefeated(effects) {
    this.smState = 'defeated';
    this.fireJets.length = 0;
    this.boneHands.length = 0;
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.5;
    effects.shakeCamera(12.0, 0.75);
    effects.triggerHitstop(0.18);
    effects.spawnBurst(cx, cy, 42, '#ff3858', 210);
    effects.spawnBurst(cx, cy, 36, '#f5d487', 190);
    effects.spawnBurst(cx, cy, 32, '#f5efe4', 175);
    if (effects.spawnGothicVfx) {
      effects.spawnGothicVfx('blood', cx, cy, 45);
      effects.spawnGothicVfx('bone', cx, cy, 32);
      effects.spawnGothicVfx('cross', cx, cy, 18);
      effects.spawnGothicVfx('shockring', cx, cy, 3, { color: '#ff3858', maxRadius: 175 });
    }
    if (effects.triggerScreenFlash) {
      effects.triggerScreenFlash('#fff3cf', 0.52);
    }
    effects.audio.playVictory();
  }

  _clampToArena() {
    this.x = clamp(this.x, this.arena.left + 8, this.arena.right - this.w - 8);
    this.y = clamp(this.y, this.arena.top + 6, this.floorY - this.h);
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

  _spawnFireJet(x, maxH = 148, telegraphDur = 0.72) {
    if (this.fireJets.length >= 10) return;
    this.fireJets.push({
      x: clamp(x, this.arena.left + 26, this.arena.right - 26),
      w: 28,
      maxH,
      phase: 'telegraph',
      timer: 0,
      telegraphDur,
      activeDur: 0.55,
      fadeDur: 0.24,
    });
  }

  _spawnBoneHand(kind, x, y, dir = 1) {
    if (this.boneHands.length >= 10) return;
    this.boneHands.push({
      kind, // 'floor' | 'wall'
      x,
      y,
      dir,
      w: kind === 'floor' ? 32 : 118,
      h: kind === 'floor' ? 98 : 30,
      phase: 'telegraph',
      timer: 0,
      telegraphDur: 0.62,
      eruptDur: 0.16,
      holdDur: 0.44,
      retractDur: 0.28,
      progress: 0,
    });
  }

  _updateHazards(dt, effects) {
    // 1. Ambient periodic ground fire geysers across the Hell Arena!
    this.geyserCooldown -= dt;
    if (this.geyserCooldown <= 0) {
      this.geyserCooldown = this.phase >= 2 ? 1.85 : 2.5;
      const count = this.phase >= 2 ? 3 : 2;
      const arenaW = this.arena.right - this.arena.left - 80;
      for (let i = 0; i < count; i++) {
        const gx = this.arena.left + 40 + ((i + 0.3 + Math.random() * 0.4) / count) * arenaW;
        this._spawnFireJet(gx, 130 + Math.random() * 44, 0.74);
      }
    }

    // 2. Tick fire jets & push active hitboxes
    for (let i = this.fireJets.length - 1; i >= 0; i--) {
      const jet = this.fireJets[i];
      jet.timer += dt;
      if (jet.phase === 'telegraph') {
        if (jet.timer >= jet.telegraphDur) {
          jet.timer = 0;
          jet.phase = 'active';
          effects.shakeCamera(3.2, 0.14);
          if (effects.audio && effects.audio.playFireJet) {
            effects.audio.playFireJet();
          }
          effects.spawnBurst(jet.x, this.floorY - 6, 10, '#ff7a28', 140);
        }
      } else if (jet.phase === 'active') {
        const hitW = jet.w * 0.72;
        this.contactHitboxes.push({
          x: jet.x - hitW * 0.5,
          y: this.floorY - jet.maxH * 0.9,
          w: hitW,
          h: jet.maxH * 0.9,
          damage: 18,
        });
        if (jet.timer >= jet.activeDur) {
          jet.timer = 0;
          jet.phase = 'fade';
        }
      } else if (jet.phase === 'fade') {
        if (jet.timer >= jet.fadeDur) {
          this.fireJets.splice(i, 1);
        }
      }
    }

    // 3. Tick summoned giant skeletal bone hands & push active hitboxes
    for (let i = this.boneHands.length - 1; i >= 0; i--) {
      const h = this.boneHands[i];
      h.timer += dt;
      if (h.phase === 'telegraph') {
        h.progress = 0;
        if (h.timer >= h.telegraphDur) {
          h.timer = 0;
          h.phase = 'erupt';
          effects.shakeCamera(3.8, 0.14);
          effects.audio.playGateSlam();
          if (effects.spawnGothicVfx) {
            effects.spawnGothicVfx('bone', h.x, h.y, 7);
            effects.spawnGothicVfx('blood', h.x, h.y, 9);
          }
        }
      } else if (h.phase === 'erupt') {
        h.progress = clamp(h.timer / h.eruptDur, 0, 1);
        this._pushBoneHandHitbox(h);
        if (h.timer >= h.eruptDur) {
          h.timer = 0;
          h.progress = 1;
          h.phase = 'hold';
        }
      } else if (h.phase === 'hold') {
        h.progress = 1;
        this._pushBoneHandHitbox(h);
        if (h.timer >= h.holdDur) {
          h.timer = 0;
          h.phase = 'retract';
        }
      } else if (h.phase === 'retract') {
        h.progress = clamp(1 - h.timer / h.retractDur, 0, 1);
        if (h.timer >= h.retractDur) {
          this.boneHands.splice(i, 1);
        }
      }
    }
  }

  _pushBoneHandHitbox(h) {
    if (h.progress < 0.3) return;
    if (h.kind === 'floor') {
      const curH = h.h * h.progress;
      this.contactHitboxes.push({
        x: h.x - h.w * 0.38,
        y: this.floorY - curH + 6,
        w: h.w * 0.76,
        h: curH - 6,
        damage: 20,
      });
    } else {
      const curW = h.w * h.progress;
      this.contactHitboxes.push({
        x: h.dir === 1 ? h.x : h.x - curW,
        y: h.y - h.h * 0.36,
        w: curW,
        h: h.h * 0.72,
        damage: 20,
      });
    }
  }

  update(dt, context) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.animTime += dt;

    if (this.defeated) {
      super.update(dt, context);
      return;
    }

    if (super.update(dt, context)) {
      this.jawOpen = 1;
      this._glideToward(this.targetX, this.targetY, 180, dt);
      return;
    }

    if (!this.active) return;

    const { player, bullets, effects } = context;
    const cx = this.x + this.w * 0.5;
    const cy = this.y + this.h * 0.48;
    this.playerLookX = player.x + player.w * 0.5;
    this.playerLookY = player.y + player.h * 0.5;
    this.contactHitboxes.length = 0;

    // Continuous visceral blood dripping from the Demon-Skeleton!
    this._bloodDripTimer -= dt;
    if (this._bloodDripTimer <= 0) {
      this._bloodDripTimer = this.phase >= 2 ? 0.14 : 0.22;
      if (effects.spawnGothicVfx) {
        effects.spawnGothicVfx('blood', cx + (Math.random() - 0.5) * 44, this.y + this.h - 14, 2);
      }
    }

    // Update floor fire geysers & summoned bone hands
    this._updateHazards(dt, effects);

    // Smooth jaw animation (opens wide during roars & bullet storms!)
    const wantJaw =
      this.smState === 'storm_fire' || this.smState === 'eyes_fire' || this.smState === 'grid_fire'
        ? 1
        : 0.18 + Math.sin(this.animTime * 3.5) * 0.12;
    this.jawOpen += (wantJaw - this.jawOpen) * Math.min(1, dt * 8);

    // --- 1. Intro Roar ---
    if (this.smState === 'intro') {
      this.stateVisual = 'idle';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        this.smState = 'choose';
      }
      return;
    }

    // --- 2. Choose next brutal Hell pattern ---
    if (this.smState === 'choose') {
      const order =
        this.phase === 1
          ? ['hell_storm', 'bone_hands', 'hell_grid', 'eye_barrage']
          : ['bone_hands', 'hell_storm', 'hell_grid', 'eye_barrage'];
      const pick = order[this.patternIndex % order.length];
      this.patternIndex += 1;
      this.subStep = 0;

      if (pick === 'hell_storm') {
        this.targetX = this.arenaCenterX - this.w * 0.5;
        this.targetY = this.floorY - 178;
        this.smState = 'storm_prep';
        this.smTimer = 0.52;
        this.stateVisual = 'telegraph';
        bullets.spawnTelegraph({ kind: 'ring', x: this.arenaCenterX, y: this.floorY - 124, radius: 60, duration: 0.52, color: '#ff2a48' });
      } else if (pick === 'bone_hands') {
        this.targetX = this.arenaCenterX - this.w * 0.5;
        this.targetY = this.floorY - 170;
        this.smState = 'hands_summon';
        this.smTimer = 0.25;
        this.stateVisual = 'telegraph';
      } else if (pick === 'hell_grid') {
        this.targetX = this.arenaCenterX - this.w * 0.5;
        this.targetY = this.floorY - 182;
        this.smState = 'grid_fire';
        this.smTimer = 0.2;
        this.stateVisual = 'telegraph';
      } else {
        this.targetX =
          (this.playerLookX > this.arenaCenterX ? this.arena.left + 84 : this.arena.right - this.w - 84);
        this.targetY = this.floorY - 156;
        this.smState = 'eyes_fire';
        this.smTimer = 0.45;
        this.stateVisual = 'telegraph';
      }
      return;
    }

    // --- Pattern 1: Буря Крови и Костей (MASSIVE dense bullet storm!) ---
    if (this.smState === 'storm_prep') {
      this._glideToward(this.targetX, this.targetY, 240, dt);
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        this.smState = 'storm_fire';
        this.smTimer = this.phase >= 2 ? 3.2 : 2.7;
        this.stormAngle = 0;
        this.stormFireTimer = 0;
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('shockring', cx, cy, 2, { color: '#ff2a48', maxRadius: 140 });
        }
      }
      return;
    }

    if (this.smState === 'storm_fire') {
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      this.stormAngle += dt * (this.phase >= 2 ? 1.9 : 1.55);
      this.stormFireTimer -= dt;

      if (this.stormFireTimer <= 0) {
        this.stormFireTimer = this.phase >= 2 ? 0.13 : 0.16;
        // 6-arm crimson cross spiral + 4-arm counter-rotating bone/spear spiral + fast blood orbs!
        const crossArms = this.phase >= 2 ? 7 : 6;
        for (let k = 0; k < crossArms; k++) {
          const a = this.stormAngle + (k * Math.PI * 2) / crossArms;
          bullets.spawnBullet({
            type: k % 2 === 0 ? 'cross' : 'orb',
            x: cx,
            y: cy,
            angle: a,
            speed: this.phase >= 2 ? 148 : 132,
            visualRadius: 5.2,
            damage: 15,
            life: 4.5,
            colorOuter: '#ff2a48',
          });
        }
        const boneArms = this.phase >= 2 ? 5 : 4;
        for (let k = 0; k < boneArms; k++) {
          const a = -this.stormAngle * 1.25 + (k * Math.PI * 2) / boneArms;
          bullets.spawnBullet({
            type: k % 2 === 0 ? 'bone' : 'spear',
            x: cx,
            y: cy + 10,
            angle: a,
            speed: 112,
            accel: 65,
            maxSpeed: 240,
            visualRadius: 5,
            damage: 15,
            life: 4.0,
            colorOuter: '#e6bd67',
          });
        }
        if (effects.spawnGothicVfx && Math.random() < 0.6) {
          effects.spawnGothicVfx('blood', cx, cy, 4);
          effects.spawnGothicVfx('cross', cx, cy, 2);
        }
      }

      if (this.smTimer <= 0) {
        this._enterVulnerable(0.95);
      }
      return;
    }

    // --- Pattern 2: Костяные Руки Бездны (Summons Giant Skeletal Hands + Bone Rain!) ---
    if (this.smState === 'hands_summon') {
      this._glideToward(this.targetX, this.targetY, 240, dt);
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        const handCount = this.phase >= 2 ? 5 : 4;
        const arenaW = this.arena.right - this.arena.left - 70;
        for (let i = 0; i < handCount; i++) {
          const hx =
            i === 0
              ? clamp(this.playerLookX, this.arena.left + 44, this.arena.right - 44)
              : this.arena.left + 35 + ((i - 0.5) / (handCount - 1)) * arenaW;
          this._spawnBoneHand('floor', hx, this.floorY, 1);
        }
        // In Phase 2, ALSO summon giant wall-hands grabbing from left & right walls!
        if (this.phase >= 2) {
          this._spawnBoneHand('wall', this.arena.left, this.floorY - 68, 1);
          this._spawnBoneHand('wall', this.arena.right, this.floorY - 126, -1);
        }

        // Dense burst of 18 spinning bones & crosses raining outward!
        const burstCount = this.phase >= 2 ? 20 : 16;
        for (let k = 0; k < burstCount; k++) {
          const a = (k / burstCount) * Math.PI * 2 + this.subStep * 0.25;
          bullets.spawnBullet({
            type: k % 3 === 0 ? 'cross' : 'bone',
            x: cx,
            y: cy,
            angle: a,
            speed: 126 + (k % 2) * 32,
            visualRadius: 5.5,
            damage: 15,
            life: 4.2,
          });
        }

        this.subStep += 1;
        if (this.subStep < 2) {
          this.smTimer = 0.92;
        } else {
          this.smState = 'hands_wait';
          this.smTimer = 0.72;
        }
      }
      return;
    }

    if (this.smState === 'hands_wait') {
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      if (this.smTimer <= 0) this._enterVulnerable(0.95);
      return;
    }

    // --- Pattern 3: Адская Решётка Лучей (Huge Combined Vertical + Horizontal Lasers, NO Safe Zones!) ---
    if (this.smState === 'grid_fire') {
      this._glideToward(this.targetX, this.targetY, 250, dt);
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        const lanes = 6;
        const arenaW = this.arena.right - this.arena.left;
        const lw = arenaW / lanes;
        const parity = this.subStep % 2;

        for (let i = 0; i < lanes; i++) {
          if (i % 2 === parity) {
            const vx = this.arena.left + (i + 0.5) * lw;
            bullets.spawnBeam({
              x1: vx,
              y1: this.arena.top,
              x2: vx,
              y2: this.floorY,
              visualWidth: 32,
              damage: 20,
              telegraphTime: 0.62,
              activeTime: 0.36,
              colorOuter: '#ff2438',
            });
          }
        }
        // 2 simultaneous horizontal hell-lasers!
        const hYs =
          this.subStep % 2 === 0
            ? [this.floorY - 30, this.floorY - 148]
            : [this.floorY - 94, this.floorY - 196];
        for (const hy of hYs) {
          bullets.spawnBeam({
            x1: this.arena.left,
            y1: hy,
            x2: this.arena.right,
            y2: hy,
            visualWidth: 30,
            damage: 20,
            telegraphTime: 0.66,
            activeTime: 0.36,
            colorOuter: '#ff3818',
          });
        }
        // Bonus dense orb ring between grids!
        const orbs = this.phase >= 2 ? 16 : 12;
        for (let k = 0; k < orbs; k++) {
          const a = (k / orbs) * Math.PI * 2 + this.subStep * 0.2;
          bullets.spawnBullet({ type: 'orb', x: cx, y: cy, angle: a, speed: 122, visualRadius: 5.5, damage: 15, life: 4.0 });
        }

        this.subStep += 1;
        if (this.subStep < (this.phase >= 2 ? 3 : 2)) {
          this.smTimer = 0.85;
        } else {
          this.smState = 'grid_wait';
          this.smTimer = 0.72;
        }
      }
      return;
    }

    if (this.smState === 'grid_wait') {
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      if (this.smTimer <= 0) this._enterVulnerable(0.95);
      return;
    }

    // --- Pattern 4: Взор Тысячи Глаз (Dense Homing Eyes + Spears + Floor Fire Geysers!) ---
    if (this.smState === 'eyes_fire') {
      this._glideToward(this.targetX, this.targetY, 240, dt);
      this.stateVisual = 'attack';
      this.smTimer -= dt;
      if (this.smTimer <= 0) {
        const aim = Math.atan2(this.playerLookY - cy, this.playerLookX - cx);
        // Dense 11-projectile aimed blood-and-cross fan
        for (let k = -5; k <= 5; k++) {
          bullets.spawnBullet({
            type: k % 2 === 0 ? 'spear' : 'cross',
            x: cx,
            y: cy,
            angle: aim + k * 0.16,
            speed: 145 + Math.abs(k) * 8,
            visualRadius: 5.2,
            damage: 15,
            life: 4.2,
          });
        }
        // 3 homing crimson eye-orbs!
        for (let h = -1; h <= 1; h++) {
          bullets.spawnBullet({
            type: 'homing',
            x: cx + h * 26,
            y: cy - 22,
            angle: aim + h * 0.5,
            speed: 120,
            visualRadius: 6,
            damage: 15,
            homingDuration: 0.85,
            turnRate: 2.0,
            life: 4.5,
          });
        }
        // Trigger immediate fire geyser under player!
        this._spawnFireJet(this.playerLookX, 160, 0.7);
        if (effects.spawnGothicVfx) {
          effects.spawnGothicVfx('blood', cx, cy, 16);
          effects.spawnGothicVfx('cross', cx, cy, 8);
        }

        this.subStep += 1;
        if (this.subStep < 3) {
          this.smTimer = 0.56;
        } else {
          this._enterVulnerable(0.95);
        }
      }
      return;
    }

    // --- Vulnerable descent window (lowers cleanly so melee & up-slash can punish!) ---
    if (this.smState === 'vulnerable') {
      this.stateVisual = 'vulnerable';
      this._glideToward(this.arenaCenterX - this.w * 0.5, this.floorY - this.h - 14, 210, dt);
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

  render(ctx, time) {
    // Render active ground fire jets & summoned bone hands even during attacks!
    this._renderFireJets(ctx, time);
    this._renderBoneHands(ctx, time);

    if (this.defeated) {
      this.renderFloatingNumbers(ctx);
      return;
    }

    const cx = Math.round(this.x + this.w * 0.5);
    const cy = Math.round(this.y + this.h * 0.48);
    const bob = Math.sin(time * 3.4) * 4;
    const flash = this.hitFlashTimer > 0;

    this.renderStateHalo(ctx, cx, cy + bob, 56, time);

    // Hellish boiling blood-red aura behind the colossal Skeleton Demon
    drawAdditiveGlow(
      ctx,
      cx,
      cy + bob,
      96,
      this.phase >= 2 ? 'rgba(255, 40, 24, 0.42)' : 'rgba(208, 22, 42, 0.32)',
      'rgba(120, 8, 20, 0.14)'
    );

    ctx.save();
    ctx.translate(cx, cy + Math.round(bob));

    // 1. Towering Skeletal Bone Wings & Inverted Burning Crosses behind torso
    const wingFlap = Math.sin(time * 5.2) * 8;
    for (let side = -1; side <= 1; side += 2) {
      ctx.save();
      ctx.scale(side, 1);
      // Tattered blood-soaked wing membrane
      ctx.fillStyle = flash ? '#ffffff' : 'rgba(130, 12, 26, 0.72)';
      ctx.beginPath();
      ctx.moveTo(18, -16);
      ctx.lineTo(74, -52 + wingFlap);
      ctx.lineTo(66, 8 + wingFlap * 0.5);
      ctx.lineTo(24, 24);
      ctx.closePath();
      ctx.fill();

      // Jagged ivory wing bone spars
      ctx.strokeStyle = flash ? '#ffffff' : '#e8dfd0';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(18, -16);
      ctx.lineTo(74, -52 + wingFlap);
      ctx.moveTo(22, -6);
      ctx.lineTo(68, -22 + wingFlap * 0.7);
      ctx.moveTo(22, 6);
      ctx.lineTo(60, 6 + wingFlap * 0.4);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Exposed Colossal Skeletal Ribcage & Bleeding Spine
    ctx.fillStyle = flash ? '#ffffff' : '#18050b';
    ctx.fillRect(-26, -6, 52, 54);
    // Pulsing molten crimson heart inside ribcage
    const heartPulse = 1 + Math.sin(time * 10) * 0.16;
    ctx.fillStyle = '#ff2442';
    ctx.beginPath();
    ctx.arc(0, 14, 11 * heartPulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd480';
    ctx.beginPath();
    ctx.arc(0, 14, 5 * heartPulse, 0, Math.PI * 2);
    ctx.fill();

    // Ivory ribs curving over the bleeding heart
    ctx.fillStyle = flash ? '#ffffff' : '#e8dfd0';
    for (let r = 0; r < 5; r++) {
      const ry = -2 + r * 10;
      const rw = 28 - r * 2;
      ctx.fillRect(-rw, ry, rw - 5, 4);
      ctx.fillRect(5, ry, rw - 5, 4);
    }
    // Spine vertebrae
    ctx.fillRect(-3, -6, 6, 56);

    // 3. Cascading Streams of Blood Pouring Down from Skull & Ribs!
    ctx.fillStyle = '#b81028';
    for (let s = -3; s <= 3; s++) {
      const sx = s * 9;
      const streamLen = 28 + ((Math.sin(time * 7 + s * 1.9) + 1) * 14);
      ctx.fillRect(sx - 1, 24, 3, streamLen);
      ctx.fillStyle = '#ff2a48';
      ctx.fillRect(sx, 24 + ((time * 60 + s * 13) % streamLen), 2, 5);
      ctx.fillStyle = '#b81028';
    }

    // 4. Colossal Curved Obsidian Demon Horns
    for (let side = -1; side <= 1; side += 2) {
      ctx.save();
      ctx.scale(side, 1);
      ctx.fillStyle = '#1b0d14';
      ctx.beginPath();
      ctx.moveTo(14, -46);
      ctx.quadraticCurveTo(38, -68, 44, -90);
      ctx.quadraticCurveTo(28, -70, 24, -42);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ff3858';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    // 5. Giant Terrifying Demon Skull + Unhinging Bloody Jaw!
    const jawDrop = Math.round(this.jawOpen * 14);
    // Lower jaw (drops down when roaring!)
    ctx.fillStyle = flash ? '#ffffff' : '#d8cfc0';
    ctx.fillRect(-16, -12 + jawDrop, 32, 11);
    // Lower jagged bloody fangs
    ctx.fillStyle = '#fff9ee';
    for (let t = -12; t <= 12; t += 6) {
      ctx.fillRect(t - 1, -16 + jawDrop, 2, 5);
    }

    // Glowing hellfire mouth cavity behind jaw
    if (jawDrop > 2) {
      ctx.fillStyle = '#6b0614';
      ctx.fillRect(-15, -18, 30, 10 + jawDrop);
      ctx.fillStyle = '#ff3820';
      ctx.fillRect(-10, -14, 20, 4 + jawDrop * 0.5);
    }

    // Upper cranium
    ctx.fillStyle = flash ? '#ffffff' : '#f0e9dc';
    ctx.beginPath();
    ctx.moveTo(-24, -18);
    ctx.lineTo(-28, -42);
    ctx.lineTo(-14, -56);
    ctx.lineTo(14, -56);
    ctx.lineTo(28, -42);
    ctx.lineTo(24, -18);
    ctx.closePath();
    ctx.fill();
    // Upper fangs
    for (let t = -14; t <= 14; t += 7) {
      ctx.fillStyle = '#fff9ee';
      ctx.fillRect(t - 1, -18, 2, 6);
      ctx.fillStyle = '#c91d36';
      ctx.fillRect(t - 1, -14, 2, 2);
    }
    // Dark nasal cavity
    ctx.fillStyle = '#14050a';
    ctx.fillRect(-3, -24, 6, 5);

    // 6. DOZENS of Bloodshot Eyes Tracking the Player Live!
    const lookDx = this.playerLookX - cx;
    const lookDy = this.playerLookY - (cy + bob);
    const lookAngle = Math.atan2(lookDy, lookDx);
    const pxOff = Math.cos(lookAngle);
    const pyOff = Math.sin(lookAngle);

    for (let i = 0; i < this.bodyEyes.length; i++) {
      const e = this.bodyEyes[i];
      // Dark bloody socket
      ctx.fillStyle = '#1c0308';
      ctx.beginPath();
      ctx.arc(e.ox, e.oy, e.r + 1.5, 0, Math.PI * 2);
      ctx.fill();
      // Bloodshot sclera
      ctx.fillStyle = '#ffd9d9';
      ctx.beginPath();
      ctx.arc(e.ox, e.oy, e.r, 0, Math.PI * 2);
      ctx.fill();
      // Tracking crimson iris + black slit pupil
      const ix = e.ox + pxOff * (e.r * 0.35);
      const iy = e.oy + pyOff * (e.r * 0.35);
      ctx.fillStyle = '#e01630';
      ctx.beginPath();
      ctx.arc(ix, iy, e.r * 0.58, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#090204';
      ctx.beginPath();
      ctx.arc(ix, iy, e.r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      // Blood tear streaking under main eyes
      if (i < 5) {
        ctx.fillStyle = '#c91d36';
        ctx.fillRect(e.ox - 1, e.oy + e.r, 2, 6 + (i % 2) * 4);
      }
    }

    // 7. Orbiting Detached Bleeding Eyeballs around the Demon!
    const orbCount = this.phase >= 2 ? 6 : 4;
    for (let i = 0; i < orbCount; i++) {
      const a = time * (this.phase >= 2 ? 2.0 : 1.3) + (i * Math.PI * 2) / orbCount;
      const ex = Math.round(Math.cos(a) * 52);
      const ey = Math.round(-12 + Math.sin(a) * 32);
      ctx.fillStyle = '#8f0d22';
      ctx.fillRect(ex - 1, ey + 4, 2, 8);
      ctx.fillStyle = '#f5e4e4';
      ctx.beginPath();
      ctx.arc(ex, ey, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff1a36';
      ctx.beginPath();
      ctx.arc(ex + pxOff * 2, ey + pyOff * 2, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0a0204';
      ctx.fillRect(Math.round(ex + pxOff * 2) - 1, Math.round(ey + pyOff * 2) - 1, 2, 2);
    }

    ctx.restore();
    this.renderFloatingNumbers(ctx);
  }

  _renderFireJets(ctx, time) {
    for (let i = 0; i < this.fireJets.length; i++) {
      const jet = this.fireJets[i];
      const x = Math.round(jet.x);
      const y = Math.round(this.floorY);

      ctx.save();
      if (jet.phase === 'telegraph') {
        const p = clamp(jet.timer / jet.telegraphDur, 0, 1);
        const blink = p > 0.7 && Math.floor(time * 28) % 2 === 0;
        drawAdditiveGlow(ctx, x, y - 6, 30 + p * 18, 'rgba(255, 96, 24, 0.45)');
        // Glowing magma fissure on hell floor
        ctx.fillStyle = blink ? '#fff9ee' : '#ff6b1f';
        ctx.fillRect(x - jet.w * 0.55, y - 4, jet.w * 1.1, 4);
        // Thin warning rising ember lines
        ctx.strokeStyle = 'rgba(255, 160, 56, 0.65)';
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y - jet.maxH);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        const alpha = jet.phase === 'fade' ? clamp(1 - jet.timer / jet.fadeDur, 0, 1) : 1;
        const h = jet.maxH * (jet.phase === 'active' ? Math.min(1, jet.timer * 10) : alpha);
        const wobble = Math.sin(time * 42 + i) * 4;

        ctx.globalAlpha = alpha;
        drawAdditiveGlow(ctx, x, y - h * 0.5, jet.w * 1.6, 'rgba(255, 76, 22, 0.38)');

        // Outer crimson-orange fire jet pillar
        ctx.fillStyle = '#d41e24';
        ctx.beginPath();
        ctx.moveTo(x - jet.w * 0.55, y);
        ctx.lineTo(x - jet.w * 0.32 + wobble, y - h);
        ctx.lineTo(x + jet.w * 0.32 + wobble, y - h);
        ctx.lineTo(x + jet.w * 0.55, y);
        ctx.closePath();
        ctx.fill();

        // Hot amber middle flame
        ctx.fillStyle = '#ff8c24';
        ctx.beginPath();
        ctx.moveTo(x - jet.w * 0.35, y);
        ctx.lineTo(x + wobble * 0.6, y - h * 0.94);
        ctx.lineTo(x + jet.w * 0.35, y);
        ctx.closePath();
        ctx.fill();

        // White-hot blazing core
        ctx.fillStyle = '#fff5cf';
        ctx.fillRect(Math.round(x - 4), Math.round(y - h * 0.72), 8, Math.round(h * 0.72));
      }
      ctx.restore();
    }
  }

  _renderBoneHands(ctx, time) {
    for (let i = 0; i < this.boneHands.length; i++) {
      const h = this.boneHands[i];
      ctx.save();
      if (h.phase === 'telegraph') {
        const p = clamp(h.timer / h.telegraphDur, 0, 1);
        ctx.fillStyle = `rgba(224, 28, 56, ${(0.35 + p * 0.55).toFixed(3)})`;
        if (h.kind === 'floor') {
          ctx.fillRect(Math.round(h.x - 18), Math.round(this.floorY - 5), 36, 5);
          ctx.strokeStyle = '#f5d487';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(Math.round(h.x - 16), Math.round(this.floorY - h.h), 32, h.h);
        } else {
          const rx = h.dir === 1 ? h.x : h.x - h.w;
          ctx.fillRect(Math.round(h.x - 3), Math.round(h.y - 16), 6, 32);
          ctx.strokeStyle = '#f5d487';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(Math.round(rx), Math.round(h.y - 14), h.w, 28);
        }
        ctx.restore();
        continue;
      }

      if (h.kind === 'floor') {
        const curH = Math.round(h.h * h.progress);
        const bx = Math.round(h.x);
        const topY = Math.round(this.floorY - curH);
        // Skeletal forearm & iron cuff
        ctx.fillStyle = '#d8cfc0';
        ctx.fillRect(bx - 7, topY + 26, 5, Math.max(0, curH - 26));
        ctx.fillRect(bx + 2, topY + 26, 5, Math.max(0, curH - 26));
        // Bloody wrist sinew
        ctx.fillStyle = '#a81228';
        ctx.fillRect(bx - 8, topY + 24, 16, 6);
        // Skeletal palm & 5 clawing bone fingers!
        ctx.fillStyle = '#f5efe4';
        ctx.fillRect(bx - 12, topY + 12, 24, 14);
        const curl = Math.sin(time * 14 + i) * 2;
        for (let f = -2; f <= 2; f++) {
          const fx = bx + f * 5.5;
          const fh = f === 0 ? 18 : Math.abs(f) === 1 ? 16 : 12;
          ctx.fillStyle = '#f5efe4';
          ctx.fillRect(Math.round(fx - 1.5), Math.round(topY + 12 - fh + curl), 3, fh);
          ctx.fillStyle = '#ff2a48';
          ctx.fillRect(Math.round(fx - 1), Math.round(topY + 12 - fh + curl), 2, 3);
        }
      } else {
        // Reaching wall bone hand!
        const curW = Math.round(h.w * h.progress);
        const tipX = Math.round(h.x + h.dir * curW);
        const by = Math.round(h.y);
        ctx.translate(tipX, by);
        ctx.scale(h.dir, 1);
        ctx.fillStyle = '#d8cfc0';
        ctx.fillRect(-curW, -6, Math.max(0, curW - 22), 4);
        ctx.fillRect(-curW, 2, Math.max(0, curW - 22), 4);
        ctx.fillStyle = '#a81228';
        ctx.fillRect(-24, -8, 6, 16);
        ctx.fillStyle = '#f5efe4';
        ctx.fillRect(-18, -11, 14, 22);
        for (let f = -2; f <= 2; f++) {
          const fy = f * 5;
          const fl = f === 0 ? 15 : 12;
          ctx.fillStyle = '#f5efe4';
          ctx.fillRect(-4, fy - 1.5, fl, 3);
          ctx.fillStyle = '#ff2a48';
          ctx.fillRect(-4 + fl - 3, fy - 1, 3, 2);
        }
      }
      ctx.restore();
    }
  }
}
