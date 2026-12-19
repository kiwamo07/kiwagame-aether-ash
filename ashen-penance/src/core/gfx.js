/**
 * Shared Gothic Lighting, Rim-Glow, and Visual Polish Utilities.
 * Blends:
 *  - Blasphemous: sacred baroque ornamentation, cathedral god-rays, floor sigils, stone weathering
 *  - Dead Cells: additive emissive glows, vibrant rim-lights, critical slash cut-lines, foreground depth
 *  - Celeste: crisp silhouettes, air-ripple rings, dash/pogo readability cues
 */

/**
 * Render an additive emissive radial glow (Dead Cells dynamic lighting style).
 * Safe against non-browser/mock contexts.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} radius
 * @param {string} innerColor  RGBA string at center
 * @param {string} [midColor]  Optional RGBA mid stop
 */
export function drawAdditiveGlow(ctx, x, y, radius, innerColor, midColor = null) {
  if (!ctx || radius <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
  g.addColorStop(0, innerColor);
  if (midColor) {
    g.addColorStop(0.45, midColor);
  }
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(Math.round(x - radius), Math.round(y - radius), Math.ceil(radius * 2), Math.ceil(radius * 2));
  ctx.restore();
}

/**
 * Draw a soft grounded contact shadow beneath a standing or hovering entity (Celeste/Dead Cells grounding).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cx
 * @param {number} floorY
 * @param {number} width
 * @param {number} [alpha=0.45]
 */
export function drawGroundShadow(ctx, cx, floorY, width, alpha = 0.45) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#040308';
  ctx.beginPath();
  ctx.ellipse(Math.round(cx), Math.round(floorY), Math.max(4, width * 0.5), 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Render a diagonal volumetric stained-glass god-ray shaft with shimmering dust motes.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} topW
 * @param {number} length
 * @param {string} colorRGB  e.g. '195, 32, 58'
 * @param {number} alpha
 * @param {number} time
 */
export function drawVolumetricShaft(ctx, x, y, topW, length, colorRGB, alpha, time) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const slant = length * 0.34;
  const grad = ctx.createLinearGradient(x, y, x + slant, y + length);
  const shimmer = 1 + Math.sin(time * 1.1 + x * 0.015) * 0.14;
  grad.addColorStop(0, `rgba(${colorRGB}, ${(alpha * 1.25 * shimmer).toFixed(3)})`);
  grad.addColorStop(0.55, `rgba(${colorRGB}, ${(alpha * 0.52 * shimmer).toFixed(3)})`);
  grad.addColorStop(1, `rgba(${colorRGB}, 0)`);

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + topW, y);
  ctx.lineTo(x + topW + slant + 22, y + length);
  ctx.lineTo(x + slant - 12, y + length);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Draw an ornate Blasphemous-style sacred runic sigil on the Boss Arena floor.
 * Pulses brighter and shifts hotter crimson as boss phase escalates!
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cx
 * @param {number} floorY
 * @param {number} phase
 * @param {number} time
 */
export function drawArenaFloorSigil(ctx, cx, floorY, phase, time) {
  const intensity = phase >= 3 ? 0.55 : phase === 2 ? 0.38 : 0.22;
  const pulse = intensity + Math.sin(time * (phase >= 2 ? 4.5 : 2.2)) * 0.08;
  const rgb = phase >= 3 ? '255, 56, 88' : phase === 2 ? '218, 42, 68' : '204, 163, 82';

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Soft floor light bloom
  const g = ctx.createRadialGradient(cx, floorY, 6, cx, floorY, 170);
  g.addColorStop(0, `rgba(${rgb}, ${(pulse * 0.65).toFixed(3)})`);
  g.addColorStop(0.5, `rgba(${rgb}, ${(pulse * 0.22).toFixed(3)})`);
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(cx - 170, floorY - 26, 340, 32);

  // Sacred glowing inlaid floor strip & runic notches
  ctx.fillStyle = `rgba(${rgb}, ${(pulse * 0.9).toFixed(3)})`;
  ctx.fillRect(cx - 120, floorY, 240, 2);
  ctx.fillStyle = `rgba(245, 224, 175, ${(pulse * 0.85).toFixed(3)})`;
  for (let i = -3; i <= 3; i++) {
    const rx = cx + i * 32;
    ctx.fillRect(rx - 1, floorY - 2, 2, 4);
  }
  ctx.restore();
}

/**
 * Draw ornate gilded corner filigree brackets on a gothic UI panel.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {string} [color='#e6bd67']
 */
export function drawGothicCorners(ctx, x, y, w, h, color = '#e6bd67') {
  ctx.fillStyle = color;
  // Top-left
  ctx.fillRect(x, y, 5, 1);
  ctx.fillRect(x, y, 1, 5);
  // Top-right
  ctx.fillRect(x + w - 5, y, 5, 1);
  ctx.fillRect(x + w - 1, y, 1, 5);
  // Bottom-left
  ctx.fillRect(x, y + h - 1, 5, 1);
  ctx.fillRect(x, y + h - 5, 1, 5);
  // Bottom-right
  ctx.fillRect(x + w - 5, y + h - 1, 5, 1);
  ctx.fillRect(x + w - 1, y + h - 5, 1, 5);
}
