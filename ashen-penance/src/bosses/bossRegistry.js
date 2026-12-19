import { IronInquisitor } from './ironInquisitor.js';
import { CathedralAmalgam } from './cathedralAmalgam.js';
import { ArchbishopOfAsh } from './archbishopOfAsh.js';
import { BellExecutioner, ReliquaryWidow, OssuarySeraph } from './floorBossesA.js';
import { AbyssalCenser, CrimsonPaladin, StainedGlassLich } from './floorBossesB.js';

/**
 * 5-Floor Roguelite Boss Roster:
 * - Floors 1..4 each have 2 distinct Boss Variants (8 floor bosses total).
 * - Floor 5 (Final Floor) features the 3-phase Final Boss: Archbishop of Ash.
 */
export const FLOOR_BOSS_POOLS = Object.freeze({
  1: [IronInquisitor, BellExecutioner],
  2: [CathedralAmalgam, ReliquaryWidow],
  3: [OssuarySeraph, AbyssalCenser],
  4: [CrimsonPaladin, StainedGlassLich],
  5: [ArchbishopOfAsh],
});

export const TOTAL_FLOORS = 5;

/**
 * Pick and instantiate a boss for a given floor (1..5).
 * When `variantIndex` is omitted, chooses randomly between the floor's 2 variants.
 *
 * @param {number} stageIndex
 * @param {number} spawnX
 * @param {number} floorY
 * @param {{left:number,right:number,top:number,bottom:number}} arena
 * @param {number|null} [variantIndex=null]
 */
export function createBossForStage(stageIndex, spawnX, floorY, arena, variantIndex = null) {
  const pool = FLOOR_BOSS_POOLS[stageIndex] || FLOOR_BOSS_POOLS[1];
  const idx =
    variantIndex !== null && variantIndex >= 0 && variantIndex < pool.length
      ? variantIndex
      : Math.floor(Math.random() * pool.length);
  const BossClass = pool[idx];
  return new BossClass(spawnX, floorY, arena);
}
