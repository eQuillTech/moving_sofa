// Headless check for stairs: drag the sofa from the yard of Level 5, up two flights of stairs, into the goal on floor 2.
import { SofaWorld } from '../src/physics';
import { levels } from '../src/levels';

const level = levels.find(l => l.name.includes('Attic'));
if (!level) throw new Error('Level 5 (The Attic) not found');
const sim = new SofaWorld(level);
const g = level.goal, gx = (g.x1 + g.x2) / 2, gy = (g.y1 + g.y2) / 2;
// Grab-point targets and desired sofa angle at each.
const path: [number, number, number][] = [
  [0.5, 2, 0], [4.6, 2, 0], [5.8, 3.1, 0], [8, 3.1, 0], [11.6, 3.1, 0], // up to the bedrooms
  [11.6, -0.33, 0], [9.5, -0.33, 0], [7, -0.33, 0], [4.5, -0.33, 0], [3.5, 2.5, 0], [gx, gy, 0], // up to floor 2
];
const start = sim.pose();
sim.grab({ x: start.x, y: start.y });
const dt = 1 / 60;
let t = 0, wp = 0, maxY = 0, maxTilt = 0;
const floors: string[] = [];
while (t < 60 && !sim.won && wp < path.length) {
  const [tx, ty, ta] = path[wp];
  const p = sim.pose();
  let da = ta - p.angle; da = Math.atan2(Math.sin(da), Math.cos(da));
  sim.setSpin(Math.max(-1.6, Math.min(1.6, da * 4)));
  sim.setTarget({ x: tx, y: ty });
  sim.update(dt);
  t += dt;
  const e = sim.elevation();
  maxY = Math.max(maxY, e.y); maxTilt = Math.max(maxTilt, Math.abs(e.tilt));
  const label = `floor ${sim.floor}${sim.stair >= 0 ? ' (on stairs)' : ''}`;
  if (floors[floors.length - 1] !== label) floors.push(label);
  if (Math.hypot(p.x - tx, p.y - ty) < 0.2) wp++;
}
for (let i = 0; i < 300 && !sim.won; i++) { sim.setTarget({ x: gx, y: gy }); sim.update(dt); }
const p = sim.pose();
console.log({ t: t.toFixed(1), wp, won: sim.won, floor: sim.floor, x: p.x.toFixed(2), y: p.y.toFixed(2),
  maxHeight: maxY.toFixed(2), maxTiltDeg: (maxTilt * 180 / Math.PI).toFixed(1), penalty: sim.penalty });
console.log(floors.join(' -> '));
