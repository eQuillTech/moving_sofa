// Pure planck.js simulation: no DOM or rendering, so it can run headless.
import { World, Vec2, PolygonShape, CircleShape, MouseJoint, Body, type Contact } from 'planck';
import { goalFloor, sofaFloor, storeyOf, type Level } from './level';
import { STOREY_H, floorOnStair, fromStair, inStair, storeyOnStair, toStair } from './stairs';
import { ITEM_SPECS, itemsOf } from './items';
import { nearSofa, sofaParts, sofaVertices } from './sofa';

const STEP = 1 / 120;
const WIN_HOLD = 0.4; // seconds the sofa must stay in the goal

export interface Pose { x: number; y: number; angle: number }
/** Sofa height above the main floor (meters, for the 3D view) and its tilt along its length (radians). */
export interface Elevation { y: number; tilt: number }

/** What a static body is: a floor's walls, an item (index into level.allItems), or a staircase's side rails. */
type Tag = { floor: number; item?: number; stair?: number };
/** Half-thickness of the solid rails along both sides of every staircase. */
const RAIL_R = 0.05;

export class SofaWorld {
  readonly world: World;
  readonly sofa: Body;
  private ground: Body;
  private joint: MouseJoint | null = null;
  private acc = 0;
  private inGoal = 0;
  private spinCmd = 0;
  won = false;
  /** Indices (into level.allItems) of penalty items the sofa has touched. */
  readonly bumped = new Set<number>();
  /** Floor the sofa is on: the floor under its center. Changes at the middle of a staircase. */
  floor: number;
  /** Index of the staircase the sofa is touching (one connected to its floor), or -1. */
  stair = -1;

  constructor(readonly level: Level) {
    this.world = new World({ gravity: new Vec2(0, 0) });
    this.ground = this.world.createBody();

    // All floors share one 2D world; preSolve() ignores contacts with floors the sofa isn't on.
    for (const f of level.floorList) {
      const walls = this.world.createBody({ type: 'static', userData: { floor: f.index } satisfies Tag });
      for (const quad of f.walls) {
        walls.createFixture({
          shape: new PolygonShape(quad.map(([x, y]) => new Vec2(x, y))),
          friction: 0.2,
        });
      }
    }
    this.floor = sofaFloor(level);

    // Side rails, so the sofa stays on the stairs whatever the floor outlines do beside them. Without
    // them, the two floors' walls along a staircase must line up exactly where the sofa changes floor.
    (level.stairs ?? []).forEach((st, i) => {
      const rails = this.world.createBody({ type: 'static', userData: { floor: -1, stair: i } satisfies Tag });
      for (const side of [-1, 1]) {
        const t0 = side * (st.width / 2), t1 = side * (st.width / 2 + 2 * RAIL_R);
        const quad = [fromStair(st, 0, t0), fromStair(st, st.length, t0), fromStair(st, st.length, t1), fromStair(st, 0, t1)];
        rails.createFixture({ shape: new PolygonShape(quad.map(([x, y]) => new Vec2(x, y))), friction: 0.2 });
      }
    });

    // Furniture: static and solid. Only the sofa is ever grabbed, so items can't be dragged.
    itemsOf(level).forEach((it, i) => {
      const spec = ITEM_SPECS[it.type];
      const body = this.world.createBody({ type: 'static', position: new Vec2(it.x, it.y), angle: it.angle ?? 0, userData: { floor: it.floor, item: i } satisfies Tag });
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
    this.world.on('pre-solve', contact => this.preSolve(contact));
    for (const poly of sofaParts(s)) {
      this.sofa.createFixture({
        shape: new PolygonShape(poly.map(([x, y]) => new Vec2(x, y))),
        density: 1,
        friction: 0.2,
        restitution: 0,
      });
    }
  }

  /**
   * Called for every touching contact before it is resolved. A contact only counts if the wall or item is
   * on the floor where the touching part of the sofa is. Off the stairs that is the sofa's floor; on the
   * stairs, the half of the staircase the contact point is in decides; the stairs' own rails always count.
   */
  private preSolve(contact: Contact) {
    const a = contact.getFixtureA().getBody(), b = contact.getFixtureB().getBody();
    const other = a === this.sofa ? b : b === this.sofa ? a : null;
    const tag = other?.getUserData() as Tag | undefined;
    if (!tag) return;
    if (tag.stair !== undefined) { // rails count on both floors the staircase joins
      const st = this.level.stairs![tag.stair];
      if (this.floor !== st.from && this.floor !== st.to) contact.setEnabled(false);
      return;
    }
    const n = contact.getManifold().pointCount;
    const pts = contact.getWorldManifold(null)?.points.slice(0, n) ?? [];
    const p = pts.length
      ? { x: pts.reduce((t, q) => t + q.x, 0) / pts.length, y: pts.reduce((t, q) => t + q.y, 0) / pts.length }
      : this.sofa.getPosition();
    // On the stairs the rails do the job of walls. Floor walls reaching into the staircase are ignored: the
    // sofa can be deep inside one, and its contact point then jumps between halves, so it would eject the sofa.
    const st = this.level.stairs?.[this.stair];
    if (st && tag.item === undefined && inStair(st, p)) { contact.setEnabled(false); return; }
    if (this.floorAt(p) !== tag.floor) { contact.setEnabled(false); return; }
    if (tag.item !== undefined && !this.won && ITEM_SPECS[itemsOf(this.level)[tag.item].type].penalty > 0) this.bumped.add(tag.item);
  }

  /** Floor of a point of the sofa. */
  private floorAt(p: { x: number; y: number }): number {
    const st = this.level.stairs?.[this.stair];
    return st ? floorOnStair(st, p) : this.floor;
  }

  /** Find the staircase the sofa touches and update its floor. */
  private updateStairs() {
    const stairs = this.level.stairs ?? [];
    const pts = [this.sofa.getPosition(), ...this.corners()];
    this.stair = stairs.findIndex(st =>
      (st.from === this.floor || st.to === this.floor) && pts.some(p => inStair(st, p, 0.02)));
    const st = stairs[this.stair];
    if (st) this.floor = floorOnStair(st, this.sofa.getPosition());
  }

  /** Height and tilt of the sofa, from where its two ends are on the stairs. */
  elevation(): Elevation {
    const st = this.level.stairs?.[this.stair];
    const storey = storeyOf(this.level);
    if (!st) return { y: storey(this.floor) * STOREY_H, tilt: 0 };
    const L = this.level.sofa.length;
    const ends = [this.sofa.getWorldPoint(new Vec2(-L / 2, 0)), this.sofa.getWorldPoint(new Vec2(L / 2, 0))];
    const [h0, h1] = ends.map(p => storeyOnStair(st, storey, p) * STOREY_H);
    return { y: (h0 + h1) / 2, tilt: Math.atan2(h1 - h0, L) };
  }

  /** How far along the current staircase the sofa's center is (0..1), or null off the stairs. */
  stairProgress(): number | null {
    const st = this.level.stairs?.[this.stair];
    return st ? Math.min(Math.max(toStair(st, this.sofa.getPosition()).s / st.length, 0), 1) : null;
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
      this.updateStairs();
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
    const inside = this.floor === goalFloor(this.level) && this.stair < 0 && this.corners().every(c => c.x >= g.x1 && c.x <= g.x2 && c.y >= g.y1 && c.y <= g.y2);
    this.inGoal = inside ? this.inGoal + STEP : 0;
    if (this.inGoal >= WIN_HOLD) {
      this.won = true;
      this.release();
      this.spinCmd = 0;
    }
  }
}
