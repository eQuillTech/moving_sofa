// A level is authored as a floor outline (the area the sofa may occupy), in
// meters, x right, y down. Walls are generated outward from the outline.

export type Pt = [number, number];
export interface Rect { x1: number; y1: number; x2: number; y2: number }
export type FloorKind = 'grass' | 'wood' | 'room';

export interface LevelDef {
  name: string;
  hint: string;
  sofa: { length: number; depth: number; x: number; y: number; angle: number };
  /** Walkable region, a simple polygon. Any winding order. */
  outline: Pt[];
  /** Optional floor coloring (drawn over the default wood floor). */
  zones?: { kind: FloorKind; poly: Pt[] }[];
  goal: Rect;
}

export interface Level extends LevelDef {
  /** One convex quad per outline edge, forming the wall ring around the outline. */
  walls: Pt[][];
  bounds: Rect;
}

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
export function wallQuads(outline: Pt[], t = WALL_THICKNESS): Pt[][] {
  const n = outline.length;
  const sign = Math.sign(signedArea(outline)) || 1;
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

/** Human-readable problems with an outline (empty if it looks fine). */
export function validateOutline(outline: Pt[]): string[] {
  const issues: string[] = [];
  const n = outline.length;
  if (n < 3) return ['Outline needs at least 3 points.'];
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsCross(outline[i], outline[(i + 1) % n], outline[j], outline[(j + 1) % n]))
        issues.push(`Edges ${i} and ${j} cross.`);
    }
  }
  return issues;
}

export function buildLevel(def: LevelDef): Level {
  const walls = wallQuads(def.outline);
  const pts = [...def.outline, ...walls.flatMap(q => q)];
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return {
    ...def,
    walls,
    bounds: { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) },
  };
}
