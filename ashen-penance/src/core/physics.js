/**
 * AABB collision detection and axis-separated movement resolution
 * with anti-tunneling substepping and NaN guards.
 */

const MAX_SUBSTEP_DIST = 4; // Pixels per sweep step (< 1/3 entity width & < 1/3 thin platform height)
const SNAP_EPS = 0.001;

/**
 * Standard AABB overlap check (strict, edge-touching is not overlapping).
 * @param {{x:number, y:number, w:number, h:number}} a
 * @param {{x:number, y:number, w:number, h:number}} b
 * @returns {boolean}
 */
export function aabbIntersects(a, b) {
  if (!a || !b) return false;
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

/**
 * Resolve movement for a dynamic physics body against static solid platforms
 * using strict X-then-Y axis separation and swept substepping to prevent
 * tunneling through thin floors or wedging in walls/ceilings during fast dashes.
 *
 * @param {{
 *   x: number, y: number, w: number, h: number,
 *   vx: number, vy: number,
 *   grounded: boolean,
 *   hitCeiling: boolean,
 *   hitWallLeft: boolean,
 *   hitWallRight: boolean,
 *   standingOn: object|null
 * }} body
 * @param {Array<{x:number, y:number, w:number, h:number, oneWay?:boolean, active?:boolean}>} solids
 * @param {number} dt
 */
export function resolveSolidMovement(body, solids, dt) {
  if (!body || !Number.isFinite(dt) || dt <= 0) return;

  // Guard against NaN / Infinity poisoning coordinates or velocities
  if (!Number.isFinite(body.x)) body.x = 0;
  if (!Number.isFinite(body.y)) body.y = 0;
  if (!Number.isFinite(body.vx)) body.vx = 0;
  if (!Number.isFinite(body.vy)) body.vy = 0;

  const totalDx = body.vx * dt;
  const totalDy = body.vy * dt;

  const maxDisp = Math.max(Math.abs(totalDx), Math.abs(totalDy));
  const steps = Math.max(1, Math.min(64, Math.ceil(maxDisp / MAX_SUBSTEP_DIST)));
  let stepDx = totalDx / steps;
  let stepDy = totalDy / steps;

  body.grounded = false;
  body.hitCeiling = false;
  body.hitWallLeft = false;
  body.hitWallRight = false;
  body.standingOn = null;

  for (let s = 0; s < steps; s++) {
    // --- 1. Resolve X Axis ---
    if (stepDx !== 0) {
      body.x += stepDx;
      for (let i = 0; i < solids.length; i++) {
        const solid = solids[i];
        if (solid.active === false || solid.oneWay) continue;
        if (!aabbIntersects(body, solid)) continue;

        if (stepDx > 0) {
          body.x = solid.x - body.w - SNAP_EPS;
          body.vx = 0;
          stepDx = 0; // Stop further horizontal sweep substeps immediately
          body.hitWallRight = true;
          break;
        } else if (stepDx < 0) {
          body.x = solid.x + solid.w + SNAP_EPS;
          body.vx = 0;
          stepDx = 0;
          body.hitWallLeft = true;
          break;
        }
      }
    }

    // --- 2. Resolve Y Axis ---
    const prevBottom = body.y + body.h;
    if (stepDy !== 0) {
      body.y += stepDy;
      for (let i = 0; i < solids.length; i++) {
        const solid = solids[i];
        if (solid.active === false) continue;

        if (solid.oneWay) {
          // One-way platform: collide only while falling from above (unless intentionally dropping through)
          if (
            !(body.dropThroughTimer > 0) &&
            stepDy > 0 &&
            prevBottom <= solid.y + 3 &&
            aabbIntersects(body, solid)
          ) {
            body.y = solid.y - body.h;
            body.vy = 0;
            stepDy = 0;
            body.grounded = true;
            body.standingOn = solid;
            break;
          }
          continue;
        }

        if (!aabbIntersects(body, solid)) continue;

        if (stepDy > 0) {
          body.y = solid.y - body.h;
          body.vy = 0;
          stepDy = 0;
          body.grounded = true;
          body.standingOn = solid;
          break;
        } else if (stepDy < 0) {
          body.y = solid.y + solid.h + SNAP_EPS;
          body.vy = 0;
          stepDy = 0;
          body.hitCeiling = true;
          break;
        }
      }
    }
  }

  // Micro ground-probe when vy >= 0 so grounded state stays rock-solid across frames
  if (!body.grounded && body.vy >= 0) {
    const probe = {
      x: body.x + 1,
      y: body.y + body.h,
      w: Math.max(1, body.w - 2),
      h: 1.5,
    };
    for (let i = 0; i < solids.length; i++) {
      const solid = solids[i];
      if (solid.active === false) continue;
      if (solid.oneWay && (body.dropThroughTimer > 0 || body.y + body.h > solid.y + 2)) continue;
      if (aabbIntersects(probe, solid)) {
        body.y = solid.y - body.h;
        body.vy = 0;
        body.grounded = true;
        body.standingOn = solid;
        break;
      }
    }
  }
}

/**
 * Clamp a numeric value to [min, max] with NaN safety.
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

/**
 * Move `current` toward `target` by at most `maxDelta`.
 * @param {number} current
 * @param {number} target
 * @param {number} maxDelta
 * @returns {number}
 */
export function moveTowards(current, target, maxDelta) {
  if (!Number.isFinite(current) || !Number.isFinite(target) || !Number.isFinite(maxDelta)) {
    return Number.isFinite(target) ? target : 0;
  }
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}
