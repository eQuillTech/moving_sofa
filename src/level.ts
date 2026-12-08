// A level is authored as a floor outline (the area the sofa may occupy), in
// meters, x right, y down. Walls are generated outward from the outline.

import { isItemType, type ItemDef } from './items';
import { MIN_STAIR_LENGTH, fromStair, type StairDef } from './stairs';

export type Pt = [number, number];
export interface Rect { x1: number; y1: number; x2: number; y2: number }
export type FloorKind = 'grass' | 'wood' | 'room';

/** An extra floor (attic, basement...). Same fields as the main floor at the top level of a level. */
export interface FloorDef {
  name: string;
  /** Storey: 0 is the main floor, 1 the floor above, -1 the floor below. */
  level: number;
  outline: Pt[];
  holes?: Pt[][];
  zones?: { kind: FloorKind; poly: Pt[] }[];
  items?: ItemDef[];
}

export interface LevelDef {
  name: string;
  hint: string;
  /** Sofa start pose (angle in radians) and shape. `wing` and `bend` (degrees, 0..90)
   *  bend the ends forward into a U shape. */
  sofa: { length: number; depth: number; wing?: number; bend?: number; x: number; y: number; angle: number; floor?: number };
  /** Walkable region, a simple polygon. Any winding order. */
  outline: Pt[];
  /** Solid obstacles inside the outline (closed rooms, stairwells...), each a simple polygon.
   *  Hallways that loop around a hole make loop paths. */
  holes?: Pt[][];
  /** Optional floor coloring (drawn over the default wood floor). */
  zones?: { kind: FloorKind; poly: Pt[] }[];
  /** `floor` (default 0) is the floor the goal is on. */
  goal: Rect & { floor?: number };
  /** Name of the main floor (floor 0), shown when a level has several floors. */
  floor_name?: string;
  /** Extra floors, numbered 1, 2... in this order. The top-level outline, holes, zones and items are floor 0. */
  floors?: FloorDef[];
  /** Staircases between floors. Each floor's outline must include the stair's rectangle (at least its half). */
  stairs?: StairDef[];
  /** Furniture: solid obstacles; some (the lamp) cost points when the sofa bumps them. */
  items?: ItemDef[];
  /** Seconds the author took. Full score up to this time, then the score decays with this time constant. */
  par_time_s?: number;
  /** Maximum score for the level, earned at or under the par time. */
  best_score?: number;
}

/** A floor ready to play: the main floor (index 0) or one of `floors`. */
export interface Floor {
  index: number;
  name: string;
  level: number;
  outline: Pt[];
  holes: Pt[][];
  zones: { kind: FloorKind; poly: Pt[] }[];
  /** One convex quad per outline/hole edge. */
  walls: Pt[][];
}

/** An item with the floor it stands on. Indices into `Level.allItems` identify items everywhere. */
export type PlacedItem = ItemDef & { floor: number };

export interface Level extends LevelDef {
  /** Walls of the main floor (floor 0). */
  walls: Pt[][];
  floorList: Floor[];
  allItems: PlacedItem[];
  bounds: Rect;
}

export const sofaFloor = (l: LevelDef) => l.sofa.floor ?? 0;
export const goalFloor = (l: LevelDef) => l.goal.floor ?? 0;
export const storeyOf = (l: Level) => (floor: number) => l.floorList[floor]?.level ?? 0;

export const WALL_THICKNESS = 0.3;
const MAX_MITER = 2.5; // cap on miter length, in wall thicknesses

export function signedArea(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

/** Wall quads [P_i, P_i+1, outer_i+1, outer_i] around the outline, mitered at corners. */
export function wallQuads(outline: Pt[], t = WALL_THICKNESS, side: 1 | -1 = 1): Pt[][] {
  const n = outline.length;
  const sign = (Math.sign(signedArea(outline)) || 1) * side;
  // Outward unit normal of each edge (in x-right, y-down coordinates).
  const normals = outline.map((p, i) => {
    const q = outline[(i + 1) % n];
    const dx = q[0] - p[0], dy = q[1] - p[1];
    const len = Math.hypot(dx, dy) || 1;
    return [(sign * dy) / len, (-sign * dx) / len] as Pt;
  });
  const outer: Pt[] = outline.map((p, i) => {
    const a = normals[(i + n - 1) % n], b = normals[i];
    let mx = a[0] + b[0], my = a[1] + b[1];
    const ml = Math.hypot(mx, my) || 1;
    mx /= ml; my /= ml;
    const k = Math.min(t / Math.max(mx * b[0] + my * b[1], 1e-3), t * MAX_MITER);
    return [p[0] + mx * k, p[1] + my * k];
  });
  return outline.map((p, i) => [p, outline[(i + 1) % n], outer[(i + 1) % n], outer[i]]);
}

function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/** Human-readable problems with the outline and holes (empty if it looks fine). */
export function validateOutline(outline: Pt[], holes: Pt[][] = []): string[] {
  const issues: string[] = [];
  const polys = [outline, ...holes];
  const name = (k: number) => (k === 0 ? 'Outline' : `Hole ${k}`);
  polys.forEach((p, k) => { if (p.length < 3) issues.push(`${name(k)} needs at least 3 points.`); });
  if (issues.length) return issues;
  const segs: { k: number; i: number; a: Pt; b: Pt }[] = [];
  polys.forEach((p, k) => p.forEach((a, i) => segs.push({ k, i, a, b: p[(i + 1) % p.length] })));
  for (let x = 0; x < segs.length; x++) {
    for (let y = x + 1; y < segs.length; y++) {
      const s1 = segs[x], s2 = segs[y];
      if (s1.k === s2.k) {
        const n = polys[s1.k].length;
        if (s2.i === s1.i + 1 || (s1.i === 0 && s2.i === n - 1)) continue; // adjacent
      }
      if (segmentsCross(s1.a, s1.b, s2.a, s2.b))
        issues.push(s1.k === s2.k ? `${name(s1.k)}: edges ${s1.i} and ${s2.i} cross.` : `${name(s1.k)} and ${name(s2.k)} cross.`);
    }
  }
  holes.forEach((h, k) => { if (!pointInPoly(h[0], outline)) issues.push(`Hole ${k + 1} is outside the outline.`); });
  return issues;
}

/** Problems with the staircases of a level (empty if fine). */
export function validateStairs(def: LevelDef, bad?: Set<number>): string[] {
  const issues: string[] = [];
  const outlineOf = (f: number) => (f === 0 ? def.outline : def.floors?.[f - 1]?.outline);
  (def.stairs ?? []).forEach((st, i) => {
    const name = `Stairs ${i + 1}`, n = issues.length;
    if (st.from === st.to) issues.push(`${name} start and end on the same floor.`);
    if (st.length < MIN_STAIR_LENGTH) issues.push(`${name} should be at least ${MIN_STAIR_LENGTH} m long.`);
    const start = outlineOf(st.from), end = outlineOf(st.to);
    // The sofa uses floor `from`'s walls on the near half and floor `to`'s on the far half, so each
    // floor's outline must cover its whole half (corners checked, slightly inset).
    const L = st.length, t = st.width / 2 - 0.05;
    const half = (s0: number, s1: number) => [s0, s1].flatMap(s => [fromStair(st, s, -t), fromStair(st, s, t)]);
    if (start && !half(0.1, L / 2).every(p => pointInPoly(p, start)))
      issues.push(`${name}: floor ${st.from}'s outline must cover its first half (where it starts).`);
    if (end && !half(L / 2, L - 0.1).every(p => pointInPoly(p, end)))
      issues.push(`${name}: floor ${st.to}'s outline must cover its second half (up to its end).`);
    if (issues.length > n) bad?.add(i);
  });
  return issues;
}

export function pointInPoly(pt: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function buildLevel(def: LevelDef): Level {
  for (const key of ['outline', 'sofa', 'goal'] as const) {
    if (!def[key]) throw new Error(`Level "${def.name ?? '(unnamed)'}" is missing "${key}".`);
  }
  for (const it of def.items ?? []) {
    if (!isItemType(it.type)) throw new Error(`Level "${def.name ?? '(unnamed)'}" has an item with unknown type "${String(it.type)}".`);
  }
  const name = def.name ?? '(unnamed)';
  const extra = def.floors ?? [];
  extra.forEach((f, i) => {
    if (!Array.isArray(f.outline) || f.outline.length < 3) throw new Error(`Level "${name}": floor ${i + 1} has no outline.`);
    for (const it of f.items ?? []) {
      if (!isItemType(it.type)) throw new Error(`Level "${name}" has an item with unknown type "${String(it.type)}".`);
    }
  });
  const floorCount = extra.length + 1;
  const okFloor = (f: number | undefined) => f === undefined || (Number.isInteger(f) && f >= 0 && f < floorCount);
  if (!okFloor(def.sofa.floor)) throw new Error(`Level "${name}": the sofa is on floor ${def.sofa.floor}, which does not exist.`);
  if (!okFloor(def.goal.floor)) throw new Error(`Level "${name}": the goal is on floor ${def.goal.floor}, which does not exist.`);
  for (const st of def.stairs ?? []) {
    if (!okFloor(st.from) || !okFloor(st.to) || st.from === st.to)
      throw new Error(`Level "${name}": a staircase connects floors ${st.from} and ${st.to}; they must be two different existing floors.`);
  }

  const makeFloor = (index: number, f: Omit<FloorDef, 'name' | 'level'> & { name?: string; level?: number }): Floor => {
    const holes = (f.holes ?? []).filter(h => h.length >= 3);
    return {
      index,
      name: f.name ?? (index === 0 ? 'Main floor' : `Floor ${index}`),
      level: f.level ?? 0,
      outline: f.outline,
      holes,
      zones: f.zones ?? [],
      // Hole walls grow into the hole, away from the walkable area.
      walls: [...wallQuads(f.outline), ...holes.flatMap(h => wallQuads(h, WALL_THICKNESS, -1))],
    };
  };
  const floorList = [
    makeFloor(0, { name: def.floor_name ?? 'Main floor', level: 0, outline: def.outline, holes: def.holes, zones: def.zones }),
    ...extra.map((f, i) => makeFloor(i + 1, f)),
  ];
  const allItems: PlacedItem[] = [
    ...(def.items ?? []).map(it => ({ ...it, floor: 0 })),
    ...extra.flatMap((f, i) => (f.items ?? []).map(it => ({ ...it, floor: i + 1 }))),
  ];
  const pts = floorList.flatMap(f => [...f.outline, ...wallQuads(f.outline).flatMap(q => q)]);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return {
    ...def,
    walls: floorList[0].walls,
    floorList,
    allItems,
    bounds: { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) },
  };
}
