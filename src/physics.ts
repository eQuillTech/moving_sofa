// Pure planck.js simulation: no DOM or rendering, so it can run headless.
import { World, Vec2, Box, MouseJoint, Body } from 'planck';
import type { Level } from './level';

const STEP = 1 / 120;
const WIN_HOLD = 0.4; // seconds the sofa must stay in the goal

export interface Pose { x: number; y: number; angle: number }

export class SofaWorld {
  readonly world: World;
  readonly sofa: Body;
  private ground: Body;
  private joint: MouseJoint | null = null;
  private acc = 0;
  private inGoal = 0;
  private spinCmd = 0;
  won = false;

  constructor(readonly level: Level) {
    this.world = new World({ gravity: new Vec2(0, 0) });
    this.ground = this.world.createBody();

    const walls = this.world.createBody({ type: 'static' });
    for (const w of level.walls) {
      const hw = (w.x2 - w.x1) / 2, hh = (w.y2 - w.y1) / 2;
      walls.createFixture({
        shape: new Box(hw, hh, new Vec2(w.x1 + hw, w.y1 + hh), 0),
        friction: 0.2,
      });
    }

    const s = level.sofa;
    // Top-down view: strong damping stands in for floor friction.
    this.sofa = this.world.createBody({
      type: 'dynamic',
      position: new Vec2(s.x, s.y),
      angle: s.angle,
      linearDamping: 6,
      angularDamping: 10,
      bullet: true,
    });
    this.sofa.createFixture({
      shape: new Box(s.length / 2, s.depth / 2),
      density: 1,
      friction: 0.2,
      restitution: 0,
    });
  }

  pose(): Pose {
    const p = this.sofa.getPosition();
    return { x: p.x, y: p.y, angle: this.sofa.getAngle() };
  }

  /** Is world point p on (or just next to) the sofa? Generous for fingers. */
  hit(p: { x: number; y: number }, margin = 0.25): boolean {
    const l = this.sofa.getLocalPoint(new Vec2(p.x, p.y));
    const s = this.level.sofa;
    return Math.abs(l.x) <= s.length / 2 + margin && Math.abs(l.y) <= s.depth / 2 + margin;
  }

  grab(p: { x: number; y: number }): boolean {
    if (this.won || this.joint || !this.hit(p)) return false;
    this.joint = new MouseJoint(
      { maxForce: 60 * this.sofa.getMass(), frequencyHz: 5, dampingRatio: 0.9 },
      this.ground, this.sofa, new Vec2(p.x, p.y),
    );
    this.world.createJoint(this.joint);
    this.sofa.setAwake(true);
    return true;
  }

  setTarget(p: { x: number; y: number }) {
    this.joint?.setTarget(new Vec2(p.x, p.y));
  }

  release() {
    if (this.joint) { this.world.destroyJoint(this.joint); this.joint = null; }
  }

  get grabbing() { return this.joint !== null; }

  /** Commanded rotation speed (rad/s) applied until changed. */
  setSpin(omega: number) { this.spinCmd = omega; }

  update(dt: number) {
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= STEP) {
      if (this.spinCmd !== 0 && !this.won) {
        this.sofa.setAngularVelocity(this.spinCmd);
        this.sofa.setAwake(true);
      }
      this.world.step(STEP, 8, 3);
      this.acc -= STEP;
      this.checkWin();
    }
  }

  /** The four sofa corners in world space. */
  corners(): Vec2[] {
    const { length: L, depth: D } = this.level.sofa;
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) =>
      this.sofa.getWorldPoint(new Vec2((a * L) / 2, (b * D) / 2)));
  }

  private checkWin() {
    if (this.won) return;
    const g = this.level.goal;
    const inside = this.corners().every(c => c.x >= g.x1 && c.x <= g.x2 && c.y >= g.y1 && c.y <= g.y2);
    this.inGoal = inside ? this.inGoal + STEP : 0;
    if (this.inGoal >= WIN_HOLD) {
      this.won = true;
      this.release();
      this.spinCmd = 0;
    }
  }
}
