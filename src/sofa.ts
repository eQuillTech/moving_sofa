// Sofa geometry shared by physics, 3D view and editor. Body-local coordinates:
// origin at the center of the straight back section, +x along the back,
// the back of the sofa on the -y side, the seat facing +y (y down).
//
// Optional "wings" bend forward at each end by `bend` degrees (0..90).
// At 90 the sofa is a U shape, like the shapes in the moving-sofa problem.
import { pointInPoly, type Pt } from './level';

export interface SofaShape {
  length: number;  // straight back section
  depth: number;
  wing?: number;   // length of each bent end section (0 = plain sofa)
  bend?: number;   // degrees, 0..90
}

export const MAX_BEND = 90;
export const hasWings = (s: SofaShape) => (s.wing ?? 0) > 0.01;
export const bendRad = (s: SofaShape) =>
  (Math.min(Math.max(s.bend ?? 0, 0), MAX_BEND) * Math.PI) / 180;

/**
 * Convex pieces: the center section, then (if wings) right and left wing.
 * In every piece, vertices 0->1 are the back edge, running away from the center.
 */
export function sofaParts(s: SofaShape): Pt[][] {
  const L = s.length, D = s.depth;
  const parts: Pt[][] = [[[-L / 2, -D / 2], [L / 2, -D / 2], [L / 2, D / 2], [-L / 2, D / 2]]];
  if (hasWings(s)) {
    const w = s.wing!, b = bendRad(s), c = Math.cos(b), sn = Math.sin(b);
    for (const side of [1, -1]) {
      const px = (side * L) / 2, py = -D / 2; // pivot: outer back corner of the center section
      const box: Pt[] = [[0, 0], [w, 0], [w, D], [0, D]];
      parts.push(box.map(([a, d]) => [px + side * (a * c - d * sn), py + a * sn + d * c] as Pt));
    }
  }
  return parts;
}

export const sofaVertices = (s: SofaShape): Pt[] => sofaParts(s).flat();

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]);
}

/** Is local point p on the sofa, or within `margin` of it? */
export function nearSofa(s: SofaShape, p: Pt, margin: number): boolean {
  return sofaParts(s).some(poly =>
    pointInPoly(p, poly) || poly.some((v, i) => distToSegment(p, v, poly[(i + 1) % poly.length]) <= margin));
}
