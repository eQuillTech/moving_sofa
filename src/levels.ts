import { buildLevel, type Level, type LevelDef } from './level';
import level1 from '../levels/level1.json';
import level2 from '../levels/level2.json';
import level3 from '../levels/level3.json';

// Add new level files here, in play order.
export const levelDefs: LevelDef[] = [level1, level2, level3] as unknown as LevelDef[];
export const levels: Level[] = levelDefs.map(buildLevel);

export const DRAFT_KEY = 'moving-sofa:draft';
