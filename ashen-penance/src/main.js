import { Engine } from './core/engine.js';
import { Input } from './core/input.js';
import { aabbIntersects, clamp } from './core/physics.js';
import { SoundFX } from './core/audio.js';
import { BulletManager } from './core/bullets.js';
import { Player } from './entities/player.js';
import { createEnemiesFromSpawns } from './entities/enemies.js';
import { Level } from './world/level.js';
import { createBossForStage, FLOOR_BOSS_POOLS, TOTAL_FLOORS } from './bosses/bossRegistry.js';
import { HellSkeletonDemon } from './bosses/hellSkeletonDemon.js';
import { drawAdditiveGlow } from './core/gfx.js';
import { HUD } from './ui/hud.js';

const VIEW_WIDTH = 640;
const VIEW_HEIGHT = 360;
const MAX_PARTICLES = 320;
const MAX_SHOCKRINGS = 20;
const MAX_BLOOD_STAINS = 54;
const MAX_DPR = 2;
const FINAL_STAGE = TOTAL_FLOORS;
const RECORDS_KEY = 'ashen_penance_records_v1';

const RELIC_POOL = Object.freeze([
  {
    id: 'heretic_blade',
    name: 'Клинок Еретика',
    shortLabel: '+35% УРОН',
    desc: '+35% к урону ближней атаки (комбо бьёт заметно сильнее).',
  },
  {
    id: 'ashen_wings',
    name: 'Крылья Пепла',
    shortLabel: '2× ПРЫЖОК',
    desc: 'Открывает двойной прыжок в воздухе для манёвров над пулями.',
  },
  {
    id: 'shadow_oath',
    name: 'Клятва Тени',
    shortLabel: '-35% КД РЫВКА',
    desc: 'Сокращает перезарядку рывка с 0.60 с до 0.39 с.',
  },
  {
    id: 'penance_chalice',
    name: 'Чаша Покаяния',
    shortLabel: '+35 HP',
    desc: 'Увеличивает максимальный запас здоровья на +35 и полностью исцеляет.',
  },
  {
    id: 'blood_censer',
    name: 'Кадило Крови',
    shortLabel: 'ВАМПИРИЗМ',
    desc: 'Каждый 4-й удар мечом по врагу или боссу восстанавливает +6 HP.',
  },
  {
    id: 'crimson_crest',
    name: 'Багровый Гребень',
    shortLabel: 'ГРАЦИЯ +75%',
    desc: 'Рывок сквозь пулю или луч усиливает следующий удар мечом на +75%.',
  },
  {
    id: 'martyr_flask',
    name: 'Фляга Мученика',
    shortLabel: '+2 ФЛЯГИ',
    desc: 'Увеличивает запас Фляги Пепла на +2 заряда и мгновенно пополняет их.',
  },
  {
    id: 'thorn_crown',
    name: 'Терновый Венец',
    shortLabel: 'ВОЛНА ПЕПЛА',
    desc: 'Второй удар комбо выпускает пробивающую багровую волну пепла вперёд.',
  },
  {
    id: 'ossified_aegis',
    name: 'Костяной Щит',
    shortLabel: 'ЩИТ 18с',
    desc: 'Раз в 18 с полностью поглощает любой удар или снаряд без потери HP.',
  },
  {
    id: 'zealot_spurs',
    name: 'Шпоры Фанатика',
    shortLabel: '+20% БЕГ',
    desc: '+20% к скорости бега и +12% к высоте отскока от шипов и врагов.',
  },
]);

function pickRandomRelics(count = 3, ownedIds = new Set()) {
  const available = RELIC_POOL.filter((r) => !ownedIds.has(r.id));
  const pool = available.length >= count ? available.slice() : RELIC_POOL.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, count);
}

function loadRunRecords() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { bestTime: null, victories: 0, noHitClears: 0 };
    }
    const raw = window.localStorage.getItem(RECORDS_KEY);
    if (!raw) return { bestTime: null, victories: 0, noHitClears: 0 };
    const parsed = JSON.parse(raw);
    return {
      bestTime: Number.isFinite(parsed.bestTime) ? parsed.bestTime : null,
      victories: Number.isFinite(parsed.victories) ? parsed.victories : 0,
      noHitClears: Number.isFinite(parsed.noHitClears) ? parsed.noHitClears : 0,
    };
  } catch {
    return { bestTime: null, victories: 0, noHitClears: 0 };
  }
}

function saveRunRecords(records) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
    }
  } catch {
    // Ignore restricted storage errors gracefully
  }
}

class Game {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {HTMLElement|null} touchControlsEl
   * @param {HTMLElement|null} rotateOverlayEl
   * @param {HTMLElement|null} relicOverlayEl
   * @param {HTMLElement|null} relicCardsEl
   */
  constructor(canvas, touchControlsEl, rotateOverlayEl, relicOverlayEl, relicCardsEl) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.rotateOverlay = rotateOverlayEl;
    this.relicOverlay = relicOverlayEl;
    this.relicCardsEl = relicCardsEl;

    this.dpr = 1;
    this.isPortrait = false;
    this.updateCanvasResolution();

    this.input = new Input(canvas, touchControlsEl);
    this.audio = new SoundFX();
    this.bullets = new BulletManager();
    this.hud = new HUD();

    this.stageIndex = 1;
    this.runBossVariants = {};
    this.level = new Level(1);
    this.player = new Player(this.level.spawn.x, this.level.spawn.y);
    this.enemies = [];
    this.boss = null;

    this.gameState = 'playing'; // 'playing' | 'dead' | 'relic_select' | 'victory' | 'hell_transition'
    this.inHellPhase = false;
    this.hellCutscene = null;
    this.endDelayTimer = 0;
    this.pendingEndState = null;
    this.relicChoices = [];
    this.debugMode = false;
    this._debugBtnEl = touchControlsEl ? touchControlsEl.querySelector('.utility-btn-debug') : null;
    this._muteBtnEl = touchControlsEl ? touchControlsEl.querySelector('.utility-btn-mute') : null;
    this._relicKickerEl = relicOverlayEl ? relicOverlayEl.querySelector('#relic-kicker') : null;
    this._relicHeadingEl = relicOverlayEl ? relicOverlayEl.querySelector('#relic-heading') : null;
    this.records = loadRunRecords();
    this.isNewRecord = false;

    this.time = 0;
    this.runTime = 0;
    this.hitstopTimer = 0;

    // Camera state
    this.camera = {
      x: 0,
      y: 0,
      shakeIntensity: 0,
      shakeTimer: 0,
      shakeDuration: 0.001,
    };

    // Bounded gothic particle, shockring & persistent floor bloodstain pools (zero leaks)
    /** @type {Array<{kind:string,x:number,y:number,vx:number,vy:number,size:number,color:string,life:number,maxLife:number,gravity:number,angle:number,vAngle:number}>} */
    this.particles = [];
    /** @type {Array<{x:number,y:number,radius:number,maxRadius:number,color:string,life:number,maxLife:number,withCross:boolean}>} */
    this.shockrings = [];
    /** @type {Array<{x:number,y:number,w:number,alpha:number}>} */
    this.bloodStains = [];
    /** @type {Array<{x:number,y:number,angle:number,len:number,color:string,life:number,maxLife:number}>} */
    this.slashCuts = [];
    this.screenFlash = { color: '#c91d36', alpha: 0, decay: 2.2 };

    // Shared effect callbacks passed to entities & bosses
    this.effects = {
      shakeCamera: (intensity, duration) => this.shakeCamera(intensity, duration),
      triggerHitstop: (duration) => this.triggerHitstop(duration),
      spawnBurst: (x, y, count, color, speed = 110) =>
        this.spawnBurst(x, y, count, color, speed),
      spawnGothicVfx: (kind, x, y, count = 8, opts = null) =>
        this.spawnGothicVfx(kind, x, y, count, opts),
      triggerScreenFlash: (color, alpha = 0.28) => this.triggerScreenFlash(color, alpha),
      clearBullets: () => this.bullets.clearAll(this.effects.spawnBurst),
      spawnPlayerWave: (opts) => this.bullets.spawnPlayerWave(opts),
      audio: this.audio,
    };

    this.engine = new Engine({
      fixedFps: 60,
      maxFrameDt: 0.05,
      onFixedUpdate: (dt) => this.fixedUpdate(dt),
      onRender: (_alpha, paused) => this.render(paused),
      onPauseChange: () => {
        // Clear both on pause AND on resume so keys pressed during pause never misfire
        this.input.clearAll();
      },
    });

    // Unlock Web Audio and auto-resume from focus pause on user gesture (never while portrait or choosing relic)
    this.input.onUserGesture((action) => {
      this.audio.unlock();
      if (
        !this.isPortrait &&
        this.gameState !== 'relic_select' &&
        this.engine.paused &&
        this.engine.pauseReason === 'focus' &&
        action !== 'pause' &&
        action !== 'restart' &&
        action !== 'debug' &&
        action !== 'mute'
      ) {
        this.engine.setPaused(false);
      }
    });

    // Hidden Debug mode toggle (F1 on desktop, DBG utility button on touch devices)
    this.input.onActionPressed('debug', () => {
      this.debugMode = !this.debugMode;
      if (this._debugBtnEl) {
        this._debugBtnEl.classList.toggle('debug-active', this.debugMode);
      }
    });

    // Audio mute toggle (M on desktop, SFX button on touch devices)
    this.input.onActionPressed('mute', () => {
      const muted = this.audio.toggleMute();
      if (this._muteBtnEl) {
        this._muteBtnEl.classList.toggle('mute-active', muted);
      }
    });

    // Unified pause & restart actions (keyboard + touch buttons)
    this.input.onActionPressed('pause', () => {
      if (this.isPortrait || this.gameState === 'relic_select') return;
      this.engine.togglePause();
    });

    this.input.onActionPressed('restart', () => {
      if (this.isPortrait) return;
      if (this.engine.paused) {
        this.engine.setPaused(false);
      }
      if (this.gameState === 'victory' || this.gameState === 'relic_select') {
        this.startNewRun();
      } else if (this.inHellPhase) {
        // Retry directly in the Hell Arena against the True Final Boss!
        this._enterHellArena(true);
      } else {
        // Restart current floor (keeping earned relics on Floors 2..5)
        this.loadStage(this.stageIndex, this.stageIndex === 1);
      }
    });

    // Keyboard shortcuts 1 / 2 / 3 for relic selection screen (+ 1..6 floor warp while Debug F1 is active)
    this._onRelicKey = (e) => {
      if (this.isPortrait) return;
      if (this.gameState === 'relic_select') {
        if (e.code === 'Digit1' && this.relicChoices[0]) this.selectRelic(0);
        else if (e.code === 'Digit2' && this.relicChoices[1]) this.selectRelic(1);
        else if (e.code === 'Digit3' && this.relicChoices[2]) this.selectRelic(2);
        return;
      }
      if (this.debugMode) {
        if (e.code >= 'Digit1' && e.code <= 'Digit5') {
          const targetFloor = Number(e.code.slice(-1));
          this.loadStage(targetFloor, false);
        } else if (e.code === 'Digit6') {
          this.loadStage(5, false);
          this._enterHellArena(true);
        }
      }
    };
    window.addEventListener('keydown', this._onRelicKey);

    // Clicking or tapping the canvas resumes from manual or focus pause
    this._onCanvasResume = () => {
      this.audio.unlock();
      if (!this.isPortrait && this.gameState !== 'relic_select' && this.engine.paused) {
        this.engine.setPaused(false);
      }
      this.canvas.focus();
    };
    this.canvas.addEventListener('click', this._onCanvasResume);
    this.canvas.addEventListener('touchstart', this._onCanvasResume, { passive: true });

    // Responsive DPR cap + Portrait orientation pause handling
    this._onViewportChange = () => {
      this.updateCanvasResolution();
      this.checkOrientation();
    };
    window.addEventListener('resize', this._onViewportChange);
    window.addEventListener('orientationchange', this._onViewportChange);
    if (window.screen && window.screen.orientation && window.screen.orientation.addEventListener) {
      window.screen.orientation.addEventListener('change', this._onViewportChange);
    }

    this._startFromUrlOrDefault();
    this.checkOrientation();
  }

  _startFromUrlOrDefault() {
    this.startNewRun();
    if (typeof window === 'undefined' || !window.location) return;
    const params = new URLSearchParams(window.location.search);
    const stageParam = Number(params.get('stage') || params.get('floor') || 0);
    const hellParam = params.get('hell');

    if (stageParam >= 2 && stageParam <= FINAL_STAGE) {
      // Grant authentic starter relics matching progress up to the chosen floor
      const starterIds = ['heretic_blade', 'ashen_wings', 'shadow_oath', 'penance_chalice'];
      const grantCount = Math.min(starterIds.length, stageParam - 1);
      for (let i = 0; i < grantCount; i++) {
        const relic = RELIC_POOL.find((r) => r.id === starterIds[i]);
        if (relic) this.player.applyRelic(relic);
      }
      this.loadStage(stageParam, false);
    }

    if (hellParam === '1' || hellParam === 'true') {
      if (this.stageIndex !== FINAL_STAGE) {
        const starterIds = ['heretic_blade', 'ashen_wings', 'shadow_oath', 'penance_chalice'];
        for (const id of starterIds) {
          const relic = RELIC_POOL.find((r) => r.id === id);
          if (relic && !this.player.hasRelic(id)) this.player.applyRelic(relic);
        }
        this.loadStage(FINAL_STAGE, false);
      }
      this._enterHellArena(true);
    }
  }

  updateCanvasResolution() {
    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const dpr = Math.min(Math.max(1, rawDpr), MAX_DPR);
    const targetW = Math.round(VIEW_WIDTH * dpr);
    const targetH = Math.round(VIEW_HEIGHT * dpr);

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    this.dpr = dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
  }

  checkOrientation() {
    const isPortrait = window.innerHeight > window.innerWidth;
    this.isPortrait = isPortrait;

    if (this.rotateOverlay) {
      this.rotateOverlay.classList.toggle('active', isPortrait);
      this.rotateOverlay.setAttribute('aria-hidden', String(!isPortrait));
    }

    if (isPortrait) {
      this.engine.setPaused(true, 'orientation');
    } else if (this.engine.paused && this.engine.pauseReason === 'orientation') {
      this.engine.setPaused(false);
    }
  }

  start() {
    this.engine.start();
  }

  startNewRun() {
    this.runTime = 0;
    this.isNewRecord = false;
    this.runBossVariants = {};
    for (let floor = 1; floor <= FINAL_STAGE; floor++) {
      const pool = FLOOR_BOSS_POOLS[floor] || [];
      this.runBossVariants[floor] = pool.length > 1 ? Math.floor(Math.random() * pool.length) : 0;
    }
    this.player.clearRelics();
    this.player.hitsTaken = 0;
    this.loadStage(1, true);
  }

  /**
   * Load Floor 1..5 with its assigned Boss Variant (2 variants per Floor 1..4, Final Boss on Floor 5).
   * @param {number} stageIndex
   * @param {boolean} resetRunStats
   */
  loadStage(stageIndex, resetRunStats = false) {
    this._hideRelicOverlay();
    this.input.clearAll();

    this.stageIndex = stageIndex;
    this.inHellPhase = false;
    this.hellCutscene = null;
    this.level = new Level(stageIndex);
    this.bullets.clearAll();
    this.particles.length = 0;
    this.shockrings.length = 0;
    this.bloodStains.length = 0;
    this.slashCuts.length = 0;
    this.screenFlash.alpha = 0;
    this.relicChoices.length = 0;

    if (resetRunStats) {
      this.runTime = 0;
      this.time = 0;
    }

    const prevHits = this.player.hitsTaken;
    const prevPerfectDashes = this.player.perfectDashes;
    this.player.reset(this.level.spawn.x, this.level.spawn.y);
    if (!resetRunStats) {
      this.player.hitsTaken = prevHits;
      this.player.perfectDashes = prevPerfectDashes;
    }

    this.enemies = createEnemiesFromSpawns(this.level.enemySpawns);
    const variant =
      this.runBossVariants[stageIndex] !== undefined ? this.runBossVariants[stageIndex] : null;
    this.boss = createBossForStage(
      stageIndex,
      this.level.bossSpawn.x,
      this.level.bossSpawn.y,
      this.level.arena,
      variant
    );

    this.hud.reset(this.player.maxHp, this.level.zoneTitle, this.level.zoneSubtitle);

    this.gameState = 'playing';
    this.pendingEndState = null;
    this.endDelayTimer = 0;
    this.hitstopTimer = 0;

    // Frame camera immediately on the player's starting floor/tier
    this.camera.x = clamp(
      this.player.x + this.player.w * 0.5 - VIEW_WIDTH * 0.46,
      0,
      Math.max(0, this.level.width - VIEW_WIDTH)
    );
    this.camera.y = clamp(
      this.player.y + this.player.h * 0.5 - VIEW_HEIGHT * 0.56,
      0,
      Math.max(0, this.level.height - VIEW_HEIGHT)
    );
    this.camera.shakeIntensity = 0;
    this.camera.shakeTimer = 0;
  }

  destroy() {
    this.engine.stop();
    this.input.destroy();
    window.removeEventListener('keydown', this._onRelicKey);
    window.removeEventListener('resize', this._onViewportChange);
    window.removeEventListener('orientationchange', this._onViewportChange);
    if (window.screen && window.screen.orientation && window.screen.orientation.removeEventListener) {
      window.screen.orientation.removeEventListener('change', this._onViewportChange);
    }
    this.canvas.removeEventListener('click', this._onCanvasResume);
    this.canvas.removeEventListener('touchstart', this._onCanvasResume);
  }

  _openRelicSelection() {
    this.gameState = 'relic_select';
    this.input.clearAll();
    const ownedIds = new Set(this.player.relics.map((r) => r.id));
    this.relicChoices = pickRandomRelics(3, ownedIds);

    const bossName = this.boss ? this.boss.name : 'СТРАЖ ЭТАЖА';
    const nextFloorRoman = ['I', 'II', 'III', 'IV', 'V'][Math.min(4, this.stageIndex)];
    if (this._relicKickerEl) {
      this._relicKickerEl.textContent = `${bossName} ПОВЕРЖЕН • ДАР СОБОРА`;
    }
    if (this._relicHeadingEl) {
      this._relicHeadingEl.textContent =
        this.stageIndex === 4
          ? 'Выберите последнюю реликвию перед Финальным Этажом V'
          : `Выберите реликвию перед подъёмом на Этаж ${nextFloorRoman}`;
    }

    if (!this.relicOverlay || !this.relicCardsEl) {
      // Fallback if DOM overlay absent
      this.selectRelic(0);
      return;
    }

    this.relicCardsEl.innerHTML = '';
    this.relicChoices.forEach((relic, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'relic-card';
      btn.innerHTML = `
        <span class="relic-card-key">[${index + 1}] • ${relic.shortLabel}</span>
        <span class="relic-card-name">${relic.name}</span>
        <span class="relic-card-desc">${relic.desc}</span>
      `;
      btn.addEventListener('click', () => this.selectRelic(index));
      this.relicCardsEl.appendChild(btn);
    });

    this.relicOverlay.classList.add('active');
    this.relicOverlay.setAttribute('aria-hidden', 'false');
  }

  _hideRelicOverlay() {
    if (this.relicOverlay) {
      this.relicOverlay.classList.remove('active');
      this.relicOverlay.setAttribute('aria-hidden', 'true');
    }
  }

  selectRelic(index) {
    if (this.gameState !== 'relic_select') return;
    const relic = this.relicChoices[index];
    if (!relic) return;

    this.audio.unlock();
    this.audio.playVictory();
    this.player.applyRelic(relic);
    this._hideRelicOverlay();
    this.loadStage(Math.min(FINAL_STAGE, this.stageIndex + 1), false);
  }

  _onBossDefeated() {
    if (this.pendingEndState || this.gameState === 'hell_transition') return;
    if (this.stageIndex < FINAL_STAGE) {
      this.pendingEndState = 'relic_select';
      this.endDelayTimer = 0.9;
    } else if (!this.inHellPhase) {
      // Archbishop of Ash defeated -> Trigger the Double Demon-Hand Hell Abduction Cutscene!
      this._startHellTransitionCutscene();
    } else {
      // True Final Boss (HellSkeletonDemon) defeated -> TRUE VICTORY!
      this.records.victories += 1;
      if (this.player.hitsTaken === 0) {
        this.records.noHitClears += 1;
      }
      if (this.records.bestTime === null || this.runTime < this.records.bestTime) {
        this.records.bestTime = Number(this.runTime.toFixed(2));
        this.isNewRecord = true;
      }
      saveRunRecords(this.records);
      this.pendingEndState = 'victory';
      this.endDelayTimer = 1.2;
    }
  }

  _startHellTransitionCutscene() {
    this.gameState = 'hell_transition';
    this.input.clearAll();
    this.bullets.clearAll(this.effects.spawnBurst);
    this.pendingEndState = null;

    const bx = this.boss ? this.boss.x + this.boss.w * 0.5 : this.level.bossSpawn.x;
    const by = this.boss ? this.boss.y + this.boss.h * 0.5 : this.level.floorY - 40;
    if (this.boss) {
      this.boss.beingDraggedToHell = true;
      this.boss.dragOffsetY = 0;
    }
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.isDashing = false;
    this.player.attackStep = 0;

    this.hellCutscene = {
      timer: 0,
      bossX: bx,
      bossY: by,
      playerX: this.player.x + this.player.w * 0.5,
      playerStartY: this.player.y,
      bossHandProgress: 0,
      bossHandClenched: false,
      playerHandProgress: 0,
      playerHandClenched: false,
      playerGrabTriggered: false,
      fadeAlpha: 0,
    };

    this.shakeCamera(9.0, 0.5);
    this.triggerScreenFlash('#c91d36', 0.42);
    this.spawnGothicVfx('shockring', bx, this.level.floorY - 4, 2, { color: '#ff2a48', maxRadius: 130 });
    this.spawnGothicVfx('cross', bx, by, 10);
    if (this.audio && this.audio.playHellDrag) {
      this.audio.playHellDrag();
    }
  }

  _updateHellCutscene(dt) {
    const cs = this.hellCutscene;
    if (!cs) return;
    cs.timer += dt;
    const t = cs.timer;
    const floorY = this.level.floorY;

    // Beat 1 (0.0..2.25s): Giant Demon Hand bursts out, grabs Archbishop, drags him straight into Hell!
    if (t < 0.65) {
      cs.bossHandProgress = clamp(t / 0.55, 0, 1);
      if (Math.random() < 0.45) {
        this.spawnGothicVfx('blood', cs.bossX, floorY - 6, 3);
        this.spawnBurst(cs.bossX, floorY - 4, 2, '#ff6b1f', 120);
      }
    } else if (t < 1.05) {
      cs.bossHandProgress = 1;
      if (!cs.bossHandClenched) {
        cs.bossHandClenched = true;
        this.shakeCamera(8.5, 0.35);
        this.triggerScreenFlash('#ff2a48', 0.34);
        this.spawnGothicVfx('bone', cs.bossX, cs.bossY, 14);
        this.spawnGothicVfx('blood', cs.bossX, cs.bossY, 20);
        this.audio.playGateSlam();
      }
    } else if (t < 2.25) {
      const dragT = clamp((t - 1.05) / 1.15, 0, 1);
      const ease = dragT * dragT;
      cs.bossHandProgress = 1 - ease;
      if (this.boss) {
        this.boss.dragOffsetY = ease * 190;
      }
      if (Math.random() < 0.5) {
        this.spawnGothicVfx('blood', cs.bossX, floorY - 8, 3);
        this.spawnGothicVfx('cross', cs.bossX, floorY - 24, 1);
      }
    } else {
      cs.bossHandProgress = 0;
      if (this.boss) {
        this.boss.beingDraggedToHell = false;
      }
    }

    // Beat 2 (2.35..4.55s): Second Giant Demon Hand bursts beneath PLAYER and drags them into Hell!
    if (t >= 2.35) {
      if (!cs.playerGrabTriggered) {
        cs.playerGrabTriggered = true;
        cs.playerX = this.player.x + this.player.w * 0.5;
        cs.playerStartY = this.player.y;
        this.shakeCamera(9.5, 0.48);
        this.triggerScreenFlash('#c91d36', 0.38);
        this.spawnGothicVfx('shockring', cs.playerX, floorY - 4, 2, { color: '#ff3820', maxRadius: 120 });
        if (this.audio && this.audio.playHellDrag) {
          this.audio.playHellDrag();
        }
      }

      const pt = t - 2.35;
      if (pt < 0.55) {
        cs.playerHandProgress = clamp(pt / 0.5, 0, 1);
        if (Math.random() < 0.5) {
          this.spawnBurst(cs.playerX, floorY - 4, 3, '#ff6b1f', 130);
        }
      } else if (pt < 0.9) {
        cs.playerHandProgress = 1;
        if (!cs.playerHandClenched) {
          cs.playerHandClenched = true;
          this.shakeCamera(10.0, 0.4);
          this.triggerScreenFlash('#ff2438', 0.45);
          this.spawnGothicVfx('bone', cs.playerX, this.player.y, 12);
          this.audio.playGateSlam();
        }
      } else {
        const dragT = clamp((pt - 0.9) / 1.2, 0, 1);
        const ease = dragT * dragT;
        cs.playerHandProgress = 1 - ease;
        this.player.y = cs.playerStartY + ease * 175;
        cs.fadeAlpha = clamp((dragT - 0.25) / 0.75, 0, 1);
        if (Math.random() < 0.6) {
          this.spawnGothicVfx('blood', cs.playerX, floorY - 10, 4);
        }
      }
    }

    // Beat 3 (4.55s): Awaken in the Burning Abyss of Hell!
    if (t >= 4.55) {
      this._enterHellArena(false);
    }
  }

  _enterHellArena(isRetry = false) {
    this.inHellPhase = true;
    this.hellCutscene = null;
    this.gameState = 'playing';
    this.pendingEndState = null;
    this.endDelayTimer = 0;
    this.hitstopTimer = 0;
    this.input.clearAll();
    this.bullets.clearAll();
    this.particles.length = 0;
    this.shockrings.length = 0;
    this.slashCuts.length = 0;
    this.bloodStains.length = 0;

    this.level.enterHellMode();

    const spawnX = this.level.arena.left + 84;
    const spawnY = this.level.floorY - 128;
    if (isRetry) {
      const prevHits = this.player.hitsTaken;
      const prevPerfectDashes = this.player.perfectDashes;
      this.player.reset(spawnX, spawnY);
      this.player.hitsTaken = prevHits;
      this.player.perfectDashes = prevPerfectDashes;
    } else {
      // Carry over current run HP with a small mercy recovery + 1 flask refill for the True Final Boss!
      this.player.x = spawnX;
      this.player.y = spawnY;
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.isDead = false;
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 40);
      this.player.flaskCharges = Math.min(this.player.maxFlasks, this.player.flaskCharges + 1);
      this.player.damageInvulnTimer = 1.0;
    }

    this.boss = new HellSkeletonDemon(this.level.bossSpawn.x, this.level.bossSpawn.y, this.level.arena);
    this.boss.activate();

    this.camera.x = this.level.arenaCameraX;
    this.camera.y = this.level.arenaCameraY;
    this.hud.showZoneBanner('БЕЗДНА ПЕРВОРОДНОГО АДА', 'АПОФЕОЗ БЕЗДНЫ • ИСТИННЫЙ ФИНАЛ');
    this.shakeCamera(10.0, 0.45);
    this.triggerScreenFlash('#ff3818', 0.48);
    if (this.audio && this.audio.playHellDrag) {
      this.audio.playHellDrag();
    }
  }

  shakeCamera(intensity, duration) {
    if (intensity >= this.camera.shakeIntensity || this.camera.shakeTimer <= 0) {
      this.camera.shakeIntensity = intensity;
      this.camera.shakeTimer = duration;
      this.camera.shakeDuration = Math.max(0.001, duration);
    }
  }

  triggerHitstop(duration) {
    this.hitstopTimer = Math.max(this.hitstopTimer, duration);
  }

  spawnBurst(x, y, count, color, speed = 110) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) {
        this.particles.shift();
      }
      const angle = Math.random() * Math.PI * 2;
      const mag = (0.35 + Math.random() * 0.75) * speed;
      const maxLife = 0.22 + Math.random() * 0.36;
      this.particles.push({
        kind: 'square',
        x,
        y,
        vx: Math.cos(angle) * mag,
        vy: Math.sin(angle) * mag - 24,
        size: Math.random() < 0.35 ? 3 : 2,
        color,
        life: maxLife,
        maxLife,
        gravity: 340,
        angle: 0,
        vAngle: 0,
      });
    }
  }

  triggerScreenFlash(color = '#c91d36', alpha = 0.28) {
    if (alpha >= this.screenFlash.alpha) {
      this.screenFlash.color = color;
      this.screenFlash.alpha = Math.min(0.55, alpha);
    }
  }

  /**
   * Dead Cells-style crisp directional critical cut-line flashing across a struck target.
   */
  spawnSlashCut(x, y, heavy = false, empowered = false) {
    if (this.slashCuts.length >= 16) {
      this.slashCuts.shift();
    }
    this.slashCuts.push({
      x,
      y,
      angle: -0.65 + (Math.random() - 0.5) * 0.9,
      len: empowered ? 56 : heavy ? 46 : 32,
      color: empowered ? '#f5d487' : heavy ? '#ff3858' : '#fff9ee',
      life: empowered ? 0.19 : 0.14,
      maxLife: empowered ? 0.19 : 0.14,
    });
  }

  /**
   * Rich gothic visual effects: blood splatters, spinning bone shards, rising crimson/gold crosses,
   * sharp metallic pogo sparks, and expanding cathedral shockrings.
   */
  spawnGothicVfx(kind, x, y, count = 8, opts = null) {
    if (kind === 'shockring') {
      for (let i = 0; i < count; i++) {
        if (this.shockrings.length >= MAX_SHOCKRINGS) {
          this.shockrings.shift();
        }
        const maxR = (opts && opts.maxRadius ? opts.maxRadius : 78) * (1 - i * 0.22);
        const maxLife = 0.36 + i * 0.1;
        this.shockrings.push({
          x,
          y,
          radius: 8,
          maxRadius: maxR,
          color: (opts && opts.color) || (i % 2 === 0 ? '#c91d36' : '#e6bd67'),
          life: maxLife,
          maxLife,
          withCross: i === 0,
        });
      }
      return;
    }

    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) {
        this.particles.shift();
      }
      const a = Math.random() * Math.PI * 2;
      if (kind === 'blood') {
        const spd = 60 + Math.random() * 145;
        const maxLife = 0.32 + Math.random() * 0.42;
        this.particles.push({
          kind: 'blood',
          x: x + (Math.random() - 0.5) * 8,
          y: y + (Math.random() - 0.5) * 8,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 55,
          size: Math.random() < 0.4 ? 3 : 2,
          color: Math.random() < 0.35 ? '#ff2a48' : '#9c1026',
          life: maxLife,
          maxLife,
          gravity: 460,
          angle: 0,
          vAngle: 0,
        });
      } else if (kind === 'bone') {
        const spd = 75 + Math.random() * 135;
        const maxLife = 0.48 + Math.random() * 0.45;
        this.particles.push({
          kind: 'bone',
          x: x + (Math.random() - 0.5) * 10,
          y: y + (Math.random() - 0.5) * 10,
          vx: Math.cos(a) * spd,
          vy: -80 - Math.random() * 125,
          size: 5 + Math.random() * 3,
          color: Math.random() < 0.25 ? '#d8cfc0' : '#f5efe4',
          life: maxLife,
          maxLife,
          gravity: 430,
          angle: Math.random() * Math.PI * 2,
          vAngle: (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 10),
        });
      } else if (kind === 'cross') {
        const maxLife = 0.55 + Math.random() * 0.55;
        this.particles.push({
          kind: 'cross',
          x: x + (Math.random() - 0.5) * 44,
          y: y + (Math.random() - 0.5) * 34,
          vx: (Math.random() - 0.5) * 28,
          vy: -36 - Math.random() * 58,
          size: 6 + Math.random() * 6,
          color: Math.random() < 0.45 ? '#e6bd67' : '#e02844',
          life: maxLife,
          maxLife,
          gravity: -18,
          angle: (Math.random() - 0.5) * 0.2,
          vAngle: 0,
        });
      } else if (kind === 'spark') {
        const spd = 110 + Math.random() * 150;
        const maxLife = 0.16 + Math.random() * 0.18;
        this.particles.push({
          kind: 'spark',
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 35,
          size: 5 + Math.random() * 4,
          color: Math.random() < 0.5 ? '#fff9ee' : '#f5d487',
          life: maxLife,
          maxLife,
          gravity: 160,
          angle: a,
          vAngle: 0,
        });
      }
    }
  }

  fixedUpdate(dt) {
    this.time += dt;

    this._updateCameraShake(dt);
    this._updateParticles(dt);

    if (this.gameState === 'relic_select') {
      this.level.update(dt, this.camera.x, this.camera.y);
      this.input.endFixedStep();
      return;
    }

    if (this.gameState === 'hell_transition') {
      this.level.update(dt, this.camera.x, this.camera.y);
      this._updateHellCutscene(dt);
      this.hud.update(dt, this.player, this.gameState);
      this.input.endFixedStep();
      return;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.input.endFixedStep();
      return;
    }

    if (this.gameState === 'playing') {
      this.runTime += dt;
    }

    // Delayed end transition (lets player enjoy boss shatter before overlay/relic choice)
    if (this.pendingEndState) {
      this.endDelayTimer -= dt;
      if (this.endDelayTimer <= 0) {
        const next = this.pendingEndState;
        this.pendingEndState = null;
        if (next === 'relic_select') {
          this._openRelicSelection();
          this.input.endFixedStep();
          return;
        }
        this.gameState = next;
      }
    }

    // Update player
    if (this.gameState === 'playing' || this.gameState === 'dead') {
      this.player.update(dt, this.input, this.level.solids, this.effects);
    }

    // Check arena activation trigger
    if (this.gameState === 'playing' && !this.player.isDead) {
      const justActivated = this.level.tryActivateArena(this.player, this.effects);
      if (justActivated && this.boss) {
        this.bullets.clearAll();
        this.boss.activate();
        this.hud.showZoneBanner(this.level.arenaTitle, this.boss.name);
      }
    }

    // Update world, corridor enemies, boss, and pooled bullet-hell projectiles
    this.level.update(dt, this.camera.x, this.camera.y);

    const entityContext = {
      player: this.player,
      level: this.level,
      bullets: this.bullets,
      effects: this.effects,
    };

    if (!this.level.arenaActive) {
      for (let i = 0; i < this.enemies.length; i++) {
        this.enemies[i].update(dt, entityContext);
      }
    }

    if (this.boss) {
      this.boss.update(dt, entityContext);
    }

    this.bullets.update(dt, this.player, this.level, this.effects);
    this.bullets.updatePlayerWaves(
      dt,
      this.level,
      this.enemies,
      this.boss,
      this.level.arenaActive,
      this.effects,
      () => this._onBossDefeated()
    );

    if (this.gameState === 'playing' && !this.pendingEndState) {
      this._resolveCombatAndHazards();
    }

    this._updateCameraFollow(dt);
    this.hud.update(dt, this.player, this.gameState);
    this.input.endFixedStep();
  }

  _resolveCombatAndHazards() {
    const attackBox = this.player.getActiveAttackHitbox();

    // 0. Player Down-Slash Pogo vs Iron Spikes (checked BEFORE spike damage so pogo always wins!)
    if (attackBox && attackBox.attackDir === 'down') {
      for (let i = 0; i < this.level.spikes.length; i++) {
        const sp = this.level.spikes[i];
        const spikePogoBox = {
          x: sp.x - 2,
          y: sp.y - 4,
          w: sp.w + 4,
          h: sp.h + 6,
        };
        if (aabbIntersects(attackBox, spikePogoBox)) {
          const hitX = clamp(this.player.x + this.player.w * 0.5, sp.x, sp.x + sp.w);
          this.player.onPogoBounce(hitX, sp.y + 3, true, this.effects);
          break;
        }
      }
    }

    // 1. Player melee vs Corridor Enemies
    if (attackBox && !this.level.arenaActive) {
      for (let i = 0; i < this.enemies.length; i++) {
        const enemy = this.enemies[i];
        const eBox = enemy.getHitbox();
        if (eBox && aabbIntersects(attackBox, eBox)) {
          const hit = enemy.takeDamage(
            attackBox.damage,
            { swingId: attackBox.swingId, dir: attackBox.dir, step: attackBox.step },
            this.effects
          );
          if (hit) {
            const ecx = eBox.x + eBox.w * 0.5;
            const ecy = eBox.y + eBox.h * 0.5;
            this.spawnSlashCut(ecx, ecy, attackBox.step === 2, attackBox.empowered);
            this.spawnGothicVfx('blood', ecx, ecy, enemy.dead ? 16 : 7);
            if (enemy.dead) {
              this.spawnGothicVfx('bone', ecx, ecy, 8);
              this.spawnGothicVfx('cross', ecx, ecy, 3);
            }
            if (attackBox.attackDir === 'down') {
              this.player.onPogoBounce(ecx, eBox.y, false, this.effects);
            }
            this.player.onMeleeHit(ecx, this.effects);
          }
        }
      }
    }

    // 2. Corridor Enemy melee lunge vs Player
    if (!this.player.isDead && !this.level.arenaActive) {
      for (let i = 0; i < this.enemies.length; i++) {
        const atk = this.enemies[i].getAttackHitbox();
        if (atk && aabbIntersects(this.player, atk)) {
          this.player.takeDamage(atk.damage, atk.x + atk.w * 0.5, this.effects);
          break;
        }
      }
    }

    // 3. Player melee vs Active Boss
    const bossBox = this.boss ? this.boss.getHitbox() : null;
    if (attackBox && bossBox && aabbIntersects(attackBox, bossBox)) {
      const connected = this.boss.takeDamage(
        attackBox.damage,
        {
          swingId: attackBox.swingId,
          dir: attackBox.dir,
          step: attackBox.step,
        },
        this.effects
      );
      if (connected) {
        const bcx = bossBox.x + bossBox.w * 0.5;
        const bcy = bossBox.y + bossBox.h * 0.45;
        this.spawnSlashCut(bcx, bcy, attackBox.step === 2, attackBox.empowered);
        this.spawnGothicVfx('blood', bcx, bcy, attackBox.step === 2 ? 12 : 6);
        if (attackBox.step === 2 || attackBox.empowered) {
          this.spawnGothicVfx('bone', bcx, bcy, 4);
        }
        if (attackBox.attackDir === 'down') {
          this.player.onPogoBounce(bcx, bossBox.y + 6, false, this.effects);
        }
        this.player.onMeleeHit(bcx, this.effects);
        if (this.boss.defeated) {
          this.spawnGothicVfx('blood', bcx, bcy, 36);
          this.spawnGothicVfx('bone', bcx, bcy, 22);
          this.spawnGothicVfx('cross', bcx, bcy, 14);
          this.spawnGothicVfx('shockring', bcx, bcy, 3, { color: '#e6bd67', maxRadius: 140 });
          this.triggerScreenFlash('#f5d487', 0.42);
          this._onBossDefeated();
        }
      }
    }

    // 4. Boss contact/slam hitboxes vs Player
    if (!this.player.isDead && this.boss) {
      const bossAttacks = this.boss.getAttackHitboxes();
      for (let i = 0; i < bossAttacks.length; i++) {
        const atk = bossAttacks[i];
        if (aabbIntersects(this.player, atk)) {
          this.player.takeDamage(atk.damage, atk.x + atk.w * 0.5, this.effects);
          break;
        }
      }
    }

    // 5. Iron Spikes vs Player (respects dash i-frames, damage i-frames, AND down-slash pogo grace!)
    if (!this.player.isDead && this.player.pogoGraceTimer <= 0) {
      for (let i = 0; i < this.level.spikes.length; i++) {
        const sp = this.level.spikes[i];
        const hazardBox = {
          x: sp.x + 2,
          y: sp.y + 3,
          w: sp.w - 4,
          h: sp.h - 3,
        };
        if (aabbIntersects(this.player, hazardBox)) {
          this.player.takeDamage(sp.damage, sp.x + sp.w * 0.5, this.effects);
          break;
        }
      }
    }

    // 6. Abyssal Pit Fall
    if (!this.player.isDead && this.player.y > this.level.pitY) {
      this.player.handlePitFall(this.effects);
    }

    // 7. Player Death (clear active bullets/beams so death screen stays clean)
    if (this.player.isDead && !this.pendingEndState) {
      this.bullets.clearAll(this.effects.spawnBurst);
      this.pendingEndState = 'dead';
      this.endDelayTimer = 0.45;
    }
  }

  _updateCameraFollow(dt) {
    let targetX;
    let targetY;
    if (this.level.arenaActive) {
      targetX = this.level.arenaCameraX;
      targetY = this.level.arenaCameraY;
    } else {
      const lookAhead = this.player.facing * 38;
      targetX = this.player.x + this.player.w * 0.5 + lookAhead - VIEW_WIDTH * 0.46;
      targetY = this.player.y + this.player.h * 0.5 - VIEW_HEIGHT * 0.56;
    }

    targetX = clamp(targetX, 0, Math.max(0, this.level.width - VIEW_WIDTH));
    targetY = clamp(targetY, 0, Math.max(0, this.level.height - VIEW_HEIGHT));
    const lerpSpeed = this.level.arenaActive ? 5.5 : 7.5;
    this.camera.x += (targetX - this.camera.x) * Math.min(1, lerpSpeed * dt);
    this.camera.y += (targetY - this.camera.y) * Math.min(1, lerpSpeed * dt);
  }

  _updateCameraShake(dt) {
    if (this.camera.shakeTimer > 0) {
      this.camera.shakeTimer = Math.max(0, this.camera.shakeTimer - dt);
      if (this.camera.shakeTimer <= 0) {
        this.camera.shakeIntensity = 0;
      }
    }
  }

  _updateParticles(dt) {
    if (this.screenFlash.alpha > 0) {
      this.screenFlash.alpha = Math.max(0, this.screenFlash.alpha - this.screenFlash.decay * dt);
    }

    for (let i = this.shockrings.length - 1; i >= 0; i--) {
      const r = this.shockrings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.shockrings.splice(i, 1);
        continue;
      }
      const progress = 1 - r.life / r.maxLife;
      r.radius = 8 + (r.maxRadius - 8) * (1 - Math.pow(1 - progress, 2));
    }

    for (let i = this.slashCuts.length - 1; i >= 0; i--) {
      this.slashCuts[i].life -= dt;
      if (this.slashCuts[i].life <= 0) {
        this.slashCuts.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.vAngle * dt;
      p.vx *= p.kind === 'cross' ? 0.99 : 0.96;

      // Persistent crimson blood splatter on arena/corridor floor!
      const floorY = this.level ? this.level.floorY : 528;
      if (p.kind === 'blood' && p.y >= floorY && p.vy > 0) {
        if (this.bloodStains.length >= MAX_BLOOD_STAINS) {
          this.bloodStains.shift();
        }
        this.bloodStains.push({
          x: p.x,
          y: floorY,
          w: 4 + Math.random() * 9,
          alpha: 0.55 + Math.random() * 0.3,
        });
        this.particles.splice(i, 1);
      } else if (p.kind === 'bone' && p.y >= floorY - 2 && p.vy > 0) {
        // Bone fragments bounce once with a clatter on stone floor
        p.y = floorY - 2;
        p.vy = -p.vy * 0.42;
        p.vx *= 0.72;
        p.vAngle *= 0.65;
      }
    }
  }

  render(paused) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

    let shakeX = 0;
    let shakeY = 0;
    if (this.camera.shakeTimer > 0) {
      const decay = this.camera.shakeTimer / this.camera.shakeDuration;
      const mag = this.camera.shakeIntensity * decay;
      shakeX = Math.round((Math.random() * 2 - 1) * mag);
      shakeY = Math.round((Math.random() * 2 - 1) * mag);
    }

    const camX = Math.round(this.camera.x);
    const camY = Math.round(this.camera.y);

    // 1. Parallax gothic cathedral background
    this.level.renderBackground(ctx, camX, this.time, camY);

    // 2. World-space rendering
    ctx.save();
    ctx.translate(-camX + shakeX, -camY + shakeY);

    const activeBossPhase = this.boss && this.boss.active && !this.boss.defeated ? this.boss.phase : 1;
    this.level.renderWorldBack(ctx, camX, this.time, activeBossPhase);
    this.level.renderGeometry(ctx, camX);
    this._renderBloodStains(ctx, camX);

    // Corridor enemies
    for (let i = 0; i < this.enemies.length; i++) {
      this.enemies[i].render(ctx);
    }

    if (this.boss) {
      this.boss.render(ctx, this.time);
    }

    this.player.render(ctx);

    // Colossal Demon Hands during the Hell Abduction Cutscene!
    if (this.gameState === 'hell_transition' && this.hellCutscene) {
      this._renderHellCutsceneHands(ctx, this.hellCutscene);
    }

    // Bullet hell telegraphs, beams, and projectiles drawn cleanly on top of entities for 100% readability!
    this.bullets.render(ctx, camX, this.time);
    this._renderParticles(ctx);

    if (this.debugMode) {
      this._renderDebugWorld(ctx, camX);
    }

    ctx.restore();

    // 3. Dead Cells foreground parallax eaves/mist + subtle gothic vignette framing + impact flash
    this.level.renderForeground(ctx, camX, this.time);
    this._renderVignette(ctx);
    if (this.screenFlash.alpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = this.screenFlash.alpha;
      ctx.fillStyle = this.screenFlash.color;
      ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
      ctx.restore();
    }

    // Hell plunge fade-to-darkness overlay during the final beat of the abduction cutscene
    if (this.gameState === 'hell_transition' && this.hellCutscene && this.hellCutscene.fadeAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = this.hellCutscene.fadeAlpha;
      ctx.fillStyle = '#0d0103';
      ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
      ctx.restore();
    }

    // 4. Crisp HUD & Overlays
    this.hud.render(ctx, {
      player: this.player,
      bossHud: this.boss ? this.boss.getHudData() : null,
      gameState: this.gameState,
      paused,
      pauseReason: this.engine.pauseReason,
      elapsedTime: this.runTime,
      stageIndex: this.stageIndex,
      inHellPhase: this.inHellPhase,
      isTouchMode: this.input.isTouchMode,
      muted: this.audio.muted,
      records: this.records,
      isNewRecord: this.isNewRecord,
    });

    if (this.debugMode) {
      this._renderDebugHud(ctx);
    }
  }

  _renderDebugWorld(ctx, camX) {
    ctx.save();
    ctx.lineWidth = 1;

    // Green: Player hurtbox
    ctx.strokeStyle = this.player.isInvulnerable() ? '#7cffc4' : '#3dff7f';
    ctx.strokeRect(
      Math.round(this.player.x) + 0.5,
      Math.round(this.player.y) + 0.5,
      this.player.w,
      this.player.h
    );

    // Yellow: Player active melee attack hitbox
    const atk = this.player.getActiveAttackHitbox();
    if (atk) {
      ctx.strokeStyle = '#ffe84d';
      ctx.fillStyle = 'rgba(255, 232, 77, 0.18)';
      ctx.fillRect(Math.round(atk.x), Math.round(atk.y), atk.w, atk.h);
      ctx.strokeRect(Math.round(atk.x) + 0.5, Math.round(atk.y) + 0.5, atk.w, atk.h);
    }

    // Red: Corridor enemies & enemy melee hitboxes
    ctx.strokeStyle = '#ff3355';
    for (let i = 0; i < this.enemies.length; i++) {
      const eBox = this.enemies[i].getHitbox();
      if (eBox) {
        ctx.strokeRect(Math.round(eBox.x) + 0.5, Math.round(eBox.y) + 0.5, eBox.w, eBox.h);
      }
      const eAtk = this.enemies[i].getAttackHitbox();
      if (eAtk) {
        ctx.fillStyle = 'rgba(255, 51, 85, 0.25)';
        ctx.fillRect(Math.round(eAtk.x), Math.round(eAtk.y), eAtk.w, eAtk.h);
        ctx.strokeRect(Math.round(eAtk.x) + 0.5, Math.round(eAtk.y) + 0.5, eAtk.w, eAtk.h);
      }
    }

    // Red: Spikes hazard hitboxes
    for (let i = 0; i < this.level.spikes.length; i++) {
      const sp = this.level.spikes[i];
      ctx.strokeRect(Math.round(sp.x + 2) + 0.5, Math.round(sp.y + 3) + 0.5, sp.w - 4, sp.h - 3);
    }

    // Red: Boss hurtbox & contact slam hitboxes
    if (this.boss) {
      const bBox = this.boss.getHitbox();
      if (bBox) {
        ctx.strokeRect(Math.round(bBox.x) + 0.5, Math.round(bBox.y) + 0.5, bBox.w, bBox.h);
      }
      const bAttacks = this.boss.getAttackHitboxes();
      for (let i = 0; i < bAttacks.length; i++) {
        const ba = bAttacks[i];
        ctx.fillStyle = 'rgba(255, 51, 85, 0.22)';
        ctx.fillRect(Math.round(ba.x), Math.round(ba.y), ba.w, ba.h);
        ctx.strokeRect(Math.round(ba.x) + 0.5, Math.round(ba.y) + 0.5, ba.w, ba.h);
      }
    }

    // Red: Exact reduced (72%) bullet & beam hitboxes
    this.bullets.renderDebug(ctx, camX);
    ctx.restore();
  }

  _renderDebugHud(ctx) {
    const bossState = this.boss
      ? `${this.boss.id} P${this.boss.phase} [${this.boss.smState || 'idle'} / ${this.boss.stateVisual}]`
      : 'none';
    const lines = [
      `DEBUG [F1]  FPS:${this.engine.fps}  DPR:${this.dpr}`,
      `BULLETS:${this.bullets.activeBulletCount}  BEAMS:${this.bullets.activeBeamCount}  PTCL:${this.particles.length}`,
      `BOSS: ${bossState}`,
      `PLR: x=${Math.round(this.player.x)} y=${Math.round(this.player.y)} gnd=${this.player.grounded ? 1 : 0} inv=${this.player.isInvulnerable() ? 1 : 0}`,
    ];

    ctx.save();
    ctx.fillStyle = 'rgba(6, 10, 8, 0.82)';
    ctx.fillRect(10, 56, 264, 48);
    ctx.strokeStyle = 'rgba(61, 255, 127, 0.65)';
    ctx.lineWidth = 1;
    ctx.strokeRect(10.5, 56.5, 263, 47);

    ctx.font = '7px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#3dff7f';
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], 15, 66 + i * 10);
    }
    ctx.restore();
  }

  _renderHellCutsceneHands(ctx, cs) {
    const floorY = this.level.floorY;
    if (cs.bossHandProgress > 0.01) {
      this._drawGiantDemonHand(ctx, cs.bossX, floorY, cs.bossHandProgress, cs.bossHandClenched, 138);
    }
    if (cs.playerHandProgress > 0.01) {
      this._drawGiantDemonHand(ctx, cs.playerX, floorY, cs.playerHandProgress, cs.playerHandClenched, 118);
    }
  }

  _drawGiantDemonHand(ctx, x, floorY, progress, clenched, maxReach) {
    const rx = Math.round(x);
    const fy = Math.round(floorY);
    const curH = Math.round(maxReach * progress);
    const topY = fy - curH;

    ctx.save();
    // Blazing hell rift cracking open on the floor
    drawAdditiveGlow(ctx, rx, fy - 4, 64, 'rgba(255, 62, 20, 0.58)', 'rgba(180, 12, 24, 0.24)');
    ctx.fillStyle = '#0c0103';
    ctx.fillRect(rx - 34, fy - 3, 68, 8);
    ctx.fillStyle = '#ff5220';
    ctx.fillRect(rx - 28, fy - 2, 56, 3);

    // Massive skeletal demon forearm rising from Hell
    ctx.fillStyle = '#d8cfc0';
    ctx.fillRect(rx - 14, topY + 34, 9, Math.max(0, curH - 34));
    ctx.fillRect(rx + 5, topY + 34, 9, Math.max(0, curH - 34));
    // Dripping crimson tendon & chained iron cuff
    ctx.fillStyle = '#a81026';
    ctx.fillRect(rx - 16, topY + 30, 32, 9);
    ctx.fillStyle = '#2d2538';
    ctx.fillRect(rx - 18, topY + 36, 36, 6);
    ctx.fillStyle = '#e6bd67';
    ctx.fillRect(rx - 14, topY + 38, 4, 2);
    ctx.fillRect(rx + 10, topY + 38, 4, 2);

    // Giant bony palm
    ctx.fillStyle = '#f5efe4';
    ctx.fillRect(rx - 22, topY + 12, 44, 22);
    ctx.fillStyle = '#8f1024';
    ctx.fillRect(rx - 14, topY + 18, 28, 8);

    // 5 colossal clawing bone fingers (clench inward when grabbing victim!)
    for (let f = -2; f <= 2; f++) {
      const fx = rx + f * 9.5;
      const fl = f === 0 ? 30 : Math.abs(f) === 1 ? 27 : 21;
      if (clenched) {
        // Curled bone knuckles clamped tightly over the grabbed victim!
        ctx.fillStyle = '#f5efe4';
        ctx.fillRect(Math.round(fx - 3), topY + 6, 6, 16);
        ctx.fillStyle = '#c91d36';
        ctx.fillRect(Math.round(fx - 2), topY + 18, 4, 5);
      } else {
        ctx.fillStyle = '#f5efe4';
        ctx.fillRect(Math.round(fx - 2.5), topY + 12 - fl, 5, fl);
        ctx.fillStyle = '#ff2a48';
        ctx.fillRect(Math.round(fx - 2), topY + 12 - fl, 4, 5);
      }
    }
    ctx.restore();
  }

  _renderBloodStains(ctx, camX) {
    if (this.bloodStains.length === 0) return;
    ctx.save();
    for (let i = 0; i < this.bloodStains.length; i++) {
      const s = this.bloodStains[i];
      if (s.x < camX - 20 || s.x > camX + VIEW_WIDTH + 20) continue;
      ctx.globalAlpha = s.alpha;
      ctx.fillStyle = '#7a0d20';
      ctx.fillRect(Math.round(s.x - s.w * 0.5), Math.round(s.y), Math.round(s.w), 3);
      ctx.fillStyle = '#b81430';
      ctx.fillRect(Math.round(s.x - s.w * 0.3), Math.round(s.y), Math.round(s.w * 0.6), 1);
    }
    ctx.restore();
  }

  _renderParticles(ctx) {
    // 1. Expanding Gothic Shockwave Rings (with inner glowing cross!)
    for (let i = 0; i < this.shockrings.length; i++) {
      const r = this.shockrings[i];
      const alpha = clamp(r.life / r.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha * 0.78;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2.5 * alpha + 0.8;
      ctx.beginPath();
      ctx.arc(Math.round(r.x), Math.round(r.y), r.radius, 0, Math.PI * 2);
      ctx.stroke();

      if (r.withCross) {
        const cr = r.radius * 0.65;
        ctx.strokeStyle = '#f5d487';
        ctx.globalAlpha = alpha * 0.5;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(r.x, r.y - cr);
        ctx.lineTo(r.x, r.y + cr);
        ctx.moveTo(r.x - cr * 0.7, r.y - cr * 0.25);
        ctx.lineTo(r.x + cr * 0.7, r.y - cr * 0.25);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 1b. Dead Cells Critical Slash Cut-Lines!
    for (let i = 0; i < this.slashCuts.length; i++) {
      const sc = this.slashCuts[i];
      const alpha = clamp(sc.life / sc.maxLife, 0, 1);
      const halfLen = sc.len * (0.55 + (1 - alpha) * 0.45);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(Math.round(sc.x), Math.round(sc.y));
      ctx.rotate(sc.angle);
      ctx.globalAlpha = alpha;
      // Outer crimson/gold flare
      ctx.fillStyle = sc.color;
      ctx.beginPath();
      ctx.moveTo(-halfLen, 0);
      ctx.lineTo(0, -3.5 * alpha);
      ctx.lineTo(halfLen, 0);
      ctx.lineTo(0, 3.5 * alpha);
      ctx.closePath();
      ctx.fill();
      // White-hot razor center line
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(-halfLen * 0.8, 0);
      ctx.lineTo(0, -1.5 * alpha);
      ctx.lineTo(halfLen * 0.8, 0);
      ctx.lineTo(0, 1.5 * alpha);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 2. Typed Gothic Particles (Blood, Bones, Crosses, Sparks, Embers)
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = alpha;

      if (p.kind === 'bone') {
        ctx.save();
        ctx.translate(Math.round(p.x), Math.round(p.y));
        ctx.rotate(p.angle);
        const hs = p.size * 0.5;
        ctx.fillStyle = p.color;
        ctx.fillRect(-hs, -1, p.size, 2);
        // Knobbed bone tips
        ctx.fillRect(-hs - 1, -2, 2, 4);
        ctx.fillRect(hs - 1, -2, 2, 4);
        ctx.restore();
      } else if (p.kind === 'cross') {
        ctx.save();
        ctx.translate(Math.round(p.x), Math.round(p.y));
        ctx.rotate(p.angle);
        const s = p.size;
        ctx.fillStyle = p.color;
        ctx.fillRect(-1.2, -s * 0.65, 2.4, s * 1.3);
        ctx.fillRect(-s * 0.48, -s * 0.28, s * 0.96, 2.2);
        ctx.fillStyle = '#fff9ee';
        ctx.fillRect(-0.6, -s * 0.5, 1.2, s);
        ctx.restore();
      } else if (p.kind === 'spark') {
        ctx.save();
        ctx.translate(Math.round(p.x), Math.round(p.y));
        ctx.rotate(Math.atan2(p.vy, p.vx));
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size * 0.6, -0.8, p.size * 1.2, 1.6);
        ctx.restore();
      } else if (p.kind === 'blood') {
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size + (p.vy > 60 ? 1 : 0));
      } else {
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
    }
    ctx.globalAlpha = 1;
  }

  _renderVignette(ctx) {
    const grad = ctx.createRadialGradient(
      VIEW_WIDTH * 0.5,
      VIEW_HEIGHT * 0.5,
      VIEW_WIDTH * 0.32,
      VIEW_WIDTH * 0.5,
      VIEW_HEIGHT * 0.5,
      VIEW_WIDTH * 0.62
    );
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(1, 'rgba(4, 2, 7, 0.45)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  }
}

// Bootstrap cleanly once DOM is ready
const canvas = document.getElementById('game-canvas');
const touchControls = document.getElementById('touch-controls');
const rotateOverlay = document.getElementById('rotate-overlay');
const relicOverlay = document.getElementById('relic-overlay');
const relicCards = document.getElementById('relic-cards');

if (canvas instanceof HTMLCanvasElement) {
  const game = new Game(canvas, touchControls, rotateOverlay, relicOverlay, relicCards);
  game.start();
  canvas.focus();
}
