import { clamp } from '../core/physics.js';
import { drawGothicCorners } from '../core/gfx.js';

/**
 * Minimalist Gothic HUD:
 * - Player HP bar (with smooth damage trail), Dash Cooldown / I-FRAME bar, active Relics & Stage tag
 * - Boss HP bar with Name, Title, Phase Threshold Notches, and Live State Badge (Telegraph / Vulnerable / Mutation)
 * - Zone Banner, Pause Veil, Death Screen, and Final Victory Screen
 */
export class HUD {
  constructor() {
    this.displayPlayerHp = 100;
    this.overlayAlpha = 0;
    this.zoneBanner = {
      title: '',
      subtitle: '',
      timer: 0,
      duration: 2.6,
    };
  }

  reset(playerMaxHp = 100, zoneTitle = 'ВРАТА УЗНИКОВ', zoneSubtitle = 'Остров Фанатиков • Локация I') {
    this.displayPlayerHp = playerMaxHp;
    this.overlayAlpha = 0;
    this.showZoneBanner(zoneTitle, zoneSubtitle);
  }

  /**
   * @param {string} title
   * @param {string} subtitle
   */
  showZoneBanner(title, subtitle = '') {
    this.zoneBanner.title = title;
    this.zoneBanner.subtitle = subtitle;
    this.zoneBanner.timer = this.zoneBanner.duration;
  }

  /**
   * @param {number} dt
   * @param {import('../entities/player.js').Player} player
   * @param {string} gameState  'playing' | 'dead' | 'victory' | 'relic_select'
   */
  update(dt, player, gameState) {
    if (this.displayPlayerHp > player.hp) {
      this.displayPlayerHp = Math.max(player.hp, this.displayPlayerHp - 65 * dt);
    } else if (this.displayPlayerHp < player.hp) {
      this.displayPlayerHp = player.hp;
    }

    if (this.zoneBanner.timer > 0) {
      this.zoneBanner.timer = Math.max(0, this.zoneBanner.timer - dt);
    }

    if (gameState === 'dead' || gameState === 'victory') {
      this.overlayAlpha = Math.min(1, this.overlayAlpha + dt * 2.1);
    } else {
      this.overlayAlpha = 0;
    }
  }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {{
   *   player: import('../entities/player.js').Player,
   *   bossHud: object|null,
   *   gameState: string,
   *   paused: boolean,
   *   pauseReason: string,
   *   elapsedTime: number,
   *   stageIndex: number,
   *   isTouchMode?: boolean
   * }} state
   */
  render(ctx, state) {
    const {
      player,
      bossHud,
      gameState,
      paused,
      pauseReason,
      elapsedTime,
      stageIndex = 1,
      inHellPhase = false,
      isTouchMode = false,
      muted = false,
      records = null,
      isNewRecord = false,
    } = state;

    const floorRomans = ['I', 'II', 'III', 'IV', 'V'];
    const actRoman = inHellPhase ? 'АД' : floorRomans[Math.max(0, Math.min(4, stageIndex - 1))];

    ctx.save();
    if (gameState === 'hell_transition') {
      // Cinematic dark crimson letterbox framing during the Hell Abduction Cutscene!
      ctx.fillStyle = '#070103';
      ctx.fillRect(0, 0, 640, 26);
      ctx.fillRect(0, 334, 640, 26);
      ctx.fillStyle = 'rgba(201, 29, 54, 0.7)';
      ctx.fillRect(0, 26, 640, 1);
      ctx.fillRect(0, 333, 640, 1);
      ctx.restore();
      return;
    }

    this._renderPlayerBars(ctx, player, actRoman, muted, inHellPhase);
    if (!isTouchMode) {
      this._renderControlsLegend(ctx);
    }

    if (bossHud && bossHud.visible && gameState === 'playing') {
      this._renderBossBar(ctx, bossHud, inHellPhase);
    }

    if (this.zoneBanner.timer > 0 && gameState === 'playing') {
      this._renderZoneBanner(ctx);
    }

    if (gameState === 'dead') {
      this._renderEndScreen(ctx, {
        accent: '#c91d36',
        kicker: inHellPhase ? 'СМЕРТЬ • БЕЗДНА АДА' : `СМЕРТЬ • ЭТАЖ ${actRoman} ИЗ V`,
        title: 'ПЛОТЬ ПОВЕРЖЕНА',
        stats: `Время: ${elapsedTime.toFixed(1)} с   •   Граций: ${player.perfectDashes || 0}`,
        prompt: isTouchMode ? 'Нажмите ↻ для воскрешения' : '[R] — Воскреснуть',
      });
    } else if (gameState === 'victory') {
      const bestText =
        records && records.bestTime !== null
          ? `   •   Рекорд: ${records.bestTime.toFixed(1)} с${isNewRecord ? ' ★' : ''}`
          : '';
      this._renderEndScreen(ctx, {
        accent: '#cca352',
        kicker:
          player.hitsTaken === 0
            ? 'ИДЕАЛЬНАЯ ПОБЕДА • АД И СОБОР БЕЗ УРОНА'
            : 'ИСТИННАЯ ПОБЕДА • БЕЗДНА АДА ПОВЕРЖЕНА',
        title: 'ПЕПЕЛ ИСКУПЛЕН',
        stats: `Время: ${elapsedTime.toFixed(1)} с   •   Ударов: ${player.hitsTaken}   •   Граций: ${player.perfectDashes || 0}${bestText}`,
        prompt: isTouchMode ? 'Нажмите ↻ для нового похода' : '[R] — Начать новый поход',
      });
    }

    if (paused && pauseReason !== 'orientation' && gameState !== 'relic_select') {
      this._renderPauseOverlay(ctx, pauseReason, isTouchMode);
    }

    ctx.restore();
  }

  _renderPlayerBars(ctx, player, actRoman, muted, inHellPhase = false) {
    const x = 14;
    const y = 12;
    const hpW = 128;
    const hpH = 9;
    const hasRelics = player.relics && player.relics.length > 0;
    const relicRows = hasRelics ? Math.ceil(player.relics.length / 2) : 0;
    const panelH = 39 + relicRows * 10;

    // Gothic obsidian backing plate with gilded Blasphemous corner filigree
    ctx.fillStyle = 'rgba(10, 8, 15, 0.84)';
    ctx.fillRect(x - 4, y - 4, hpW + 56, panelH);
    ctx.strokeStyle = 'rgba(158, 123, 56, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 3.5, y - 3.5, hpW + 55, panelH - 1);
    drawGothicCorners(ctx, x - 4, y - 4, hpW + 56, panelH, '#e6bd67');

    // Crimson cross crest on left
    ctx.fillStyle = '#c91d36';
    ctx.fillRect(x + 3, y + 1, 2, 10);
    ctx.fillRect(x, y + 4, 8, 2);

    const barX = x + 13;

    // --- HP Bar ---
    ctx.fillStyle = '#14101c';
    ctx.fillRect(barX, y, hpW, hpH);

    // Trailing damage bar (bone)
    const trailRatio = clamp(this.displayPlayerHp / player.maxHp, 0, 1);
    ctx.fillStyle = '#d8cfc0';
    ctx.fillRect(barX + 1, y + 1, Math.round((hpW - 2) * trailRatio), hpH - 2);

    // Actual crimson HP fill
    const hpRatio = clamp(player.hp / player.maxHp, 0, 1);
    const fillW = Math.round((hpW - 2) * hpRatio);
    ctx.fillStyle = '#b81830';
    ctx.fillRect(barX + 1, y + 1, fillW, hpH - 2);
    if (fillW > 0) {
      ctx.fillStyle = '#e83852';
      ctx.fillRect(barX + 1, y + 1, fillW, 2);
    }

    // Gold frame
    ctx.strokeStyle = '#9e7b38';
    ctx.strokeRect(barX + 0.5, y + 0.5, hpW - 1, hpH - 1);

    // Numeric HP text
    ctx.font = 'bold 8px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f0e9dc';
    ctx.fillText(`${Math.ceil(player.hp)}/${player.maxHp}`, barX + hpW + 4, y + 7);

    // --- Dash Cooldown / Stamina Bar ---
    const dashY = y + 13;
    const dashW = 88;
    const dashH = 5;
    const dashRatio = player.getDashReadyRatio();
    const isIFrame = player.dashIFrameTimer > 0;

    ctx.fillStyle = '#14101c';
    ctx.fillRect(barX, dashY, dashW, dashH);

    const dashFillW = Math.round((dashW - 2) * dashRatio);
    ctx.fillStyle = isIFrame ? '#f5efe4' : dashRatio >= 1 ? '#cca352' : '#7a5c28';
    ctx.fillRect(barX + 1, dashY + 1, dashFillW, dashH - 2);

    ctx.strokeStyle = dashRatio >= 1 ? '#cca352' : '#4a3d28';
    ctx.strokeRect(barX + 0.5, dashY + 0.5, dashW - 1, dashH - 1);

    ctx.font = '7px monospace';
    ctx.fillStyle = isIFrame ? '#ff5972' : dashRatio >= 1 ? '#e6c57a' : '#8a7f70';
    ctx.fillText(isIFrame ? 'I-FRAME' : dashRatio >= 1 ? 'РЫВОК' : 'КД', barX + dashW + 5, dashY + 5);

    // Floor badge on right edge of player panel
    ctx.fillStyle = inHellPhase ? '#ff4228' : '#9e7b38';
    ctx.textAlign = 'right';
    ctx.fillText(inHellPhase ? 'БЕЗДНА АДА' : `ЭТАЖ ${actRoman}/V`, x + hpW + 48, dashY + 5);

    // --- Ashen Flask Vials ([Q]) & Empowered Strike / Mute status ---
    const flaskY = dashY + 10;
    ctx.textAlign = 'left';
    ctx.font = '7px monospace';
    ctx.fillStyle = '#bfb4a2';
    ctx.fillText('ФЛЯГА[Q]:', barX, flaskY + 5);

    const maxF = player.maxFlasks || 2;
    const curF = player.flaskCharges || 0;
    for (let i = 0; i < maxF; i++) {
      const vx = barX + 44 + i * 10;
      const full = i < curF;
      ctx.fillStyle = '#14101c';
      ctx.fillRect(vx, flaskY - 1, 7, 7);
      if (full) {
        ctx.fillStyle = '#c91d36';
        ctx.fillRect(vx + 1, flaskY + 1, 5, 4);
        ctx.fillStyle = '#f5d487';
        ctx.fillRect(vx + 2, flaskY, 3, 1);
      }
      ctx.strokeStyle = full ? '#cca352' : '#3a3345';
      ctx.strokeRect(vx + 0.5, flaskY - 0.5, 6, 6);
    }

    if (player.empoweredStrike) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#f5d487';
      ctx.fillText('✦ ГРАЦИЯ', x + hpW + 48, flaskY + 5);
    } else if (muted) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#8a7f70';
      ctx.fillText('ЗВУК ВЫКЛ', x + hpW + 48, flaskY + 5);
    }

    // Active relic badges (2 per row so up to 4 relics fit crisply!)
    if (hasRelics) {
      ctx.textAlign = 'left';
      ctx.font = '6.5px monospace';
      ctx.fillStyle = '#e6bd67';
      for (let r = 0; r < relicRows; r++) {
        const pair = player.relics.slice(r * 2, r * 2 + 2);
        const labels = pair.map((rel) => `✦ ${rel.shortLabel}`).join('  ');
        ctx.fillText(labels, barX, flaskY + 14 + r * 10);
      }
    }
  }

  _renderControlsLegend(ctx) {
    const text = 'A/D: Бег  Space: Прыжок  J/ЛКМ: Удар  W/S+J: ↑/↓ Отскок  Shift: Рывок  Q: Фляга';
    ctx.font = '6.5px monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(10, 8, 15, 0.62)';
    ctx.fillRect(224, 9, 406, 13);
    ctx.fillStyle = 'rgba(216, 207, 192, 0.76)';
    ctx.fillText(text, 626, 18);
  }

  _renderBossBar(ctx, bossHud, inHellPhase = false) {
    const barW = 324;
    const barH = 9;
    const x = Math.round((640 - barW) * 0.5);
    const y = 330;

    // Backing shadow with ornate gilded/hellfire corners
    ctx.fillStyle = inHellPhase ? 'rgba(20, 4, 6, 0.92)' : 'rgba(8, 6, 12, 0.88)';
    ctx.fillRect(x - 12, y - 22, barW + 24, 38);
    ctx.strokeStyle = inHellPhase ? 'rgba(255, 66, 36, 0.65)' : 'rgba(158, 123, 56, 0.36)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 11.5, y - 21.5, barW + 23, 37);
    drawGothicCorners(ctx, x - 12, y - 22, barW + 24, 38, inHellPhase || bossHud.phase >= 2 ? '#ff3858' : '#e6bd67');

    // Boss Name & Phase indicator
    ctx.textAlign = 'left';
    ctx.font = 'bold 10px Georgia, serif';
    ctx.fillStyle = '#f0e9dc';
    ctx.fillText(bossHud.name, x, y - 11);

    ctx.font = '7px monospace';
    ctx.fillStyle = '#b8944a';
    ctx.fillText(bossHud.title, x, y - 2);

    // Live Boss State Readability Badge (Telegraph / Vulnerable / Mutation)
    const phaseRoman = bossHud.phase >= 3 ? 'III' : bossHud.phase === 2 ? 'II' : 'I';
    ctx.textAlign = 'right';
    ctx.font = 'bold 7px monospace';
    if (bossHud.stateVisual === 'telegraph') {
      ctx.fillStyle = '#f5d487';
      ctx.fillText('▲ ПОДГОТОВКА АТАКИ', x + barW, y - 10);
    } else if (bossHud.stateVisual === 'vulnerable') {
      ctx.fillStyle = '#f5efe4';
      ctx.fillText('◆ ОКНО УЯЗВИМОСТИ', x + barW, y - 10);
    } else if (bossHud.stateVisual === 'phase_transition') {
      ctx.fillStyle = '#ff4d6a';
      ctx.fillText(`✦ МУТАЦИЯ • ФАЗА ${phaseRoman}`, x + barW, y - 10);
    } else if (bossHud.phase >= 2) {
      ctx.fillStyle = bossHud.phase >= 3 ? '#ff4d6a' : '#c91d36';
      ctx.fillText(`ФАЗА ${phaseRoman}`, x + barW, y - 10);
    }

    // Health bar track
    ctx.fillStyle = '#14101c';
    ctx.fillRect(x, y + 3, barW, barH);

    // Trailing damage drain
    const trailRatio = clamp(bossHud.displayHp / bossHud.maxHp, 0, 1);
    ctx.fillStyle = '#d8cfc0';
    ctx.fillRect(x + 1, y + 4, Math.round((barW - 2) * trailRatio), barH - 2);

    // Current Boss HP
    const hpRatio = clamp(bossHud.hp / bossHud.maxHp, 0, 1);
    const fillW = Math.round((barW - 2) * hpRatio);
    ctx.fillStyle = bossHud.phase >= 2 ? '#b81430' : '#9c162b';
    ctx.fillRect(x + 1, y + 4, fillW, barH - 2);
    if (fillW > 0) {
      ctx.fillStyle = bossHud.phase >= 2 ? '#ff3858' : '#e02844';
      ctx.fillRect(x + 1, y + 4, fillW, 2);
    }

    // Phase Threshold Notches directly on the HP bar!
    if (bossHud.phaseThresholds && bossHud.phaseThresholds.length > 0) {
      for (let i = 0; i < bossHud.phaseThresholds.length; i++) {
        const ratio = bossHud.phaseThresholds[i];
        const notchX = Math.round(x + 1 + (barW - 2) * ratio);
        ctx.fillStyle = '#09070d';
        ctx.fillRect(notchX - 1, y + 2, 3, barH + 2);
        ctx.fillStyle = '#f5d487';
        ctx.fillRect(notchX, y + 1, 1, barH + 4);
      }
    }

    // Frame highlights gold on telegraph, pale bone on vulnerable window
    ctx.strokeStyle =
      bossHud.stateVisual === 'telegraph'
        ? '#f5d487'
        : bossHud.stateVisual === 'vulnerable'
          ? '#f0e9dc'
          : '#9e7b38';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 3.5, barW - 1, barH - 1);
  }

  _renderZoneBanner(ctx) {
    const t = this.zoneBanner.timer;
    const dur = this.zoneBanner.duration;
    let alpha = 1;
    if (t > dur - 0.4) {
      alpha = (dur - t) / 0.4;
    } else if (t < 0.6) {
      alpha = t / 0.6;
    }

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.textAlign = 'center';

    ctx.fillStyle = 'rgba(158, 123, 56, 0.72)';
    ctx.fillRect(216, 74, 208, 1);
    // Ornamental center crimson diamond cross on zone banner
    ctx.fillStyle = '#c91d36';
    ctx.fillRect(319, 71, 2, 7);
    ctx.fillRect(317, 73, 6, 2);
    ctx.fillStyle = '#f5d487';
    ctx.fillRect(216, 73, 3, 3);
    ctx.fillRect(421, 73, 3, 3);

    ctx.font = 'bold 14px Georgia, serif';
    ctx.fillStyle = '#08060c';
    ctx.fillText(this.zoneBanner.title, 321, 69);
    ctx.fillStyle = '#f0e9dc';
    ctx.fillText(this.zoneBanner.title, 320, 68);

    if (this.zoneBanner.subtitle) {
      ctx.font = '8px Georgia, serif';
      ctx.fillStyle = '#cca352';
      ctx.fillText(this.zoneBanner.subtitle, 320, 86);
    }
    ctx.restore();
  }

  _renderEndScreen(ctx, { accent, kicker, title, stats, prompt }) {
    const a = this.overlayAlpha;
    ctx.save();
    ctx.globalAlpha = a;

    ctx.fillStyle = 'rgba(6, 4, 9, 0.82)';
    ctx.fillRect(0, 0, 640, 360);

    ctx.fillStyle = 'rgba(18, 12, 20, 0.94)';
    ctx.fillRect(0, 122, 640, 116);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 122, 640, 2);
    ctx.fillRect(0, 236, 640, 2);

    ctx.textAlign = 'center';
    ctx.font = 'bold 9px monospace';
    ctx.fillStyle = accent;
    ctx.fillText(kicker, 320, 144);

    ctx.font = 'bold 24px Georgia, serif';
    ctx.fillStyle = '#07050a';
    ctx.fillText(title, 321, 174);
    ctx.fillStyle = '#f0e9dc';
    ctx.fillText(title, 320, 173);

    ctx.font = '9px monospace';
    ctx.fillStyle = '#bfb4a2';
    ctx.fillText(stats, 320, 198);

    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = '#e6bd67';
    ctx.fillText(prompt, 320, 222);

    ctx.restore();
  }

  _renderPauseOverlay(ctx, reason, isTouchMode = false) {
    ctx.save();
    ctx.fillStyle = 'rgba(6, 5, 10, 0.72)';
    ctx.fillRect(0, 0, 640, 360);

    ctx.fillStyle = 'rgba(18, 15, 24, 0.94)';
    ctx.fillRect(190, 134, 260, 92);
    ctx.strokeStyle = 'rgba(158, 123, 56, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(190.5, 134.5, 259, 91);
    drawGothicCorners(ctx, 190, 134, 260, 92, '#e6bd67');

    ctx.textAlign = 'center';
    ctx.font = 'bold 18px Georgia, serif';
    ctx.fillStyle = '#f0e9dc';
    ctx.fillText('ПАУЗА', 320, 166);

    ctx.font = '8px monospace';
    ctx.fillStyle = '#bfb4a2';
    const sub =
      reason === 'focus'
        ? 'Окно потеряло фокус'
        : 'Игра приостановлена';
    ctx.fillText(sub, 320, 186);

    ctx.fillStyle = '#cca352';
    const hint = isTouchMode
      ? 'Коснитесь экрана для продолжения'
      : reason === 'focus'
        ? 'Нажмите любую клавишу или кликните'
        : 'Нажмите Esc / P или кликните';
    ctx.fillText(hint, 320, 208);
    ctx.restore();
  }
}
