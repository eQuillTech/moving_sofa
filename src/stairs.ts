// Straight staircases that connect two floors. Plan coordinates as everywhere else:
// meters, x right, y down. A staircase is a rectangle centered at (x, y), `length` long in the
// direction `angle` (radians) and `width` across. Its start end (s = 0) opens onto floor `from`,
// its far end (s = length) onto floor `to`. Floors can be above or below each other.
import type { Pt } from './level';

export interface StairDef {
  from: number;
  to: number;
  x: number;
  y: number;
  length: number;
  width: number;
  angle: number;
}

/** Height of one storey in the 3D view, in meters (shorter than real life so stairs fit the camera). */
export const STOREY_H = 2.2;
/** Minimum stair length, so a sofa entering at the bottom can't reach the floor-change line sideways. */
export const MIN_STAIR_LENGTH = 2;

/** Position of plan point p in stair coordinates: s along the stair from its start end, t across it. */
export function toStair(st: StairDef, p: { x: number; y: number }): { s: number; t: number } {
  const c = Math.cos(st.angle), n = Math.sin(st.angle);
  const dx = p.x - st.x, dy = p.y - st.y;
  return { s: dx * c + dy * n + st.length / 2, t: -dx * n + dy * c };
}

/** Plan point for stair coordinates (s, t). */
export function fromStair(st: StairDef, s: number, t: number): Pt {
  const c = Math.cos(st.angle), n = Math.sin(st.angle), u = s - st.length / 2;
  return [st.x + u * c - t * n, st.y + u * n + t * c];
}

/** The four corners: start-left, end-left, end-right, start-right. */
export function stairCorners(st: StairDef): Pt[] {
  const w = st.width / 2;
  return [fromStair(st, 0, -w), fromStair(st, st.length, -w), fromStair(st, st.length, w), fromStair(st, 0, w)];
}

export function inStair(st: StairDef, p: { x: number; y: number }, margin = 0): boolean {
  const { s, t } = toStair(st, p);
  return s >= -margin && s <= st.length + margin && Math.abs(t) <= st.width / 2 + margin;
}

/** Which floor a point belongs to while the sofa is on this staircase: the near half is `from`, the far half `to`. */
export const floorOnStair = (st: StairDef, p: { x: number; y: number }) =>
  (toStair(st, p).s < st.length / 2 ? st.from : st.to);

/**
 * Height (in storeys, fractional) of a point on or near the staircase. Points before the start are on the
 * `from` floor, points past the end on the `to` floor, points in between climb linearly.
 */
export function storeyOnStair(st: StairDef, storeyOf: (floor: number) => number, p: { x: number; y: number }): number {
  const k = Math.min(Math.max(toStair(st, p).s / st.length, 0), 1);
  return storeyOf(st.from) + (storeyOf(st.to) - storeyOf(st.from)) * k;
}
