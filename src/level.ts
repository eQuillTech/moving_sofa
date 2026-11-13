// Levels are plain data. Plan view coordinates: meters, x right, y down.

export interface Rect { x1: number; y1: number; x2: number; y2: number }
export type FloorKind = 'grass' | 'wood' | 'room';
export interface FloorRect extends Rect { kind: FloorKind }

export interface Level {
  name: string;
  hint: string;
  sofa: { length: number; depth: number; x: number; y: number; angle: number };
  floors: FloorRect[];
  walls: Rect[];
  goal: Rect;
  bounds: Rect;
}

const r = (x1: number, y1: number, x2: number, y2: number): Rect => ({ x1, y1, x2, y2 });

// Corridor width 1.3, sofa 1.9 x 0.7. Passable around a right-angle corner
// (needs w*(cos+sin) >= L*sin*cos + d for all angles; at 45deg: 1.84 >= 1.65).
export const level1: Level = {
  name: 'Level 1 — The Turn',
  hint: 'Get the sofa through the front door, around the corner, and into the living room.',
  sofa: { length: 1.9, depth: 0.7, x: -2.4, y: 0.65, angle: 0 },
  floors: [
    { ...r(-5, -2, 0, 3), kind: 'grass' },
    { ...r(0, 0, 7.3, 1.3), kind: 'wood' },
    { ...r(6, 1.3, 7.3, 6), kind: 'wood' },
    { ...r(3, 6, 11, 10), kind: 'room' },
  ],
  walls: [
    // yard fence
    r(-5.3, -2.3, 0, -2), r(-5.3, -2.3, -5, 3.3), r(-5.3, 3, 0, 3.3),
    // house front wall with a door gap at y 0..1.3
    r(-0.3, -2.3, 0, 0), r(-0.3, 1.3, 0, 3.3),
    // corridor
    r(0, -0.3, 7.6, 0), r(7.3, -0.3, 7.6, 5.7),
    r(0, 1.3, 6, 1.6), r(5.7, 1.3, 6, 5.7),
    // living room
    r(2.7, 5.7, 6, 6), r(7.3, 5.7, 11.3, 6),
    r(2.7, 5.7, 3, 10.3), r(11, 5.7, 11.3, 10.3), r(2.7, 10, 11.3, 10.3),
  ],
  goal: r(4.4, 7.0, 8.9, 9.6),
  bounds: r(-5.3, -2.3, 11.3, 10.3),
};

export const levels: Level[] = [level1];
