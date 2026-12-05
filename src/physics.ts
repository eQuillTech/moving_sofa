// Pure planck.js simulation: no DOM or rendering, so it can run headless.
import { World, Vec2, PolygonShape, CircleShape, MouseJoint, Body } from 'planck';
import type { Level } from './level';
import { ITEM_SPECS, itemsOf } from './items';
import { nearSofa, sofaParts, sofaVertices } from './sofa';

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
  /** Indices (into level.items) of penalty items the sofa has touched. */
  readonly bumped = new Set<number>();

  constructor(readonly level: Level) {
    this.world = new World({ gravity: new Vec2(0, 0) });
    this.ground = this.world.createBody();

    const walls = this.world.createBody({ type: 'static' });
    for (const quad of level.walls) {
      walls.createFixture({
        shape: new PolygonShape(quad.map(([x, y]) => new Vec2(x, y))),
        friction: 0.2,
      });
    }

    // Furniture: static and solid. Only the sofa is ever grabbed, so items can't be dragged.
    itemsOf(level).forEach((it, i) => {
      const spec = ITEM_SPECS[it.type];
      const body = this.world.createBody({ type: 'static', position: new Vec2(it.x, it.y), angle: it.angle ?? 0, userData: i });
      const shape = spec.shape === 'circle'
        ? new CircleShape(spec.r)
        : new PolygonShape([new Vec2(-spec.w / 2, -spec.d / 2), new Vec2(spec.w / 2, -spec.d / 2), new Vec2(spec.w / 2, spec.d / 2), new Vec2(-spec.w / 2, spec.d / 2)]);
      body.createFixture({ shape, friction: 0.2 });
    });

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
    this.world.on('begin-contact', contact => {
      const a = contact.getFixtureA().getBody(), b = contact.getFixtureB().getBody();
      const other = a === this.sofa ? b : b === this.sofa ? a : null;
      const idx = other?.getUserData();
      if (typeof idx === 'number' && ITEM_SPECS[itemsOf(level)[idx].type].penalty > 0 && !this.won) this.bumped.add(idx);
    });
    for (const poly of sofaParts(s)) {
      this.sofa.createFixture({
        shape: new PolygonShape(poly.map(([x, y]) => new Vec2(x, y))),
        density: 1,
        friction: 0.2,
        restitution: 0,
      });
    }
  }

  /** Points lost so far to bumped items. */
  get penalty(): number {
    let sum = 0;
    for (const i of this.bumped) sum += ITEM_SPECS[itemsOf(this.level)[i].type].penalty;
    return sum;
  }

  pose(): Pose {
    const p = this.sofa.getPosition();
    return { x: p.x, y: p.y, angle: this.sofa.getAngle() };
  }

  /** Is world point p on (or just next to) the sofa? Generous for fingers. */
  hit(p: { x: number; y: number }, margin = 0.25): boolean {
    const l = this.sofa.getLocalPoint(new Vec2(p.x, p.y));
    return nearSofa(this.level.sofa, [l.x, l.y], margin);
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

  /** Every sofa corner in world space. */
  corners(): Vec2[] {
    return sofaVertices(this.level.sofa).map(([x, y]) => this.sofa.getWorldPoint(new Vec2(x, y)));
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
