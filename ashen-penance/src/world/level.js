import { drawAdditiveGlow, drawVolumetricShaft, drawArenaFloorSigil } from '../core/gfx.js';

/**
 * Procedural Multi-Tier Gothic Cathedral & Boss Arena Composer (5 Floors / Этажей).
 * Each floor spans 3 vertical stories (Tier 3: y=248, Tier 2: y=388, Tier 1: y=528)
 * inside a 3200x600 world with fewer, deliberate corridor guards and dedicated spike-pogo routes.
 *
 * Palette: Obsidian (#09080e..#231f2e), Crimson (#7a1022..#d41e3a),
 *          Bone (#d8cfc0..#f0e9dc), Tarnished Gold (#7a5c28..#cca352).
 */

const STAGE_META = Object.freeze({
  1: {
    zoneTitle: 'ВРАТА УЗНИКОВ',
    zoneSubtitle: 'Остров Фанатиков • Этаж I',
    arenaTitle: 'АРЕНА СУДИЛИЩА',
    sky: ['#07060b', '#110c15', '#180c13'],
  },
  2: {
    zoneTitle: 'НЕФ СОБОРА',
    zoneSubtitle: 'Хор Мутаций • Этаж II',
    arenaTitle: 'АЛТАРЬ ХОРА',
    sky: ['#090611', '#170c1b', '#220e17'],
  },
  3: {
    zoneTitle: 'КРИПТА КОСТЕЙ',
    zoneSubtitle: 'Костница Еретиков • Этаж III',
    arenaTitle: 'СКЛЕП МОЩЕЙ',
    sky: ['#0a0809', '#191112', '#261414'],
  },
  4: {
    zoneTitle: 'БАШНЯ ЕРЕСИ',
    zoneSubtitle: 'Шпиль Инквизиции • Этаж IV',
    arenaTitle: 'ВЕРШИНА ШПИЛЯ',
    sky: ['#060711', '#101024', '#1f0d1c'],
  },
  5: {
    zoneTitle: 'ТРОН ПЕПЛА',
    zoneSubtitle: 'Святилище Первородного Огня • Этаж V (Финал)',
    arenaTitle: 'ТРОН ПЕРВОРОДНОГО ПЕПЛА',
    sky: ['#0d0608', '#1d0b10', '#2e1114'],
  },
});

export class Level {
  /**
   * @param {number} [stageIndex=1]  1..5
   */
  constructor(stageIndex = 1) {
    this.stageIndex = Math.max(1, Math.min(5, stageIndex));
    this.width = 3200;
    this.height = 600;
    this.floorY = 528;
    this.pitY = 612;
    this.spawn = { x: 76, y: 496 };

    this.arenaCameraX = 2560;
    this.arenaCameraY = 240;
    this.arenaTriggerX = 2596;
    this.arena = { left: 2564, right: 3168, top: 264, bottom: 528 };
    this.arenaActive = false;
    this.gateCloseProgress = 0; // 0 = open, 1 = slammed shut

    const meta = STAGE_META[this.stageIndex] || STAGE_META[1];
    this.zoneTitle = meta.zoneTitle;
    this.zoneSubtitle = meta.zoneSubtitle;
    this.arenaTitle = meta.arenaTitle;
    this.skyColors = meta.sky;

    /** @type {Array<{x:number,y:number,w:number,h:number,oneWay?:boolean,unsafe?:boolean,active?:boolean,isGate?:boolean,style?:string}>} */
    this.solids = [];
    /** @type {Array<{x:number,y:number,w:number,h:number,damage:number}>} */
    this.spikes = [];
    /** @type {Array<object>} */
    this.enemySpawns = [];
    /** @type {Array<{x:number,y:number,len:number,phase:number,hasCage?:boolean}>} */
    this.chains = [];
    /** @type {Array<{x:number,y:number,phase:number}>} */
    this.braziers = [];
    /** @type {Array<{x:number,y:number,len:number,phase:number,color:string}>} */
    this.banners = [];
    /** @type {Array<{x:number,y:number,phase:number}>} */
    this.candles = [];
    /** @type {Array<{x:number,y:number,w:number,h:number,color:string}>} */
    this.stainedWindows = [];
    /** @type {Array<{x:number,y:number,vx:number,vy:number,size:number,alpha:number,isEmber:boolean}>} */
    this.ambientAsh = [];

    this.gateSolid = null;
    this.bossSpawn = { x: 2916, y: 528 };
    this.pogoHintPos = null;
    this.hellMode = false;

    this._buildGeometry();
    this._buildDecorations();
    this._initAmbientAsh(64);
  }

  reset() {
    this.arenaActive = false;
    this.hellMode = false;
    this.gateCloseProgress = 0;
    if (this.gateSolid) {
      this.gateSolid.active = false;
    }
  }

  /**
   * Transform the Final Sanctum into the Burning Abyss of Hell for the True Final Boss!
   */
  enterHellMode() {
    this.hellMode = true;
    this.arenaActive = true;
    this.gateCloseProgress = 1;
    if (this.gateSolid) this.gateSolid.active = true;
    this.skyColors = ['#180204', '#380509', '#5e0e08'];
    this.arenaTitle = 'БЕЗДНА ПЕРВОРОДНОГО АДА';
    // Turn all ambient ash into raging rising hellfire embers!
    for (let i = 0; i < this.ambientAsh.length; i++) {
      const p = this.ambientAsh[i];
      p.isEmber = true;
      p.vy = -26 - Math.random() * 44;
      p.vx = (Math.random() - 0.5) * 24;
      p.alpha = 0.55 + Math.random() * 0.4;
    }
  }

  /**
   * Lock the arena behind the player once they enter the bottom-right Boss Gate threshold.
   * @param {object} player
   * @param {object} effects
   * @returns {boolean} True on the exact tick the arena activates.
   */
  tryActivateArena(player, effects) {
    if (this.arenaActive) return false;
    if (player.x >= this.arenaTriggerX && player.y + player.h >= this.arena.top) {
      this.arenaActive = true;
      if (this.gateSolid) {
        this.gateSolid.active = true;
      }
      effects.shakeCamera(6.5, 0.3);
      effects.spawnBurst(this.gateSolid.x + 10, this.floorY - 2, 14, '#9c9284', 85);
      effects.audio.playGateSlam();
      return true;
    }
    return false;
  }

  update(dt, cameraX, cameraY = 0) {
    if (this.arenaActive && this.gateCloseProgress < 1) {
      this.gateCloseProgress = Math.min(1, this.gateCloseProgress + dt * 7.5);
    }

    // Wrap ambient ash particles around active camera viewport (zero allocations)
    for (let i = 0; i < this.ambientAsh.length; i++) {
      const p = this.ambientAsh[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.y > cameraY + 372) {
        p.y = cameraY - 8;
        p.x = cameraX + Math.random() * 680 - 20;
      } else if (p.y < cameraY - 12) {
        p.y = cameraY + 368;
        p.x = cameraX + Math.random() * 680 - 20;
      }

      if (p.x < cameraX - 40) {
        p.x = cameraX + 680;
      } else if (p.x > cameraX + 680) {
        p.x = cameraX - 30;
      }
    }
  }

  _addOuterBoundsAndArena(arenaLedges) {
    // World outer walls, roof, and boss sanctum ceiling divider
    this.solids.push(
      { x: 0, y: 0, w: 32, h: this.height, style: 'wall' },
      { x: 0, y: 0, w: this.width, h: 24, style: 'ceiling' },
      { x: 3168, y: 0, w: 32, h: this.height, style: 'wall' },
      // Seal upper space above the Boss Gate so players enter cleanly through the gate arch
      { x: 2544, y: 24, w: 20, h: 216, style: 'wall' },
      { x: 2544, y: 240, w: 656, h: 24, style: 'ceiling' },
      // Boss Arena floor (y = 528)
      { x: 2540, y: 528, w: 628, h: 96, style: 'arena' },
      ...arenaLedges
    );

    this.gateSolid = {
      x: 2544,
      y: 264,
      w: 20,
      h: 264,
      active: false,
      isGate: true,
      style: 'gate',
    };
    this.solids.push(this.gateSolid);
  }

  _buildGeometry() {
    this.solids = [];
    this.spikes = [];
    this.enemySpawns = [];
    this.pogoHintPos = null;

    if (this.stageIndex === 1) this._buildStage1();
    else if (this.stageIndex === 2) this._buildStage2();
    else if (this.stageIndex === 3) this._buildStage3();
    else if (this.stageIndex === 4) this._buildStage4();
    else this._buildStage5();
  }

  /**
   * Floor 1: ВРАТА УЗНИКОВ — 3-story prison citadel with lower crypt, mid gallery,
   * optional upper belfry overpass, and introductory Spike-Pogo trench. (2 guards)
   */
  _buildStage1() {
    this.spawn = { x: 76, y: 496 };
    this.pogoHintPos = { x: 1684, y: 528 };

    this.solids.push(
      // --- Tier 1 Entry & Lower Crypt (y=528) ---
      { x: 32, y: 528, w: 580, h: 96, style: 'stone' },
      // Gothic staircase up to Tier 2 (y=388)
      { x: 290, y: 480, w: 84, h: 12, oneWay: true, style: 'ledge' },
      { x: 400, y: 432, w: 88, h: 12, oneWay: true, style: 'ledge' },

      // --- Tier 2 Mid Prison Gallery (y=388) ---
      { x: 470, y: 388, w: 460, h: 16, oneWay: true, style: 'ledge' },
      // Staircase up to Tier 3 Belfry Overpass (y=248)
      { x: 650, y: 340, w: 80, h: 12, oneWay: true, style: 'ledge' },
      { x: 750, y: 292, w: 84, h: 12, oneWay: true, style: 'ledge' },

      // --- Tier 3 High Belfry Overpass (y=248) ---
      { x: 830, y: 248, w: 420, h: 16, oneWay: true, style: 'ledge' },
      { x: 1320, y: 268, w: 140, h: 14, oneWay: true, style: 'ledge' },

      // --- Lower Crypt Chasm Pillars (y=528 / 492) ---
      { x: 690, y: 500, w: 112, h: 124, style: 'pillar' },
      { x: 880, y: 472, w: 124, h: 152, style: 'pillar' },
      { x: 1080, y: 528, w: 300, h: 96, style: 'stone' },

      // --- Mid-Right Descent Terrace (connects Tier 3 & Tier 1) ---
      { x: 1160, y: 388, w: 280, h: 16, oneWay: true, style: 'ledge' },
      { x: 1460, y: 444, w: 96, h: 12, oneWay: true, style: 'ledge' },

      // --- Zone 3: Spike-Pogo Trench (x: 1520..2160) ---
      { x: 1520, y: 528, w: 220, h: 96, style: 'stone' },
      { x: 1740, y: 528, w: 268, h: 96, unsafe: true, style: 'stone' },
      { x: 1832, y: 454, w: 84, h: 12, oneWay: true, style: 'ledge' },
      { x: 2008, y: 528, w: 532, h: 96, style: 'stone' },
      // High bonus watch-balcony before Boss Gate
      { x: 2150, y: 428, w: 160, h: 12, oneWay: true, style: 'ledge' }
    );

    this.spikes.push({ x: 1744, y: 514, w: 260, h: 14, damage: 20 });

    // Only 2 deliberate corridor guards!
    this.enemySpawns.push(
      { type: 'penitent', x: 680, floorY: 388, minX: 484, maxX: 910 },
      { type: 'bell_husk', x: 1510, y: 348 }
    );

    this._addOuterBoundsAndArena([
      { x: 2640, y: 472, w: 96, h: 12, oneWay: true, style: 'ledge' },
      { x: 2992, y: 472, w: 96, h: 12, oneWay: true, style: 'ledge' },
    ]);
  }

  /**
   * Floor 2: НЕФ СОБОРА — Start high in the Tier 3 Choir Loft and descend through
   * grand multi-story balconies & mid-air Spike-Pogo galleries. (2 guards)
   */
  _buildStage2() {
    this.spawn = { x: 84, y: 216 };

    this.solids.push(
      // --- Tier 3 Choir Loft Start (y=248) ---
      { x: 32, y: 248, w: 460, h: 20, style: 'stone' },
      { x: 560, y: 264, w: 180, h: 16, oneWay: true, style: 'ledge' },
      { x: 820, y: 248, w: 240, h: 16, oneWay: true, style: 'ledge' },

      // --- Tier 2 Nave Galleries (y=388) ---
      { x: 120, y: 388, w: 320, h: 16, oneWay: true, style: 'ledge' },
      { x: 520, y: 388, w: 440, h: 16, oneWay: true, style: 'ledge' },
      // Tier 2 Spike-Pogo Gallery!
      { x: 1040, y: 388, w: 120, h: 20, style: 'stone' },
      { x: 1160, y: 388, w: 220, h: 20, unsafe: true, style: 'stone' },
      { x: 1380, y: 388, w: 240, h: 20, style: 'stone' },
      { x: 1236, y: 314, w: 72, h: 12, oneWay: true, style: 'ledge' },

      // --- Tier 1 Lower Nave & Chasm (y=528) ---
      { x: 32, y: 528, w: 620, h: 96, style: 'stone' },
      { x: 460, y: 468, w: 96, h: 12, oneWay: true, style: 'ledge' },
      { x: 740, y: 500, w: 140, h: 124, style: 'pillar' },
      { x: 960, y: 528, w: 680, h: 96, style: 'stone' },
      // Stairs connecting Tier 1 -> Tier 2
      { x: 1000, y: 472, w: 80, h: 12, oneWay: true, style: 'ledge' },
      { x: 1060, y: 428, w: 80, h: 12, oneWay: true, style: 'ledge' },

      // --- Descent to Boss Gate via Tier 1 Spike-Pogo Pit ---
      { x: 1640, y: 528, w: 210, h: 96, unsafe: true, style: 'stone' },
      { x: 1712, y: 454, w: 76, h: 12, oneWay: true, style: 'ledge' },
      { x: 1850, y: 528, w: 690, h: 96, style: 'stone' },
      { x: 1960, y: 424, w: 140, h: 12, oneWay: true, style: 'ledge' },
      { x: 2200, y: 368, w: 160, h: 12, oneWay: true, style: 'ledge' }
    );

    this.spikes.push(
      { x: 1164, y: 374, w: 212, h: 14, damage: 20 },
      { x: 1644, y: 514, w: 202, h: 14, damage: 20 }
    );

    // Only 2 deliberate guards!
    this.enemySpawns.push(
      { type: 'censer_acolyte', x: 1470, floorY: 388 },
      { type: 'bell_husk', x: 1980, y: 344 }
    );

    this._addOuterBoundsAndArena([
      { x: 2636, y: 464, w: 104, h: 12, oneWay: true, style: 'ledge' },
      { x: 2988, y: 464, w: 104, h: 12, oneWay: true, style: 'ledge' },
    ]);
  }

  /**
   * Floor 3: КРИПТА КОСТЕЙ — Vertical 3-story Ossuary Tower climb -> high rafters ->
   * chained Spike-Pogo descent into the Crypt Sanctum. (3 guards)
   */
  _buildStage3() {
    this.spawn = { x: 76, y: 496 };

    this.solids.push(
      // --- Tier 1 Crypt Entry (y=528) ---
      { x: 32, y: 528, w: 540, h: 96, style: 'stone' },
      // Vertical 3-Story Ossuary Tower Shaft (x: 420..880)
      { x: 460, y: 476, w: 96, h: 12, oneWay: true, style: 'ledge' },
      { x: 610, y: 428, w: 104, h: 12, oneWay: true, style: 'ledge' },
      { x: 440, y: 380, w: 120, h: 12, oneWay: true, style: 'ledge' },
      { x: 620, y: 332, w: 104, h: 12, oneWay: true, style: 'ledge' },
      { x: 470, y: 284, w: 108, h: 12, oneWay: true, style: 'ledge' },

      // --- Tier 3 High Ossuary Rafters (y=248) ---
      { x: 620, y: 248, w: 460, h: 18, style: 'stone' },
      { x: 1160, y: 248, w: 180, h: 16, oneWay: true, style: 'ledge' },
      { x: 1420, y: 268, w: 220, h: 16, oneWay: true, style: 'ledge' },

      // --- Lower Crypt Alternate Path (y=528) ---
      { x: 640, y: 528, w: 180, h: 96, unsafe: true, style: 'stone' },
      { x: 820, y: 528, w: 240, h: 96, style: 'stone' },
      { x: 1140, y: 496, w: 140, h: 128, style: 'pillar' },
      { x: 1360, y: 528, w: 280, h: 96, style: 'stone' },

      // --- Tier 2 Mid Ossuary Bridge (y=388) ---
      { x: 960, y: 388, w: 440, h: 16, oneWay: true, style: 'ledge' },
      { x: 1520, y: 388, w: 220, h: 18, style: 'stone' },

      // --- Final Crypt Spike-Pogo Hall (y=528) ---
      { x: 1640, y: 528, w: 228, h: 96, unsafe: true, style: 'stone' },
      { x: 1718, y: 452, w: 72, h: 12, oneWay: true, style: 'ledge' },
      { x: 1868, y: 528, w: 180, h: 96, style: 'stone' },
      { x: 2048, y: 528, w: 196, h: 96, unsafe: true, style: 'stone' },
      { x: 2244, y: 528, w: 296, h: 96, style: 'stone' }
    );

    this.spikes.push(
      { x: 644, y: 514, w: 172, h: 14, damage: 20 },
      { x: 1644, y: 514, w: 220, h: 14, damage: 20 },
      { x: 2052, y: 514, w: 188, h: 14, damage: 20 }
    );

    // 3 deliberate guards spread across 3 tiers
    this.enemySpawns.push(
      { type: 'penitent', x: 820, floorY: 248, minX: 636, maxX: 1056 },
      { type: 'bell_husk', x: 1280, y: 316 },
      { type: 'censer_acolyte', x: 1940, floorY: 528 }
    );

    this._addOuterBoundsAndArena([
      { x: 2624, y: 468, w: 96, h: 12, oneWay: true, style: 'ledge' },
      { x: 2816, y: 416, w: 100, h: 12, oneWay: true, style: 'ledge' },
      { x: 3008, y: 468, w: 96, h: 12, oneWay: true, style: 'ledge' },
    ]);
  }

  /**
   * Floor 4: БАШНЯ ЕРЕСИ — Dual-route Inquisition Spire with high spike-pogo rafters,
   * mid-air galleries, and a dramatic drop into the Spire Arena. (3 guards)
   */
  _buildStage4() {
    this.spawn = { x: 76, y: 356 };

    this.solids.push(
      // --- Tier 2 Spire Entry (y=388) ---
      { x: 32, y: 388, w: 380, h: 20, style: 'stone' },
      { x: 290, y: 336, w: 84, h: 12, oneWay: true, style: 'ledge' },
      { x: 390, y: 288, w: 88, h: 12, oneWay: true, style: 'ledge' },

      // --- Tier 3 High Spire Rafters with Spike-Pogo Crossing (y=248) ---
      { x: 480, y: 248, w: 260, h: 18, style: 'stone' },
      { x: 740, y: 248, w: 220, h: 18, unsafe: true, style: 'stone' },
      { x: 960, y: 248, w: 360, h: 18, style: 'stone' },
      { x: 1400, y: 264, w: 220, h: 16, oneWay: true, style: 'ledge' },
      { x: 1700, y: 248, w: 240, h: 16, oneWay: true, style: 'ledge' },

      // --- Tier 2 Mid Galleries (y=388) ---
      { x: 490, y: 388, w: 240, h: 16, oneWay: true, style: 'ledge' },
      { x: 820, y: 388, w: 340, h: 16, oneWay: true, style: 'ledge' },
      { x: 1280, y: 388, w: 320, h: 18, style: 'stone' },
      { x: 1740, y: 388, w: 260, h: 16, oneWay: true, style: 'ledge' },

      // --- Tier 1 Deep Spire Floor (y=528) ---
      { x: 32, y: 528, w: 560, h: 96, style: 'stone' },
      { x: 220, y: 468, w: 92, h: 12, oneWay: true, style: 'ledge' },
      { x: 670, y: 496, w: 120, h: 128, style: 'pillar' },
      { x: 870, y: 528, w: 340, h: 96, style: 'stone' },
      { x: 1210, y: 528, w: 240, h: 96, unsafe: true, style: 'stone' },
      { x: 1450, y: 528, w: 340, h: 96, style: 'stone' },
      { x: 1790, y: 528, w: 230, h: 96, unsafe: true, style: 'stone' },
      { x: 1872, y: 454, w: 72, h: 12, oneWay: true, style: 'ledge' },
      { x: 2020, y: 528, w: 520, h: 96, style: 'stone' }
    );

    this.spikes.push(
      { x: 744, y: 234, w: 212, h: 14, damage: 20 },
      { x: 1214, y: 514, w: 232, h: 14, damage: 20 },
      { x: 1794, y: 514, w: 222, h: 14, damage: 20 }
    );

    // 3 deliberate guards across the Spire
    this.enemySpawns.push(
      { type: 'censer_acolyte', x: 1120, floorY: 248 },
      { type: 'bell_husk', x: 1620, y: 312 },
      { type: 'penitent', x: 2200, floorY: 528, minX: 2040, maxX: 2480 }
    );

    this._addOuterBoundsAndArena([
      { x: 2630, y: 468, w: 100, h: 12, oneWay: true, style: 'ledge' },
      { x: 2816, y: 416, w: 104, h: 12, oneWay: true, style: 'ledge' },
      { x: 2998, y: 468, w: 100, h: 12, oneWay: true, style: 'ledge' },
    ]);
  }

  /**
   * Floor 5 (FINAL): ТРОН ПЕРВОРОДНОГО ПЕПЛА — Monumental 3-tier Grand Sanctum
   * culminating in the Throne of First Ash against Archbishop of Ash. (3 guards)
   */
  _buildStage5() {
    this.spawn = { x: 76, y: 356 };

    this.solids.push(
      // --- Tier 2 Entry Bridge (y=388) ---
      { x: 32, y: 388, w: 340, h: 20, style: 'stone' },
      { x: 280, y: 334, w: 88, h: 12, oneWay: true, style: 'ledge' },
      { x: 388, y: 288, w: 88, h: 12, oneWay: true, style: 'ledge' },

      // --- Tier 3 Grand Ash Bridge (y=248) ---
      { x: 480, y: 248, w: 480, h: 20, style: 'stone' },
      { x: 1040, y: 248, w: 240, h: 16, oneWay: true, style: 'ledge' },
      { x: 1360, y: 248, w: 320, h: 18, style: 'stone' },

      // --- Tier 2 Mid Sanctum Galleries (y=388) ---
      { x: 460, y: 388, w: 220, h: 18, unsafe: true, style: 'stone' },
      { x: 680, y: 388, w: 280, h: 18, style: 'stone' },
      { x: 1060, y: 388, w: 260, h: 16, oneWay: true, style: 'ledge' },
      { x: 1420, y: 388, w: 220, h: 18, unsafe: true, style: 'stone' },
      { x: 1640, y: 388, w: 260, h: 18, style: 'stone' },

      // --- Tier 1 Lower Sanctum & Final Spike-Pogo Trial (y=528) ---
      { x: 32, y: 528, w: 480, h: 96, style: 'stone' },
      { x: 240, y: 468, w: 96, h: 12, oneWay: true, style: 'ledge' },
      { x: 590, y: 492, w: 140, h: 132, style: 'pillar' },
      { x: 820, y: 528, w: 460, h: 96, style: 'stone' },
      { x: 1360, y: 492, w: 140, h: 132, style: 'pillar' },
      { x: 1580, y: 528, w: 240, h: 96, style: 'stone' },
      // Final 240px Spike-Pogo Trial right before the Throne Gate!
      { x: 1820, y: 528, w: 240, h: 96, unsafe: true, style: 'stone' },
      { x: 1904, y: 454, w: 72, h: 12, oneWay: true, style: 'ledge' },
      { x: 2060, y: 528, w: 480, h: 96, style: 'stone' }
    );

    this.spikes.push(
      { x: 464, y: 374, w: 212, h: 14, damage: 20 },
      { x: 1424, y: 374, w: 212, h: 14, damage: 20 },
      { x: 1824, y: 514, w: 232, h: 14, damage: 20 }
    );

    // 3 elite guards in the Grand Sanctum
    this.enemySpawns.push(
      { type: 'penitent', x: 720, floorY: 248, minX: 496, maxX: 940 },
      { type: 'bell_husk', x: 1520, y: 298 },
      { type: 'censer_acolyte', x: 2220, floorY: 528 }
    );

    this._addOuterBoundsAndArena([
      { x: 2618, y: 468, w: 96, h: 12, oneWay: true, style: 'ledge' },
      { x: 2814, y: 418, w: 104, h: 12, oneWay: true, style: 'ledge' },
      { x: 3014, y: 468, w: 96, h: 12, oneWay: true, style: 'ledge' },
    ]);
  }

  _buildDecorations() {
    this.stainedWindows = [
      { x: 120, y: 46, w: 64, h: 168, color: '#7a1024' },
      { x: 380, y: 46, w: 64, h: 168, color: '#6b4d1f' },
      { x: 660, y: 46, w: 72, h: 180, color: '#7a1024' },
      { x: 960, y: 46, w: 64, h: 168, color: '#5c1428' },
      { x: 1260, y: 46, w: 72, h: 180, color: '#7a1024' },
      { x: 1560, y: 46, w: 64, h: 168, color: '#6b4d1f' },
      { x: 1880, y: 46, w: 84, h: 196, color: '#8f1328' },
      { x: 2220, y: 46, w: 72, h: 180, color: '#7a1024' },
    ];

    this.chains = [
      { x: 180, y: 24, len: 130, phase: 0.2, hasCage: true },
      { x: 540, y: 24, len: 110, phase: 1.4, hasCage: false },
      { x: 880, y: 24, len: 140, phase: 2.1, hasCage: true },
      { x: 1220, y: 24, len: 120, phase: 0.7, hasCage: false },
      { x: 1580, y: 24, len: 136, phase: 2.8, hasCage: true },
      { x: 1920, y: 24, len: 150, phase: 1.1, hasCage: false },
      { x: 2300, y: 24, len: 140, phase: 0.4, hasCage: true },
      { x: 2728, y: 264, len: 94, phase: 1.9, hasCage: false },
      { x: 3036, y: 264, len: 94, phase: 2.6, hasCage: false },
    ];

    this.braziers = [
      { x: 124, y: 528, phase: 0.0 },
      { x: 540, y: 528, phase: 1.3 },
      { x: 1180, y: 528, phase: 2.2 },
      { x: 1640, y: 528, phase: 0.8 },
      { x: 2140, y: 528, phase: 1.5 },
      { x: 2496, y: 528, phase: 1.7 },
      { x: 2604, y: 528, phase: 2.5 },
      { x: 3124, y: 528, phase: 0.4 },
    ];

    // Blasphemous-style weeping crimson & obsidian cathedral banners
    this.banners = [
      { x: 260, y: 24, len: 92, phase: 0.3, color: '#7a1022' },
      { x: 640, y: 24, len: 108, phase: 1.2, color: '#5c1428' },
      { x: 1020, y: 24, len: 96, phase: 2.0, color: '#7a1022' },
      { x: 1480, y: 24, len: 112, phase: 0.9, color: '#8f1328' },
      { x: 1960, y: 24, len: 100, phase: 1.8, color: '#7a1022' },
      { x: 2380, y: 24, len: 104, phase: 2.5, color: '#8f1328' },
      { x: 2680, y: 264, len: 74, phase: 0.6, color: '#8f1328' },
      { x: 3060, y: 264, len: 74, phase: 2.1, color: '#8f1328' },
    ];

    // Flickering gothic candle clusters on stone floors & upper galleries
    this.candles = [
      { x: 170, y: 528, phase: 0.2 },
      { x: 420, y: 528, phase: 1.4 },
      { x: 910, y: 528, phase: 2.3 },
      { x: 1300, y: 528, phase: 0.7 },
      { x: 2280, y: 528, phase: 1.9 },
      { x: 2740, y: 528, phase: 1.1 },
      { x: 2990, y: 528, phase: 2.7 },
    ];
  }

  _initAmbientAsh(count) {
    this.ambientAsh.length = 0;
    for (let i = 0; i < count; i++) {
      const isEmber = i % 4 === 0;
      this.ambientAsh.push({
        x: Math.random() * 680,
        y: Math.random() * 600,
        vx: isEmber ? -6 - Math.random() * 10 : -12 - Math.random() * 14,
        vy: isEmber ? -10 - Math.random() * 14 : 8 + Math.random() * 12,
        size: isEmber ? 1.5 : 1 + Math.floor(Math.random() * 2),
        alpha: isEmber ? 0.65 : 0.28 + Math.random() * 0.25,
        isEmber,
      });
    }
  }

  /**
   * Render parallax background cathedral vaults, stained glass, and silhouettes.
   * Drawn in screen coordinates BEFORE camera world transform.
   */
  renderBackground(ctx, cameraX, time, cameraY = 0) {
    if (this.hellMode) {
      this._renderHellBackground(ctx, time);
      return;
    }

    const sky = ctx.createLinearGradient(0, 0, 0, 360);
    sky.addColorStop(0, this.skyColors[0]);
    sky.addColorStop(0.55, this.skyColors[1]);
    sky.addColorStop(1, this.skyColors[2]);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 640, 360);

    // Distant muted crimson Blood-Moon & Eclipse halo (Blasphemous / Celeste sky)
    const moonX = Math.round(480 - cameraX * 0.045);
    const moonY = Math.round(84 - cameraY * 0.08);
    drawAdditiveGlow(
      ctx,
      moonX,
      moonY,
      126,
      'rgba(185, 28, 52, 0.34)',
      'rgba(110, 16, 36, 0.14)'
    );
    ctx.fillStyle = '#c9223c';
    ctx.beginPath();
    ctx.arc(moonX, moonY, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e8b654';
    ctx.globalAlpha = 0.24;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    // Subtle dark eclipse crescent bite
    ctx.fillStyle = this.skyColors[0];
    ctx.beginPath();
    ctx.arc(moonX - 7, moonY - 3, 18, 0, Math.PI * 2);
    ctx.fill();

    // Drifting gothic storm clouds across moonlit sky (0.08x parallax)
    const cloudOffset = -((cameraX * 0.08 + time * 5.5) % 420);
    ctx.fillStyle = 'rgba(28, 18, 36, 0.32)';
    for (let cx = cloudOffset - 420; cx < 880; cx += 420) {
      ctx.fillRect(Math.round(cx), 54, 150, 14);
      ctx.fillRect(Math.round(cx + 30), 46, 95, 10);
      ctx.fillRect(Math.round(cx + 210), 96, 170, 12);
      ctx.fillRect(Math.round(cx + 245), 88, 90, 10);
    }

    // Far island fortress & cathedral spire silhouettes with distant lit amber windows (0.14x parallax)
    const farOffset = -(cameraX * 0.14) % 320;
    const farY = Math.round(-cameraY * 0.12);
    for (let base = farOffset - 320; base < 960; base += 320) {
      const bx = Math.round(base);
      ctx.fillStyle = '#0c0913';
      // Left tall belfry spire + flying buttress
      ctx.fillRect(bx + 20, 144 + farY, 44, 260);
      ctx.beginPath();
      ctx.moveTo(bx + 18, 144 + farY);
      ctx.lineTo(bx + 42, 72 + farY);
      ctx.lineTo(bx + 66, 144 + farY);
      ctx.fill();
      // Spire cross tip
      ctx.fillRect(bx + 41, 56 + farY, 2, 18);
      ctx.fillRect(bx + 37, 62 + farY, 10, 2);

      // Center grand cathedral nave silhouette
      ctx.fillRect(bx + 138, 168 + farY, 72, 240);
      ctx.beginPath();
      ctx.moveTo(bx + 148, 168 + farY);
      ctx.lineTo(bx + 174, 98 + farY);
      ctx.lineTo(bx + 200, 168 + farY);
      ctx.fill();

      // Right ruined tower
      ctx.fillRect(bx + 248, 184 + farY, 48, 220);

      // Distant warm candlelit gothic slit windows (Dead Cells atmospheric depth!)
      ctx.fillStyle = 'rgba(230, 168, 76, 0.36)';
      ctx.fillRect(bx + 39, 164 + farY, 4, 12);
      ctx.fillRect(bx + 162, 192 + farY, 4, 14);
      ctx.fillRect(bx + 182, 192 + farY, 4, 14);
      ctx.fillRect(bx + 269, 204 + farY, 3, 10);
    }

    // Midground cathedral arches, stained glass windows & volumetric god-rays (0.36x parallax)
    const midParallaxX = cameraX * 0.36;
    const midParallaxY = cameraY * 0.22;
    for (let i = 0; i < this.stainedWindows.length; i++) {
      const win = this.stainedWindows[i];
      const sx = Math.round(win.x - midParallaxX);
      const sy = Math.round(win.y - midParallaxY + 34);
      if (sx + win.w < -80 || sx > 720) continue;
      this._drawStainedGlassWindow(ctx, sx, sy, win.w, win.h, win.color, time);
      const shaftRGB = win.color === '#6b4d1f' ? '218, 166, 76' : '198, 28, 56';
      drawVolumetricShaft(ctx, sx + 8, sy + Math.round(win.w * 0.45), win.w - 16, 260, shaftRGB, 0.085, time);
    }

    // Distant obsidian stone pillars with gothic arch vaults (0.55x parallax)
    const colOffset = -(cameraX * 0.55) % 180;
    for (let cx = colOffset - 180; cx < 820; cx += 180) {
      const x = Math.round(cx);
      ctx.fillStyle = '#110e19';
      ctx.fillRect(x, 0, 26, 360);
      // Warm rim-light highlight along right edge of distant pillars
      ctx.fillStyle = '#221a2e';
      ctx.fillRect(x + 2, 0, 3, 360);
      ctx.fillStyle = 'rgba(158, 123, 56, 0.16)';
      ctx.fillRect(x + 24, 0, 2, 360);
      // Upper pointed arch corbel connecting pillars
      ctx.fillStyle = '#110e19';
      ctx.beginPath();
      ctx.moveTo(x + 26, 0);
      ctx.lineTo(x + 88, 0);
      ctx.quadraticCurveTo(x + 36, 12, x + 26, 54);
      ctx.closePath();
      ctx.fill();
    }
  }

  _renderHellBackground(ctx, time) {
    // Boiling molten blood-red hell sky
    const sky = ctx.createLinearGradient(0, 0, 0, 360);
    sky.addColorStop(0, '#120103');
    sky.addColorStop(0.42, '#2d0408');
    sky.addColorStop(0.82, '#570d08');
    sky.addColorStop(1, '#8a1e0a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 640, 360);

    // Colossal burning hellfire eclipse pulsing in center-top
    const pulse = 1 + Math.sin(time * 3.8) * 0.08;
    drawAdditiveGlow(ctx, 320, 128, 180 * pulse, 'rgba(255, 58, 28, 0.44)', 'rgba(180, 12, 24, 0.18)');
    ctx.fillStyle = '#0c0103';
    ctx.beginPath();
    ctx.arc(320, 118, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ff5228';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Inverted ruined cathedral spires & upside-down burning crosses sinking into hell!
    ctx.fillStyle = '#140307';
    const spireXs = [70, 180, 460, 565];
    for (let i = 0; i < spireXs.length; i++) {
      const sx = spireXs[i];
      ctx.fillRect(sx - 18, 0, 36, 130 + (i % 2) * 35);
      ctx.beginPath();
      ctx.moveTo(sx - 18, 130 + (i % 2) * 35);
      ctx.lineTo(sx, 188 + (i % 2) * 35);
      ctx.lineTo(sx + 18, 130 + (i % 2) * 35);
      ctx.closePath();
      ctx.fill();
      // Inverted burning crimson cross on each spire
      ctx.fillStyle = 'rgba(255, 56, 36, 0.45)';
      ctx.fillRect(sx - 1, 36, 2, 34);
      ctx.fillRect(sx - 8, 56, 16, 2);
      ctx.fillStyle = '#140307';
    }

    // Cracked magma veins glowing across the chasm wall
    ctx.strokeStyle = 'rgba(255, 118, 32, 0.35)';
    ctx.lineWidth = 1.5;
    for (let v = 0; v < 5; v++) {
      const vx = 60 + v * 130;
      ctx.beginPath();
      ctx.moveTo(vx, 280);
      ctx.lineTo(vx + Math.sin(v * 2) * 24, 210);
      ctx.lineTo(vx - 12, 160);
      ctx.stroke();
    }

    // Rising magma heat haze from bottom of hell arena
    const lavaGlow = ctx.createLinearGradient(0, 270, 0, 360);
    lavaGlow.addColorStop(0, 'rgba(255, 68, 22, 0)');
    lavaGlow.addColorStop(1, `rgba(255, 76, 18, ${(0.34 + Math.sin(time * 5) * 0.08).toFixed(3)})`);
    ctx.fillStyle = lavaGlow;
    ctx.fillRect(0, 270, 640, 90);
  }

  _drawStainedGlassWindow(ctx, x, y, w, h, mainColor, time) {
    const cx = x + w * 0.5;
    const archH = Math.round(w * 0.55);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + archH);
    ctx.quadraticCurveTo(x, y, cx, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + archH);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();

    ctx.fillStyle = mainColor;
    ctx.globalAlpha = 0.28 + Math.sin(time * 0.9 + x * 0.02) * 0.03;
    ctx.fill();

    ctx.clip();
    ctx.fillStyle = '#cca352';
    ctx.globalAlpha = 0.18;
    ctx.fillRect(cx - 5, y + 18, 10, h - 24);

    ctx.beginPath();
    ctx.arc(cx, y + archH, w * 0.24, 0, Math.PI * 2);
    ctx.fillStyle = '#d41e3a';
    ctx.globalAlpha = 0.26;
    ctx.fill();

    ctx.strokeStyle = '#0c0a11';
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, y);
    ctx.lineTo(cx, y + h);
    for (let ly = y + archH + 14; ly < y + h; ly += 26) {
      ctx.moveTo(x, ly);
      ctx.lineTo(x + w, ly);
    }
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = '#1e1a28';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + archH);
    ctx.quadraticCurveTo(x, y, cx, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + archH);
    ctx.lineTo(x + w, y + h);
    ctx.stroke();
  }

  renderWorldBack(ctx, cameraX, time, bossPhase = 1) {
    if (cameraX + 640 > 2520) {
      this._renderArenaBackdrop(ctx, time, bossPhase);
    }

    // Swaying crimson cathedral banners
    for (let i = 0; i < this.banners.length; i++) {
      const bn = this.banners[i];
      if (bn.x < cameraX - 40 || bn.x > cameraX + 680) continue;
      this._renderBanner(ctx, bn, time);
    }

    for (let i = 0; i < this.chains.length; i++) {
      const c = this.chains[i];
      if (c.x < cameraX - 40 || c.x > cameraX + 680) continue;
      this._renderChain(ctx, c, time);
    }

    if (this.pogoHintPos && cameraX + 640 > this.pogoHintPos.x - 60 && cameraX < this.pogoHintPos.x + 60) {
      this._renderPogoHintTablet(ctx, this.pogoHintPos.x, this.pogoHintPos.y, time);
    }

    // Flickering gothic candle clusters
    for (let i = 0; i < this.candles.length; i++) {
      const cd = this.candles[i];
      if (cd.x < cameraX - 40 || cd.x > cameraX + 680) continue;
      this._renderCandleCluster(ctx, cd, time);
    }

    for (let i = 0; i < this.braziers.length; i++) {
      const b = this.braziers[i];
      if (b.x < cameraX - 80 || b.x > cameraX + 720) continue;
      this._renderBrazier(ctx, b, time);
    }

    this._renderGateArchFrame(ctx, time);
  }

  _renderBanner(ctx, bn, time) {
    const x = Math.round(bn.x);
    const y = Math.round(bn.y);
    const sway = Math.sin(time * 2.1 + bn.phase) * 5;

    ctx.save();
    // Tarnished gold crossbar
    ctx.fillStyle = '#9e7b38';
    ctx.fillRect(x - 13, y, 26, 3);

    // Tattered crimson tapestry body
    ctx.fillStyle = bn.color;
    ctx.beginPath();
    ctx.moveTo(x - 10, y + 3);
    ctx.lineTo(x + 10, y + 3);
    ctx.lineTo(x + 10 + sway, y + bn.len);
    ctx.lineTo(x + sway * 0.9, y + bn.len - 14);
    ctx.lineTo(x - 10 + sway, y + bn.len);
    ctx.closePath();
    ctx.fill();

    // Darker fold shadow + gold embroidered cross
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.fillRect(x + 2, y + 3, 7, bn.len - 20);
    ctx.fillStyle = '#cca352';
    const mx = Math.round(x + sway * 0.4);
    ctx.fillRect(mx - 1, y + 18, 2, 26);
    ctx.fillRect(mx - 6, y + 26, 12, 2);
    ctx.restore();
  }

  _renderCandleCluster(ctx, cd, time) {
    const x = Math.round(cd.x);
    const y = Math.round(cd.y);
    const flicker = Math.sin(time * 16 + cd.phase) * 0.8;

    drawAdditiveGlow(ctx, x, y - 12, 34, 'rgba(245, 168, 68, 0.22)', 'rgba(180, 42, 32, 0.08)');
    const heights = [10, 15, 8];
    const offsets = [-6, 0, 6];
    for (let i = 0; i < 3; i++) {
      const cx = x + offsets[i];
      const h = heights[i];
      ctx.fillStyle = '#d8cfc0';
      ctx.fillRect(cx - 1, y - h, 3, h);
      ctx.fillStyle = '#f5d487';
      ctx.fillRect(cx, y - h - 3 - Math.round(flicker * 0.5), 2, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx, y - h - 2, 1, 1);
    }
  }

  _renderPogoHintTablet(ctx, x, floorY, time) {
    ctx.save();
    ctx.fillStyle = '#1b1624';
    ctx.fillRect(x - 30, floorY - 52, 60, 52);
    ctx.strokeStyle = '#6f5527';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x - 29.5, floorY - 51.5, 59, 51);

    const pulse = 0.72 + Math.sin(time * 3.5) * 0.22;
    ctx.globalAlpha = pulse;
    ctx.fillStyle = '#e6bd67';
    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('↓ + УДАР', x, floorY - 34);
    ctx.fillStyle = '#d8cfc0';
    ctx.font = '6px monospace';
    ctx.fillText('ОТСКОК', x, floorY - 22);
    ctx.fillText('ОТ ШИПОВ', x, floorY - 12);

    ctx.fillStyle = '#c91d36';
    ctx.fillRect(x - 1, floorY - 49, 2, 8);
    ctx.fillRect(x - 3.5, floorY - 46.5, 7, 2);
    ctx.restore();
  }

  _renderArenaBackdrop(ctx, time, bossPhase = 1) {
    const cx = 2870;
    const cy = 388;
    const hot = bossPhase >= 3 ? 1.55 : bossPhase === 2 ? 1.25 : 1.0;

    ctx.save();
    drawAdditiveGlow(
      ctx,
      cx,
      cy,
      138,
      `rgba(${bossPhase >= 2 ? '235, 34, 62' : '190, 26, 52'}, ${(0.28 * hot).toFixed(3)})`,
      'rgba(150, 96, 36, 0.14)'
    );

    // Volumetric stained-glass shafts pouring down from the Boss Rose Window
    drawVolumetricShaft(
      ctx,
      cx - 48,
      cy - 20,
      96,
      190,
      bossPhase >= 2 ? '228, 36, 68' : '195, 128, 52',
      0.095 * hot,
      time
    );

    ctx.beginPath();
    ctx.arc(cx, cy, 64, 0, Math.PI * 2);
    ctx.fillStyle = bossPhase >= 2 ? 'rgba(156, 18, 42, 0.34)' : 'rgba(122, 16, 36, 0.26)';
    ctx.fill();
    ctx.strokeStyle = '#332b42';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Inner tarnished gold rose spokes
    ctx.strokeStyle = bossPhase >= 2 ? 'rgba(230, 189, 103, 0.52)' : 'rgba(158, 123, 56, 0.42)';
    ctx.lineWidth = 1.5;
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6 + time * (bossPhase >= 2 ? 0.14 : 0.03);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14);
      ctx.lineTo(cx + Math.cos(a) * 60, cy + Math.sin(a) * 60);
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.strokeStyle = '#c91d36';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Sacred glowing floor sigil directly underneath the Boss Arena!
    if (this.arenaActive) {
      drawArenaFloorSigil(ctx, cx, this.floorY, bossPhase, time);
    }
  }

  _renderChain(ctx, c, time) {
    const sway = Math.sin(time * 1.4 + c.phase) * 5;
    const links = Math.floor(c.len / 8);

    ctx.strokeStyle = '#2d2838';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < links; i++) {
      const t = i / links;
      const lx = Math.round(c.x + sway * t * t);
      const ly = Math.round(c.y + i * 8);
      if (i % 2 === 0) {
        ctx.strokeRect(lx - 2, ly, 4, 6);
      } else {
        ctx.fillStyle = '#3d374a';
        ctx.fillRect(lx - 1, ly, 2, 6);
      }
    }

    if (c.hasCage) {
      const endX = Math.round(c.x + sway);
      const endY = Math.round(c.y + c.len);
      ctx.fillStyle = '#14111c';
      ctx.fillRect(endX - 11, endY, 22, 28);
      ctx.strokeStyle = '#332d40';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(endX - 11, endY, 22, 28);
      ctx.beginPath();
      ctx.moveTo(endX - 4, endY);
      ctx.lineTo(endX - 4, endY + 28);
      ctx.moveTo(endX + 4, endY);
      ctx.lineTo(endX + 4, endY + 28);
      ctx.stroke();
    }
  }

  _renderBrazier(ctx, b, time) {
    const x = Math.round(b.x);
    const y = Math.round(b.y);
    const flicker = Math.sin(time * 14 + b.phase) * 2 + Math.cos(time * 23 + b.phase) * 1.2;

    // Dead Cells additive dynamic firelight halo!
    drawAdditiveGlow(
      ctx,
      x,
      y - 26,
      66 + flicker * 3,
      'rgba(242, 118, 48, 0.34)',
      'rgba(182, 24, 44, 0.15)'
    );

    ctx.fillStyle = '#252130';
    ctx.fillRect(x - 2, y - 18, 4, 18);
    ctx.fillRect(x - 6, y - 3, 12, 3);
    ctx.fillStyle = '#383145';
    ctx.fillRect(x - 8, y - 22, 16, 5);
    ctx.fillStyle = '#cca352';
    ctx.fillRect(x - 7, y - 21, 14, 1);

    // Layered procedural gothic flame (crimson -> amber -> white-hot core)
    ctx.fillStyle = '#c91d36';
    ctx.beginPath();
    ctx.moveTo(x - 6, y - 22);
    ctx.lineTo(x + flicker * 0.45, y - 39 - flicker);
    ctx.lineTo(x + 6, y - 22);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#f0b84e';
    ctx.beginPath();
    ctx.moveTo(x - 3.5, y - 22);
    ctx.lineTo(x + flicker * 0.22, y - 32 - flicker * 0.65);
    ctx.lineTo(x + 3.5, y - 22);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fff9ee';
    ctx.fillRect(x - 1, y - 26, 2, 4);
  }

  _renderGateArchFrame(ctx, time) {
    const gx = this.gateSolid.x;
    const gy = this.gateSolid.y;
    const gh = this.gateSolid.h;

    ctx.fillStyle = '#1b1726';
    ctx.fillRect(gx - 8, gy, 36, gh);
    ctx.fillStyle = '#09070d';
    ctx.fillRect(gx, gy + 24, 20, gh - 24);

    ctx.fillStyle = '#9e7b38';
    ctx.fillRect(gx - 6, gy + 12, 32, 4);
    ctx.fillStyle = this.arenaActive ? '#c91d36' : '#cca352';
    ctx.fillRect(gx + 6, gy + 4, 8, 12);

    if (!this.arenaActive) {
      const pulse = 0.16 + Math.sin(time * 3.5) * 0.06;
      ctx.fillStyle = `rgba(204, 163, 82, ${pulse})`;
      ctx.fillRect(gx + 6, gy + 24, 8, gh - 24);
    }
  }

  renderGeometry(ctx, cameraX) {
    for (let i = 0; i < this.solids.length; i++) {
      const s = this.solids[i];
      if (s.x + s.w < cameraX - 24 || s.x > cameraX + 664) continue;

      if (s.isGate) {
        this._renderPortcullis(ctx, s);
        continue;
      }

      if (s.oneWay) {
        this._renderOneWayLedge(ctx, s);
      } else {
        this._renderSolidBlock(ctx, s);
      }
    }

    for (let i = 0; i < this.spikes.length; i++) {
      const sp = this.spikes[i];
      if (sp.x + sp.w < cameraX - 16 || sp.x > cameraX + 656) continue;
      this._renderSpikes(ctx, sp);
    }

    for (let i = 0; i < this.ambientAsh.length; i++) {
      const p = this.ambientAsh[i];
      ctx.fillStyle = p.isEmber
        ? `rgba(232, 86, 56, ${p.alpha})`
        : `rgba(216, 207, 192, ${p.alpha})`;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
  }

  _renderSolidBlock(ctx, s) {
    const x = Math.round(s.x);
    const y = Math.round(s.y);
    const w = Math.round(s.w);
    const h = Math.round(s.h);

    ctx.fillStyle = '#14111c';
    ctx.fillRect(x, y, w, h);

    // Weathered Blasphemous carved masonry blocks with subtle highlight bevels & dark mortar
    const brickW = 24;
    const brickH = 14;
    for (let row = 0; row * brickH < h; row++) {
      const by = y + row * brickH;
      const offset = (row % 2) * 12;
      for (let bx = x + offset; bx < x + w; bx += brickW) {
        const bw = Math.min(brickW - 2, x + w - bx);
        const bh = Math.min(brickH - 2, y + h - by);
        if (bw > 2 && bh > 2) {
          // Deterministic per-brick shade variation so stonework feels hand-carved
          const hash = ((bx * 31 + by * 17) >>> 0) % 5;
          ctx.fillStyle = hash === 0 ? '#241f33' : hash === 1 ? '#1a1626' : '#1f1b2c';
          ctx.fillRect(bx + 1, by + 1, bw, bh);
          if (hash === 0 && bw > 6) {
            // Subtle warm top-left stone bevel highlight
            ctx.fillStyle = 'rgba(216, 207, 192, 0.08)';
            ctx.fillRect(bx + 1, by + 1, bw, 1);
          }
          if (hash === 3 && bw > 10 && bh > 8) {
            // Tiny weathered stone crack
            ctx.fillStyle = '#0d0a13';
            ctx.fillRect(bx + 5, by + 3, 1, 5);
            ctx.fillRect(bx + 6, by + 6, 3, 1);
          }
        }
      }
    }

    // Embedded ossuary bone relief niches on tall stone pillars
    if (s.style === 'pillar' && w >= 80 && h >= 80) {
      const midX = Math.round(x + w * 0.5);
      ctx.fillStyle = '#0c0912';
      ctx.fillRect(midX - 10, y + 22, 20, 26);
      ctx.strokeStyle = '#3c344f';
      ctx.lineWidth = 1;
      ctx.strokeRect(midX - 10.5, y + 22.5, 21, 25);
      // Carved skull silhouette inside alcove
      ctx.fillStyle = '#bfb4a2';
      ctx.fillRect(midX - 4, y + 30, 8, 7);
      ctx.fillStyle = '#0c0912';
      ctx.fillRect(midX - 3, y + 32, 2, 2);
      ctx.fillRect(midX + 1, y + 32, 2, 2);
    }

    ctx.fillStyle = '#332c45';
    ctx.fillRect(x, y, 2, h);
    ctx.fillRect(x + w - 2, y, 2, h);

    if (s.style !== 'ceiling' && s.style !== 'wall') {
      // Crisp high-contrast walkable surface (Celeste readability + Blasphemous gold trim!)
      ctx.fillStyle = s.unsafe ? '#6b1224' : '#e0d6c5';
      ctx.fillRect(x, y, w, 2);
      ctx.fillStyle = s.unsafe ? '#470c18' : '#b8ad9c';
      ctx.fillRect(x, y + 2, w, 1);
      ctx.fillStyle = s.unsafe ? '#2e0810' : '#8a682d';
      ctx.fillRect(x, y + 3, w, 2);

      if (s.style === 'arena') {
        ctx.fillStyle = this.hellMode ? '#ff3b1f' : '#a8162c';
        ctx.fillRect(x + 28, y + 1, w - 56, 2);
        ctx.fillStyle = this.hellMode ? '#ffd266' : '#e6bd67';
        ctx.fillRect(x + 26, y + 1, 2, 2);
        ctx.fillRect(x + w - 28, y + 1, 2, 2);
        if (this.hellMode) {
          // Glowing brimstone cracks along the hell floor!
          ctx.fillStyle = 'rgba(255, 86, 28, 0.55)';
          for (let fx = x + 36; fx < x + w - 36; fx += 64) {
            ctx.fillRect(fx, y + 4, 18, 2);
            ctx.fillRect(fx + 8, y + 6, 3, 12);
          }
        }
      }
    } else if (s.style === 'ceiling') {
      ctx.fillStyle = '#322b42';
      ctx.fillRect(x, y + h - 3, w, 3);
      ctx.fillStyle = '#5c4824';
      ctx.fillRect(x, y + h - 1, w, 1);
    }
  }

  _renderOneWayLedge(ctx, s) {
    const x = Math.round(s.x);
    const y = Math.round(s.y);
    const w = Math.round(s.w);
    const h = Math.round(s.h);

    ctx.fillStyle = '#1d1828';
    ctx.fillRect(x, y, w, h);

    // Bright bone-white walkable rim (instant Celeste platform clarity!)
    ctx.fillStyle = '#f0e9dc';
    ctx.fillRect(x, y, w, 2);
    ctx.fillStyle = '#cca352';
    ctx.fillRect(x + 1, y + 2, w - 2, 2);
    ctx.fillStyle = '#6f5527';
    ctx.fillRect(x + 2, y + 4, w - 4, 1);

    // Ornate wrought-iron gothic balustrade arches underneath
    ctx.fillStyle = '#342d45';
    ctx.fillRect(x + 4, y + h, 5, 6);
    ctx.fillRect(x + w - 9, y + h, 5, 6);
    ctx.fillStyle = '#9e7b38';
    ctx.fillRect(x + 5, y + h + 1, 3, 2);
    ctx.fillRect(x + w - 8, y + h + 1, 3, 2);

    ctx.strokeStyle = 'rgba(158, 123, 56, 0.35)';
    ctx.lineWidth = 1;
    for (let ax = x + 12; ax + 16 <= x + w - 8; ax += 20) {
      ctx.beginPath();
      ctx.arc(ax + 8, y + h + 1, 7, 0, Math.PI, false);
      ctx.stroke();
    }
  }

  /**
   * Dead Cells-style Foreground Parallax Depth Layer (drifting dark cathedral eaves & abyssal mist).
   * Drawn in screen coordinates AFTER world space so it frames the screen without obscuring gameplay!
   */
  renderForeground(ctx, cameraX, time) {
    // 1. Subtle drifting abyssal ground mist along the bottom 38px
    ctx.save();
    const mist = ctx.createLinearGradient(0, 322, 0, 360);
    mist.addColorStop(0, 'rgba(12, 8, 18, 0)');
    mist.addColorStop(1, 'rgba(18, 8, 16, 0.36)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 322, 640, 38);

    // 2. Fast-parallax foreground gothic arch silhouettes at top corners (1.22x parallax, non-intrusive)
    const fgOffset = -(cameraX * 1.22) % 440;
    ctx.fillStyle = '#06040a';
    for (let fx = fgOffset - 440; fx < 880; fx += 440) {
      const rx = Math.round(fx);
      // Thin dark foreground top eaves + hanging iron hook silhouette
      ctx.beginPath();
      ctx.moveTo(rx, 0);
      ctx.lineTo(rx + 46, 0);
      ctx.lineTo(rx + 18, 16);
      ctx.lineTo(rx, 26);
      ctx.closePath();
      ctx.fill();

      // Bottom silhouette stone cornice nib (only bottom 14px!)
      ctx.fillRect(rx + 210, 348, 36, 12);
    }

    // 3. Drifting foreground dust motes catching light (1.15x parallax)
    const moteBase = -(cameraX * 1.15) % 640;
    ctx.fillStyle = 'rgba(245, 224, 175, 0.26)';
    for (let i = 0; i < 10; i++) {
      const mx = ((moteBase + i * 73 + time * (8 + (i % 3) * 4)) % 640 + 640) % 640;
      const my = (i * 41 + Math.sin(time * 0.9 + i) * 18 + 360) % 360;
      ctx.fillRect(Math.round(mx), Math.round(my), 2, 2);
    }
    ctx.restore();
  }

  _renderSpikes(ctx, sp) {
    const toothW = 10;
    const count = Math.floor(sp.w / toothW);
    const baseY = Math.round(sp.y + sp.h);
    const tipY = Math.round(sp.y);

    ctx.fillStyle = '#241b24';
    ctx.fillRect(Math.round(sp.x), baseY - 3, Math.round(sp.w), 3);

    for (let i = 0; i < count; i++) {
      const tx = Math.round(sp.x + i * toothW);
      const mid = tx + toothW * 0.5;

      ctx.beginPath();
      ctx.moveTo(tx + 1, baseY - 2);
      ctx.lineTo(mid, tipY);
      ctx.lineTo(tx + toothW - 1, baseY - 2);
      ctx.closePath();
      ctx.fillStyle = '#473e4d';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(mid - 2.5, tipY + 6);
      ctx.lineTo(mid, tipY);
      ctx.lineTo(mid + 2.5, tipY + 6);
      ctx.closePath();
      ctx.fillStyle = '#c91d36';
      ctx.fill();

      ctx.fillStyle = '#f5efe4';
      ctx.fillRect(Math.round(mid) - 1, tipY, 2, 3);
    }
  }

  _renderPortcullis(ctx, s) {
    const dropHeight = Math.round(s.h * this.gateCloseProgress);
    const visibleHeight = Math.max(24, dropHeight);
    const x = Math.round(s.x);
    const y = Math.round(s.y);

    ctx.fillStyle = '#282334';
    ctx.fillRect(x + 2, y, 4, visibleHeight);
    ctx.fillRect(x + 8, y, 4, visibleHeight);
    ctx.fillRect(x + 14, y, 4, visibleHeight);

    ctx.fillStyle = '#3b344a';
    for (let cy = y + 18; cy < y + visibleHeight - 6; cy += 36) {
      ctx.fillRect(x, cy, s.w, 5);
      ctx.fillStyle = '#cca352';
      ctx.fillRect(x + 3, cy + 2, 2, 2);
      ctx.fillRect(x + 15, cy + 2, 2, 2);
      ctx.fillStyle = '#3b344a';
    }

    ctx.fillStyle = '#d8cfc0';
    ctx.fillRect(x + 3, y + visibleHeight - 3, 2, 5);
    ctx.fillRect(x + 9, y + visibleHeight - 3, 2, 5);
    ctx.fillRect(x + 15, y + visibleHeight - 3, 2, 5);
  }
}
