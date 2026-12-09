import { buildLevel, type Level, type LevelDef } from './level';
import level1 from '../levels/level1.json';
import level2 from '../levels/level2.json';
import level3 from '../levels/level3.json';
import level4 from '../levels/level4.json';
import level5 from '../levels/level5.json';
import level6 from '../levels/level6.json';
import level7 from '../levels/level7.json';


// Add new level files here, in play order.
export const levelDefs: LevelDef[] = [level1, level2, level3, level4, level5, level6, level7] as unknown as LevelDef[];
/** Problems found while building levels; broken levels are skipped, not fatal. */
export const levelProblems: string[] = [];
export const levels: Level[] = levelDefs.flatMap(def => {
  try { return [buildLevel(def)]; }
  catch (e) { levelProblems.push((e as Error).message); return []; }
});

export const DRAFT_KEY = 'moving-sofa:draft';
