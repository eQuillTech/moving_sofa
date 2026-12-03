// Headless check: can a scripted "player" drag the sofa through level 1?
import { SofaWorld } from '../src/physics';
import { levels } from '../src/levels';
const level1 = levels[0];

const sim = new SofaWorld(level1);
const gx = (level1.goal.x1 + level1.goal.x2) / 2, gy = (level1.goal.y1 + level1.goal.y2) / 2;
// Waypoints for the grab point's target, with desired sofa angle at each.
const path: [number, number, number][] = [
  [-2.4, 0.65, 0], [0.5, 0.65, 0], [3.5, 0.65, 0], [5.4, 0.65, 0],
  [6.0, 0.95, Math.PI / 4], [6.65, 1.9, Math.PI / 2], [6.65, 4, Math.PI / 2],
  [6.65, 6.8, Math.PI / 2], [6.65, 8.3, Math.PI / 2], [gx, gy, Math.PI / 2],
];
const grab = sim.pose();
sim.grab({ x: grab.x, y: grab.y });
let t = 0, wp = 1;
const dt = 1 / 60;
while (t < 90 && !sim.won && wp < path.length) {
  const [tx, ty, ta] = path[wp];
  const p = sim.pose();
  // Rotate toward the desired angle (what the rotate buttons do).
  let da = ta - p.angle;
  da = Math.atan2(Math.sin(da), Math.cos(da));
  sim.setSpin(Math.max(-1.6, Math.min(1.6, da * 4)));
  sim.setTarget({ x: tx, y: ty });
  sim.update(dt);
  t += dt;
  if (Math.hypot(p.x - tx, p.y - ty) < 0.15) wp++;
}
for (let i = 0; i < 300 && !sim.won; i++) { const q = sim.pose(); sim.setSpin(Math.max(-1.6, Math.min(1.6, (Math.PI / 2 - q.angle) * 4))); sim.setTarget({ x: gx, y: gy }); sim.update(dt); }
const p = sim.pose();
console.log({ t: t.toFixed(1), wp, won: sim.won, x: p.x.toFixed(2), y: p.y.toFixed(2), angle: p.angle.toFixed(2) });
