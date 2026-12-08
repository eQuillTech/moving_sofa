// Furniture placed in a level. Items are solid: the sofa can't move them and the player
// can't drag them. Some carry a point penalty the first time the sofa touches them.
import { pointInPoly, type Level, type LevelDef, type Pt } from './level';
import { nearSofa } from './sofa';

export type ItemType = 'lamp' | 'shelf' | 'chair' | 'twinBed' | 'kingBed' | 'vase' | 'statue' | 'desk' | 'recliner';

export interface ItemDef {
  type: ItemType;
  x: number;
  y: number;
  /** Radians. Ignored by round items, but kept so they can be edited freely. */
  angle?: number;
}

export type ItemSpec =
  | { label: string; penalty: number; shape: 'circle'; r: number }
  | { label: string; penalty: number; shape: 'box'; w: number; d: number };

/** One design per type. Add a row here (and a model in view.ts) to add a new kind. */
export const ITEM_SPECS: Record<ItemType, ItemSpec> = {
  lamp:  { label: 'Floor lamp', penalty: 50, shape: 'circle', r: 0.2 },
  shelf: { label: 'Bookshelf',  penalty: 0,  shape: 'box', w: 1.2, d: 0.35 },
  chair: { label: 'Chair',      penalty: 0,  shape: 'box', w: 0.5, d: 0.5 },
  twinBed:  { label: 'Twin bed',          penalty: 0,   shape: 'box', w: 1.0, d: 2.0 },
  kingBed:  { label: 'King-size bed',     penalty: 0,   shape: 'box', w: 1.95, d: 2.1 },
  vase:     { label: 'Floor vase',        penalty: 100, shape: 'circle', r: 0.2 },
  statue:   { label: 'Statue',            penalty: 150, shape: 'box', w: 0.5, d: 0.5 },
  desk:     { label: 'Desk',              penalty: 0,   shape: 'box', w: 1.4, d: 0.7 },
  recliner: { label: 'Recliner',          penalty: 0,   shape: 'box', w: 0.9, d: 0.95 },
};
export const ITEM_TYPES = Object.keys(ITEM_SPECS) as ItemType[];
export const isItemType = (t: unknown): t is ItemType => typeof t === 'string' && t in ITEM_SPECS;

/** Radius of a circle that covers the item's footprint. */
export function itemRadius(it: ItemDef): number {
  const s = ITEM_SPECS[it.type];
  return s.shape === 'circle' ? s.r : Math.hypot(s.w, s.d) / 2;
}

/** Footprint outline in world coordinates (a box is rotated; a circle is returned as 24 points). */
export function itemOutline(it: ItemDef): Pt[] {
  const s = ITEM_SPECS[it.type], a = it.angle ?? 0, c = Math.cos(a), n = Math.sin(a);
  const local: Pt[] = s.shape === 'circle'
    ? Array.from({ length: 24 }, (_, i) => [Math.cos((i / 24) * 2 * Math.PI) * s.r, Math.sin((i / 24) * 2 * Math.PI) * s.r] as Pt)
    : [[-s.w / 2, -s.d / 2], [s.w / 2, -s.d / 2], [s.w / 2, s.d / 2], [-s.w / 2, s.d / 2]];
  return local.map(([lx, ly]) => [it.x + lx * c - ly * n, it.y + lx * n + ly * c] as Pt);
}

/** Is world point p on the item's footprint? */
export function onItem(it: ItemDef, p: Pt, margin = 0): boolean {
  const s = ITEM_SPECS[it.type];
  if (s.shape === 'circle') return Math.hypot(p[0] - it.x, p[1] - it.y) <= s.r + margin;
  const a = -(it.angle ?? 0), c = Math.cos(a), n = Math.sin(a);
  const dx = p[0] - it.x, dy = p[1] - it.y;
  return Math.abs(dx * c - dy * n) <= s.w / 2 + margin && Math.abs(dx * n + dy * c) <= s.d / 2 + margin;
}

/** Human-readable problems with the items of a level (empty if fine). */
/** `goal` and `sofa` are left out when they are on another floor than the items. */
export function validateItems(
  def: Pick<LevelDef, 'items' | 'outline' | 'holes'> & Partial<Pick<LevelDef, 'goal' | 'sofa'>>, bad?: Set<number>,
): string[] {
  const issues: string[] = [];
  (def.items ?? []).forEach((it, i) => {
    const before = issues.length;
    const name = `Item ${i + 1} (${isItemType(it.type) ? ITEM_SPECS[it.type].label : String(it.type)} at ${it.x}, ${it.y})`;
    if (!isItemType(it.type)) { issues.push(`${name}: unknown type.`); bad?.add(i); return; }
    const r = itemRadius(it), p: Pt = [it.x, it.y];
    if (!pointInPoly(p, def.outline) || (def.holes ?? []).some(h => h.length >= 3 && pointInPoly(p, h)))
      issues.push(`${name} is not on the floor.`);
    const g = def.goal;
    if (g && it.x + r > g.x1 && it.x - r < g.x2 && it.y + r > g.y1 && it.y - r < g.y2)
      issues.push(`${name} is in the goal.`);
    const s = def.sofa, a = -(s?.angle ?? 0), c = Math.cos(a), n = Math.sin(a);
    const dx = it.x - (s?.x ?? 0), dy = it.y - (s?.y ?? 0);
    if (s && nearSofa(s, [dx * c - dy * n, dx * n + dy * c], r)) issues.push(`${name} overlaps the sofa start.`);
    if (issues.length > before) bad?.add(i);
  });
  return issues;
}

/** Every item of a level, on all floors, each with its floor. */
export const itemsOf = (l: Pick<Level, 'allItems'>) => l.allItems;
