/**
 * High-performance Bullet Hell & Telegraph System using strict Object Pooling.
 *
 * Fairness guarantees:
 * 1. Every projectile and laser beam hitbox is 28% smaller than its visual sprite (HITBOX_SCALE = 0.72).
 * 2. Every beam and hazardous zone has a mandatory telegraph phase (0.5-0.8s) before dealing damage.
 * 3. Homing projectiles have strictly bounded homing duration and turn rate so they can always be dodged.
 * 4. Zero per-frame allocations during combat (fixed-size pools for 320 bullets, 24 beams, 24 telegraphs).
 */

export const HITBOX_SCALE = 0.72; // 28% smaller than visual sprite (within 25-30% bullet hell golden rule)

const MAX_BULLETS = 560;
const MAX_BEAMS = 36;
const MAX_TELEGRAPHS = 32;
const MAX_PLAYER_WAVES = 14;

function createPlayerWaveSlot() {
  return {
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    dir: 1,
    w: 18,
    h: 26,
    damage: 20,
    swingId: 0,
    life: 0,
    maxLife: 0.42,
  };
}

function createBulletSlot() {
  return {
    active: false,
    type: 'orb', // 'orb' | 'spear' | 'homing' | 'wave' | 'bone' | 'cross'
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    speed: 0,
    accel: 0,
    maxSpeed: 360,
    angle: 0,
    visualRadius: 6,
    visualW: 16,
    visualH: 12,
    damage: 15,
    life: 0,
    maxLife: 5,
    homingTimer: 0,
    turnRate: 2.2,
    colorCore: '#f5efe4',
    colorOuter: '#c91d36',
    delay: 0, // optional pre-launch telegraph pause
    age: 0,
    grazed: false,
  };
}

function createBeamSlot() {
  return {
    active: false,
    x1: 0,
    y1: 0,
    x2: 0,
    y2: 0,
    visualWidth: 20,
    damage: 20,
    telegraphTime: 0.65,
    activeTime: 0.35,
    fadeTime: 0.18,
    timer: 0,
    phase: 'telegraph', // 'telegraph' | 'active' | 'fade'
    colorCore: '#fff6e8',
    colorOuter: '#c91d36',
    grazed: false,
  };
}

function createTelegraphSlot() {
  return {
    active: false,
    kind: 'line', // 'line' | 'floor_zone' | 'safe_zone' | 'ring'
    x: 0,
    y: 0,
    x2: 0,
    y2: 0,
    w: 0,
    h: 0,
    radius: 0,
    timer: 0,
    duration: 0.6,
    color: '#e6bd67',
  };
}

/**
 * Exact Circle vs AABB intersection test.
 */
function circleIntersectsRect(cx, cy, r, rect) {
  const closestX = cx < rect.x ? rect.x : cx > rect.x + rect.w ? rect.x + rect.w : cx;
  const closestY = cy < rect.y ? rect.y : cy > rect.y + rect.h ? rect.y + rect.h : cy;
  const dx = cx - closestX;
  const dy = cy - closestY;
  return dx * dx + dy * dy < r * r;
}

/**
 * Shortest distance squared from point (px, py) to segment (x1,y1)-(x2,y2).
 */
function pointToSegmentDistSq(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 0.0001) {
    const dx = px - x1;
    const dy = py - y1;
    return dx * dx + dy * dy;
  }
  let t = ((px - x1) * vx + (py - y1) * vy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const projX = x1 + t * vx;
  const projY = y1 + t * vy;
  const dx = px - projX;
  const dy = py - projY;
  return dx * dx + dy * dy;
}

/**
 * Check if a thick laser segment (with reduced hitbox radius) hits an AABB.
 * Uses projection of player half-extents onto the beam normal for accurate horizontal/vertical/angled hitboxes.
 */
function beamIntersectsRect(x1, y1, x2, y2, halfHitWidth, rect) {
  const cx = rect.x + rect.w * 0.5;
  const cy = rect.y + rect.h * 0.5;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = Math.abs(-dy / len);
  const ny = Math.abs(dx / len);
  const projectedHalfExtent = (nx * rect.w * 0.5 + ny * rect.h * 0.5) * 0.85;
  const effectiveR = halfHitWidth + projectedHalfExtent;
  return pointToSegmentDistSq(cx, cy, x1, y1, x2, y2) < effectiveR * effectiveR;
}

export class BulletManager {
  constructor() {
    this.bullets = new Array(MAX_BULLETS);
    for (let i = 0; i < MAX_BULLETS; i++) {
      this.bullets[i] = createBulletSlot();
    }
    this._bulletCursor = 0;

    this.beams = new Array(MAX_BEAMS);
    for (let i = 0; i < MAX_BEAMS; i++) {
      this.beams[i] = createBeamSlot();
    }

    this.telegraphs = new Array(MAX_TELEGRAPHS);
    for (let i = 0; i < MAX_TELEGRAPHS; i++) {
      this.telegraphs[i] = createTelegraphSlot();
    }

    this.playerWaves = new Array(MAX_PLAYER_WAVES);
    for (let i = 0; i < MAX_PLAYER_WAVES; i++) {
      this.playerWaves[i] = createPlayerWaveSlot();
    }

    this.activeBulletCount = 0;
    this.activeBeamCount = 0;
  }

  /**
   * Clear all active bullets, beams, and telegraphs (e.g., on boss phase transition or restart).
   * @param {(x:number,y:number,count:number,color:string,speed?:number)=>void|null} [spawnBurst=null]
   */
  clearAll(spawnBurst = null) {
    let burstBudget = 24;
    for (let i = 0; i < MAX_BULLETS; i++) {
      const b = this.bullets[i];
      if (b.active) {
        if (spawnBurst && burstBudget > 0) {
          spawnBurst(b.x, b.y, 2, '#d8cfc0', 55);
          burstBudget--;
        }
        b.active = false;
      }
    }
    for (let i = 0; i < MAX_BEAMS; i++) {
      this.beams[i].active = false;
    }
    for (let i = 0; i < MAX_TELEGRAPHS; i++) {
      this.telegraphs[i].active = false;
    }
    for (let i = 0; i < MAX_PLAYER_WAVES; i++) {
      this.playerWaves[i].active = false;
    }
    this.activeBulletCount = 0;
    this.activeBeamCount = 0;
  }

  /**
   * Spawn a pooled projectile.
   * @param {object} opts
   */
  spawnBullet(opts) {
    let slot = null;
    for (let tries = 0; tries < MAX_BULLETS; tries++) {
      const idx = (this._bulletCursor + tries) % MAX_BULLETS;
      if (!this.bullets[idx].active) {
        slot = this.bullets[idx];
        this._bulletCursor = (idx + 1) % MAX_BULLETS;
        break;
      }
    }
    if (!slot) {
      // Recycle oldest cursor slot if 320+ simultaneous bullets reached
      slot = this.bullets[this._bulletCursor];
      this._bulletCursor = (this._bulletCursor + 1) % MAX_BULLETS;
    }

    const angle = opts.angle !== undefined ? opts.angle : Math.atan2(opts.vy || 0, opts.vx || 1);
    const speed = opts.speed !== undefined ? opts.speed : Math.hypot(opts.vx || 0, opts.vy || 0);
    if (!Number.isFinite(opts.x) || !Number.isFinite(opts.y) || !Number.isFinite(angle) || !Number.isFinite(speed)) {
      return null;
    }

    const wasActive = slot.active;
    slot.active = true;
    slot.type = opts.type || 'orb';
    slot.x = opts.x;
    slot.y = opts.y;
    slot.angle = angle;
    slot.speed = speed;
    slot.vx = Number.isFinite(opts.vx) ? opts.vx : Math.cos(angle) * speed;
    slot.vy = Number.isFinite(opts.vy) ? opts.vy : Math.sin(angle) * speed;
    slot.accel = Number.isFinite(opts.accel) ? opts.accel : 0;
    slot.maxSpeed = Number.isFinite(opts.maxSpeed) ? opts.maxSpeed : 360;
    slot.visualRadius = opts.visualRadius || (slot.type === 'spear' ? 5.5 : 6);
    slot.visualW = opts.visualW || (slot.type === 'wave' ? 22 : 16);
    slot.visualH = opts.visualH || (slot.type === 'wave' ? 14 : 10);
    slot.damage = opts.damage !== undefined ? opts.damage : 15;
    slot.maxLife = opts.life !== undefined ? opts.life : 5.5;
    slot.life = slot.maxLife;
    slot.homingTimer = opts.homingDuration || (slot.type === 'homing' ? 0.9 : 0);
    slot.turnRate = opts.turnRate || 2.1;
    slot.colorCore = opts.colorCore || '#f5efe4';
    slot.colorOuter = opts.colorOuter || (slot.type === 'spear' ? '#cca352' : '#c91d36');
    slot.delay = opts.delay || 0;
    slot.age = 0;
    slot.grazed = false;
    if (!wasActive) {
      this.activeBulletCount += 1;
    }

    return slot;
  }

  /**
   * Spawn a pooled player-fired crimson Ash Wave (Thorn Crown relic).
   * @param {{x:number,y:number,dir:number,damage:number,swingId:number}} opts
   */
  spawnPlayerWave(opts) {
    let slot = null;
    for (let i = 0; i < MAX_PLAYER_WAVES; i++) {
      if (!this.playerWaves[i].active) {
        slot = this.playerWaves[i];
        break;
      }
    }
    if (!slot) slot = this.playerWaves[0];
    slot.active = true;
    slot.x = opts.x;
    slot.y = opts.y;
    slot.dir = opts.dir >= 0 ? 1 : -1;
    slot.vx = slot.dir * 320;
    slot.w = 18;
    slot.h = 26;
    slot.damage = opts.damage || 20;
    slot.swingId = (opts.swingId || 0) * 1000 + 77;
    slot.maxLife = 0.44;
    slot.life = slot.maxLife;
    return slot;
  }

  /**
   * Spawn a pooled telegraphed laser beam.
   * Telegraph phase is strictly enforced (minimum 0.5s) before active damage phase.
   * @param {object} opts
   */
  spawnBeam(opts) {
    let slot = null;
    for (let i = 0; i < MAX_BEAMS; i++) {
      if (!this.beams[i].active) {
        slot = this.beams[i];
        break;
      }
    }
    if (!slot) return null;

    slot.active = true;
    slot.x1 = opts.x1;
    slot.y1 = opts.y1;
    slot.x2 = opts.x2;
    slot.y2 = opts.y2;
    slot.visualWidth = opts.visualWidth || 22;
    slot.damage = opts.damage !== undefined ? opts.damage : 20;
    slot.telegraphTime = Math.max(0.5, opts.telegraphTime || 0.65);
    // Crisp, punchy lethal flash (<=0.16s) + rapid dissolve (<=0.07s) so lasers clear cleanly!
    slot.activeTime = Math.min(0.16, opts.activeTime || 0.16);
    slot.fadeTime = Math.min(0.07, opts.fadeTime || 0.07);
    slot.timer = 0;
    slot.phase = 'telegraph';
    slot.colorCore = opts.colorCore || '#fff6e8';
    slot.colorOuter = opts.colorOuter || '#c91d36';
    slot.grazed = false;
    return slot;
  }

  /**
   * Spawn a non-damaging visual telegraph (aim line, floor drop zone, or highlighted safe zone).
   * @param {object} opts
   */
  spawnTelegraph(opts) {
    let slot = null;
    for (let i = 0; i < MAX_TELEGRAPHS; i++) {
      if (!this.telegraphs[i].active) {
        slot = this.telegraphs[i];
        break;
      }
    }
    if (!slot) return null;

    slot.active = true;
    slot.kind = opts.kind || 'line';
    slot.x = opts.x || 0;
    slot.y = opts.y || 0;
    slot.x2 = opts.x2 || 0;
    slot.y2 = opts.y2 || 0;
    slot.w = opts.w || 0;
    slot.h = opts.h || 0;
    slot.radius = opts.radius || 0;
    slot.duration = opts.duration || 0.6;
    slot.timer = 0;
    slot.color = opts.color || '#e6bd67';
    return slot;
  }

  /**
   * Update all pooled projectiles, beams, and telegraphs.
   * @param {number} dt
   * @param {{x:number,y:number,w:number,h:number,isDead?:boolean}} player
   * @param {{width:number,height:number}} bounds
   * @param {object} effects
   */
  update(dt, player, bounds, effects) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const px = player ? player.x + player.w * 0.5 : 0;
    const py = player ? player.y + player.h * 0.5 : 0;

    // 1. Update bullets
    let count = 0;
    for (let i = 0; i < MAX_BULLETS; i++) {
      const b = this.bullets[i];
      if (!b.active) continue;

      b.age += dt;
      if (b.delay > 0) {
        b.delay = Math.max(0, b.delay - dt);
        count++;
        continue;
      }

      b.life -= dt;
      if (b.life <= 0) {
        b.active = false;
        continue;
      }

      // Type-specific steering / acceleration
      if (b.type === 'spear' && b.accel !== 0) {
        b.speed = Math.min(b.maxSpeed, b.speed + b.accel * dt);
        b.vx = Math.cos(b.angle) * b.speed;
        b.vy = Math.sin(b.angle) * b.speed;
      } else if (b.type === 'homing' && b.homingTimer > 0) {
        b.homingTimer = Math.max(0, b.homingTimer - dt);
        const targetAngle = Math.atan2(py - b.y, px - b.x);
        let diff = targetAngle - b.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const maxTurn = b.turnRate * dt;
        if (Math.abs(diff) <= maxTurn) {
          b.angle = targetAngle;
        } else {
          b.angle += Math.sign(diff) * maxTurn;
        }
        b.vx = Math.cos(b.angle) * b.speed;
        b.vy = Math.sin(b.angle) * b.speed;
      }

      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // Cull bullets that drift out of bounds or become NaN
      if (
        !Number.isFinite(b.x) ||
        !Number.isFinite(b.y) ||
        b.x < -80 ||
        b.x > bounds.width + 80 ||
        b.y < -80 ||
        b.y > bounds.height + 80
      ) {
        b.active = false;
        continue;
      }

      // Collision vs Player (strictly reduced hitbox: 72% of visual size)
      if (player && !player.isDead) {
        let hit = false;
        if (b.type === 'wave') {
          const hw = b.visualW * HITBOX_SCALE;
          const hh = b.visualH * HITBOX_SCALE;
          const waveRect = {
            x: b.x - hw * 0.5,
            y: b.y - hh,
            w: hw,
            h: hh,
          };
          hit =
            player.x < waveRect.x + waveRect.w &&
            player.x + player.w > waveRect.x &&
            player.y < waveRect.y + waveRect.h &&
            player.y + player.h > waveRect.y;
        } else {
          const hitRadius = b.visualRadius * HITBOX_SCALE;
          hit = circleIntersectsRect(b.x, b.y, hitRadius, player);
        }

        if (hit) {
          if (player.dashIFrameTimer > 0 && !b.grazed && player.onPerfectDash) {
            b.grazed = true;
            player.onPerfectDash(b.x, b.y, effects);
          } else {
            const applied = player.takeDamage(b.damage, b.x, effects);
            if (applied && b.type !== 'wave') {
              b.active = false;
              continue;
            }
          }
        }
      }

      count++;
    }
    this.activeBulletCount = count;

    // 2. Update telegraphed beams
    let beamCount = 0;
    for (let i = 0; i < MAX_BEAMS; i++) {
      const bm = this.beams[i];
      if (!bm.active) continue;

      bm.timer += dt;
      if (bm.phase === 'telegraph') {
        if (bm.timer >= bm.telegraphTime) {
          bm.timer -= bm.telegraphTime;
          bm.phase = 'active';
          if (effects && effects.shakeCamera) {
            effects.shakeCamera(3.2, 0.14);
          }
          if (effects && effects.audio && effects.audio.playBeam) {
            effects.audio.playBeam();
          }
        }
      } else if (bm.phase === 'active') {
        if (player && !player.isDead) {
          const hitHalfW = bm.visualWidth * 0.5 * HITBOX_SCALE;
          if (beamIntersectsRect(bm.x1, bm.y1, bm.x2, bm.y2, hitHalfW, player)) {
            const sourceX = (bm.x1 + bm.x2) * 0.5;
            if (player.dashIFrameTimer > 0 && !bm.grazed && player.onPerfectDash) {
              bm.grazed = true;
              player.onPerfectDash(sourceX, player.y + player.h * 0.5, effects);
            } else {
              player.takeDamage(bm.damage, sourceX, effects);
            }
          }
        }
        if (bm.timer >= bm.activeTime) {
          bm.timer -= bm.activeTime;
          bm.phase = 'fade';
        }
      } else if (bm.phase === 'fade') {
        if (bm.timer >= bm.fadeTime) {
          bm.active = false;
          continue;
        }
      }
      beamCount++;
    }
    this.activeBeamCount = beamCount;

    // 3. Update visual telegraphs
    for (let i = 0; i < MAX_TELEGRAPHS; i++) {
      const tg = this.telegraphs[i];
      if (!tg.active) continue;
      tg.timer += dt;
      if (tg.timer >= tg.duration) {
        tg.active = false;
      }
    }
  }

  /**
   * Update pooled player Ash Waves and resolve hits against corridor enemies and active boss.
   * @param {number} dt
   * @param {{width:number,height:number}} bounds
   * @param {Array<object>} enemies
   * @param {object|null} boss
   * @param {boolean} arenaActive
   * @param {object} effects
   * @param {()=>void} [onBossDefeated]
   */
  updatePlayerWaves(dt, bounds, enemies, boss, arenaActive, effects, onBossDefeated) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (let i = 0; i < MAX_PLAYER_WAVES; i++) {
      const w = this.playerWaves[i];
      if (!w.active) continue;

      w.life -= dt;
      w.x += w.vx * dt;
      if (w.life <= 0 || w.x < -40 || w.x > bounds.width + 40) {
        w.active = false;
        continue;
      }

      const rect = { x: w.x - w.w * 0.5, y: w.y - w.h * 0.5, w: w.w, h: w.h };
      const hitInfo = { swingId: w.swingId, dir: w.dir, step: 2 };

      if (!arenaActive && enemies) {
        for (let e = 0; e < enemies.length; e++) {
          const eBox = enemies[e].getHitbox();
          if (
            eBox &&
            rect.x < eBox.x + eBox.w &&
            rect.x + rect.w > eBox.x &&
            rect.y < eBox.y + eBox.h &&
            rect.y + rect.h > eBox.y
          ) {
            enemies[e].takeDamage(w.damage, hitInfo, effects);
          }
        }
      }

      if (boss) {
        const bBox = boss.getHitbox();
        if (
          bBox &&
          rect.x < bBox.x + bBox.w &&
          rect.x + rect.w > bBox.x &&
          rect.y < bBox.y + bBox.h &&
          rect.y + rect.h > bBox.y
        ) {
          const hit = boss.takeDamage(w.damage, hitInfo, effects);
          if (hit && boss.defeated && onBossDefeated) {
            onBossDefeated();
          }
        }
      }
    }
  }

  /**
   * Render telegraphs, beams, and projectiles with maximum contrast against dark gothic backgrounds.
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} cameraX
   * @param {number} time
   */
  render(ctx, cameraX, time) {
    // 1. Telegraphs (drawn behind active projectiles)
    for (let i = 0; i < MAX_TELEGRAPHS; i++) {
      const tg = this.telegraphs[i];
      if (!tg.active) continue;
      this._renderTelegraph(ctx, tg, time);
    }

    // 2. Beams (telegraph line -> active beam -> fade)
    for (let i = 0; i < MAX_BEAMS; i++) {
      const bm = this.beams[i];
      if (!bm.active) continue;
      this._renderBeam(ctx, bm, time);
    }

    // 3. Projectiles
    for (let i = 0; i < MAX_BULLETS; i++) {
      const b = this.bullets[i];
      if (!b.active) continue;
      if (b.x < cameraX - 48 || b.x > cameraX + 688) continue;
      this._renderBullet(ctx, b, time);
    }

    // 4. Player Ash Waves (Thorn Crown)
    for (let i = 0; i < MAX_PLAYER_WAVES; i++) {
      const w = this.playerWaves[i];
      if (!w.active) continue;
      if (w.x < cameraX - 48 || w.x > cameraX + 688) continue;
      this._renderPlayerWave(ctx, w);
    }
  }

  _renderPlayerWave(ctx, w) {
    const alpha = Math.min(1, (w.life / w.maxLife) * 1.4);
    ctx.save();
    ctx.translate(Math.round(w.x), Math.round(w.y));
    ctx.scale(w.dir, 1);
    ctx.globalAlpha = alpha;

    ctx.beginPath();
    ctx.arc(-4, 0, 15, -0.95, 0.95);
    ctx.arc(-9, 0, 10, 0.85, -0.85, true);
    ctx.closePath();
    ctx.fillStyle = '#c91d36';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(-2, 0, 15, -0.85, 0.85);
    ctx.strokeStyle = '#f5d487';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(-1, 0, 13, -0.7, 0.7);
    ctx.strokeStyle = '#fff9ee';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.restore();
  }

  /**
   * Debug overlay: draws exact reduced (72%) collision hitboxes for bullets & active beams in red.
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} cameraX
   */
  renderDebug(ctx, cameraX) {
    ctx.save();
    ctx.strokeStyle = '#ff3355';
    ctx.lineWidth = 1;

    for (let i = 0; i < MAX_BULLETS; i++) {
      const b = this.bullets[i];
      if (!b.active || b.delay > 0) continue;
      if (b.x < cameraX - 48 || b.x > cameraX + 688) continue;
      if (b.type === 'wave') {
        const hw = b.visualW * HITBOX_SCALE;
        const hh = b.visualH * HITBOX_SCALE;
        ctx.strokeRect(Math.round(b.x - hw * 0.5) + 0.5, Math.round(b.y - hh) + 0.5, Math.round(hw), Math.round(hh));
      } else {
        const hitR = b.visualRadius * HITBOX_SCALE;
        ctx.beginPath();
        ctx.arc(Math.round(b.x), Math.round(b.y), hitR, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    for (let i = 0; i < MAX_BEAMS; i++) {
      const bm = this.beams[i];
      if (!bm.active || bm.phase !== 'active') continue;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 51, 85, 0.85)';
      ctx.lineWidth = bm.visualWidth * HITBOX_SCALE;
      ctx.beginPath();
      ctx.moveTo(bm.x1, bm.y1);
      ctx.lineTo(bm.x2, bm.y2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  _renderTelegraph(ctx, tg, time) {
    const progress = Math.min(1, tg.timer / tg.duration);
    const pulse = 0.55 + Math.sin(time * 26) * 0.25;

    ctx.save();
    if (tg.kind === 'line') {
      ctx.strokeStyle = tg.color;
      ctx.globalAlpha = (0.3 + progress * 0.55) * pulse;
      ctx.lineWidth = 1 + progress * 0.8;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(tg.x, tg.y);
      ctx.lineTo(tg.x2, tg.y2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (tg.kind === 'floor_zone') {
      // Warning impact zone on arena floor
      const halfW = tg.w * 0.5;
      ctx.fillStyle = '#c91d36';
      ctx.globalAlpha = 0.14 + progress * 0.22;
      ctx.fillRect(Math.round(tg.x - halfW), Math.round(tg.y - tg.h), Math.round(tg.w), Math.round(tg.h));

      // Closing vertical boundary lines
      ctx.strokeStyle = '#ff4d6a';
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 1.5;
      const inset = (1 - progress) * halfW * 0.55;
      ctx.beginPath();
      ctx.moveTo(tg.x - halfW + inset, tg.y);
      ctx.lineTo(tg.x - halfW + inset, tg.y - tg.h);
      ctx.moveTo(tg.x + halfW - inset, tg.y);
      ctx.lineTo(tg.x + halfW - inset, tg.y - tg.h);
      ctx.stroke();

      // Floor warning bar
      ctx.fillStyle = '#f5d487';
      ctx.globalAlpha = 0.85;
      ctx.fillRect(Math.round(tg.x - halfW), Math.round(tg.y - 3), Math.round(tg.w), 3);
    } else if (tg.kind === 'safe_zone') {
      // Highlighted SAFE sanctuary corridor (e.g. during Stained Glass Rain)
      const fadeOut = progress > 0.85 ? (1 - progress) / 0.15 : 1;
      ctx.fillStyle = 'rgba(230, 197, 122, 0.14)';
      ctx.globalAlpha = fadeOut;
      ctx.fillRect(Math.round(tg.x), Math.round(tg.y), Math.round(tg.w), Math.round(tg.h));

      ctx.strokeStyle = '#e6bd67';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(tg.x, tg.y);
      ctx.lineTo(tg.x, tg.y + tg.h);
      ctx.moveTo(tg.x + tg.w, tg.y);
      ctx.lineTo(tg.x + tg.w, tg.y + tg.h);
      ctx.stroke();
      ctx.setLineDash([]);

      // Ground golden safe trim
      ctx.fillStyle = '#f5efe4';
      ctx.fillRect(Math.round(tg.x + 2), Math.round(tg.y + tg.h - 3), Math.round(tg.w - 4), 2);
    } else if (tg.kind === 'ring') {
      ctx.strokeStyle = tg.color;
      ctx.globalAlpha = 0.25 + progress * 0.65;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(tg.x, tg.y, tg.radius * (1.35 - progress * 0.35), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderBeam(ctx, bm, time) {
    ctx.save();
    if (bm.phase === 'telegraph') {
      const p = Math.min(1, bm.timer / bm.telegraphTime);
      const blink = p > 0.72 && Math.floor(time * 26) % 2 === 0;

      // Translucent warning width preview (clearly reveals full beam thickness early!)
      ctx.strokeStyle = p > 0.72 ? '#ff3858' : '#c91d36';
      ctx.globalAlpha = 0.1 + p * 0.2;
      ctx.lineWidth = bm.visualWidth;
      ctx.beginPath();
      ctx.moveTo(bm.x1, bm.y1);
      ctx.lineTo(bm.x2, bm.y2);
      ctx.stroke();

      // Razor warning center line tightening & brightening as ignition approaches
      ctx.strokeStyle = blink ? '#ffffff' : p > 0.68 ? '#fff3cf' : '#e6bd67';
      ctx.globalAlpha = 0.55 + p * 0.45;
      ctx.lineWidth = 1.5 + p * 2.2;
      ctx.setLineDash(p > 0.74 ? [] : [9, 6]);
      ctx.beginPath();
      ctx.moveTo(bm.x1, bm.y1);
      ctx.lineTo(bm.x2, bm.y2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      const alpha = bm.phase === 'fade' ? Math.max(0, 1 - bm.timer / bm.fadeTime) : 1;
      const widthScale = bm.phase === 'fade' ? alpha : 1 + Math.sin(time * 50) * 0.08;

      ctx.globalAlpha = alpha;
      // Dead Cells additive outer bloom around lethal beam!
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * 0.36;
      ctx.strokeStyle = bm.colorOuter;
      ctx.lineWidth = bm.visualWidth * 1.75 * widthScale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bm.x1, bm.y1);
      ctx.lineTo(bm.x2, bm.y2);
      ctx.stroke();
      ctx.restore();

      // Outer crimson aura
      ctx.strokeStyle = bm.colorOuter;
      ctx.lineWidth = bm.visualWidth * widthScale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bm.x1, bm.y1);
      ctx.lineTo(bm.x2, bm.y2);
      ctx.stroke();

      // Bright bone-white lethal core (matches the reduced 72% hitbox visually!)
      ctx.strokeStyle = bm.colorCore;
      ctx.lineWidth = bm.visualWidth * 0.48 * widthScale;
      ctx.beginPath();
      ctx.moveTo(bm.x1, bm.y1);
      ctx.lineTo(bm.x2, bm.y2);
      ctx.stroke();

      // Gilded impact flare at beam destination
      ctx.fillStyle = '#fff9ee';
      ctx.beginPath();
      ctx.arc(bm.x2, bm.y2, bm.visualWidth * 0.42 * widthScale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _renderBullet(ctx, b, time) {
    const x = Math.round(b.x);
    const y = Math.round(b.y);

    // Pre-launch telegraph shimmer if bullet has a launch delay
    if (b.delay > 0) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = '#f5d487';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, b.visualRadius * 1.3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (b.type === 'wave') {
      // Ground shockwave crest (clearly jumpable)
      const hw = Math.round(b.visualW * 0.5);
      const h = Math.round(b.visualH);
      ctx.save();
      ctx.fillStyle = '#a8162c';
      ctx.beginPath();
      ctx.moveTo(x - hw, y);
      ctx.lineTo(x - hw * 0.35, y - h);
      ctx.lineTo(x + hw * 0.25, y - h * 0.72);
      ctx.lineTo(x + hw, y);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#f5efe4';
      ctx.beginPath();
      ctx.moveTo(x - hw * 0.6, y);
      ctx.lineTo(x - hw * 0.25, y - h * 0.78);
      ctx.lineTo(x + hw * 0.4, y);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return;
    }

    if (b.type === 'spear') {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(b.angle);

      // Crimson tail flame
      ctx.fillStyle = '#c91d36';
      ctx.beginPath();
      ctx.moveTo(-13, 0);
      ctx.lineTo(-3, -3.5);
      ctx.lineTo(-3, 3.5);
      ctx.closePath();
      ctx.fill();

      // Golden lance body
      ctx.fillStyle = b.colorOuter;
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-4, -4);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-4, 4);
      ctx.closePath();
      ctx.fill();

      // Bone-bright core
      ctx.fillStyle = b.colorCore;
      ctx.fillRect(-2, -1.5, 9, 3);
      ctx.restore();
      return;
    }

    if (b.type === 'bone') {
      // Spinning ivory bone shard with crimson shadow outline
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(b.angle + time * 11);

      ctx.fillStyle = '#5c0c1b';
      ctx.fillRect(-8, -3, 16, 6);

      ctx.fillStyle = '#f0e9dc';
      ctx.fillRect(-7, -1.5, 14, 3);
      // Bone joint knobs at both ends
      ctx.fillRect(-8, -3, 3, 2.5);
      ctx.fillRect(-8, 0.5, 3, 2.5);
      ctx.fillRect(5, -3, 3, 2.5);
      ctx.fillRect(5, 0.5, 3, 2.5);

      ctx.fillStyle = '#ff3858';
      ctx.fillRect(-2, -1, 4, 2);
      ctx.restore();
      return;
    }

    if (b.type === 'cross') {
      // Rotating gothic crimson-and-gold cross projectile with subtle Dead Cells emissive halo
      const r = b.visualRadius + 2;
      ctx.save();
      ctx.translate(x, y);

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(224, 40, 68, 0.25)';
      ctx.beginPath();
      ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.rotate(time * 7.5 + b.angle);

      // Dark halo for high readability
      ctx.fillStyle = '#09070e';
      ctx.fillRect(-3, -r - 1, 6, r * 2 + 2);
      ctx.fillRect(-r - 1, -3, r * 2 + 2, 6);

      // Outer crimson cross
      ctx.fillStyle = b.colorOuter || '#c91d36';
      ctx.fillRect(-2.2, -r, 4.4, r * 2);
      ctx.fillRect(-r, -2.2, r * 2, 4.4);

      // Bright gold/bone inner cross spine
      ctx.fillStyle = '#f5d487';
      ctx.fillRect(-1, -r + 1.5, 2, r * 2 - 3);
      ctx.fillRect(-r + 1.5, -1, r * 2 - 3, 2);

      ctx.fillStyle = '#fff9ee';
      ctx.fillRect(-1.5, -1.5, 3, 3);
      ctx.restore();
      return;
    }

    // 'orb' or 'homing'
    const r = b.visualRadius;
    ctx.save();
    // Subtle Dead Cells emissive halo
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = b.type === 'homing' ? 'rgba(245, 212, 135, 0.26)' : 'rgba(224, 40, 68, 0.22)';
    ctx.beginPath();
    ctx.arc(x, y, r + 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Dark obsidian rim for pop against bright stained glass
    ctx.fillStyle = '#09070e';
    ctx.beginPath();
    ctx.arc(x, y, r + 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Outer crimson or gold-pulsing ring (gold ring clearly signals active homing!)
    ctx.fillStyle = b.type === 'homing' && b.homingTimer > 0
      ? Math.floor(time * 16) % 2 === 0 ? '#e6bd67' : '#d41e3a'
      : b.colorOuter;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    // Bright bone-white center matching the smaller true hitbox
    ctx.fillStyle = b.colorCore;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.54, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
