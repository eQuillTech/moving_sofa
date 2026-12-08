import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { goalFloor, sofaFloor, storeyOf, type Floor, type Level, type FloorKind, type Pt } from './level';
import type { Elevation, Pose } from './physics';
import { STOREY_H, type StairDef } from './stairs';
import { hasWings, bendRad } from './sofa';
import { ITEM_SPECS, itemsOf, type ItemType } from './items';

const TILT = THREE.MathUtils.degToRad(12);
const FOV = 35;
const WALL_H = 0.8;
const FLOOR_COLOR: Record<FloorKind, number> = { grass: 0x7fb069, wood: 0xc99a62, room: 0xe6d3b3 };

// Models are built around the footprint center, on the floor, "front" toward +z.
const std = (color: number, roughness = 0.8) => new THREE.MeshStandardMaterial({ color, roughness });
const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
};
const cyl = (rTop: number, rBot: number, h: number, y: number, mat: THREE.Material, open = false) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, 24, 1, open), mat);
  m.position.y = y;
  return m;
};

const MODELS: Record<ItemType, () => THREE.Group> = {
  lamp() {
    const g = new THREE.Group(), r = (ITEM_SPECS.lamp as { r: number }).r;
    const metal = std(0x44484f, 0.5);
    g.add(cyl(r * 0.9, r * 0.9, 0.04, 0.02, metal));
    g.add(cyl(0.02, 0.02, 1.45, 0.76, metal));
    const shade = new THREE.MeshStandardMaterial({ color: 0xf5e6b8, roughness: 0.9, side: THREE.DoubleSide, emissive: 0x3a3010 });
    g.add(cyl(r * 0.7, r, 0.3, 1.5, shade, true));
    return g;
  },
  shelf() {
    const g = new THREE.Group(), s = ITEM_SPECS.shelf as { w: number; d: number };
    const wood = std(0x7a5232), H = 1.4, t = 0.04;
    g.add(box(t, H, s.d, -s.w / 2 + t / 2, H / 2, 0, wood));
    g.add(box(t, H, s.d, s.w / 2 - t / 2, H / 2, 0, wood));
    g.add(box(s.w, H, 0.02, 0, H / 2, -s.d / 2 + 0.01, std(0x5c3d24)));
    const colors = [0xb33a3a, 0x3a6fb3, 0x3ab36a, 0xd9a93a, 0x8a4fb3];
    for (let i = 0; i < 5; i++) {
      const y = i * (H - t) / 4 + t / 2;
      g.add(box(s.w - 2 * t, t, s.d, 0, y, 0, wood));
      if (i < 4) for (let j = 0; j < 6; j++) {
        const bh = 0.14 + ((i * 7 + j * 3) % 5) * 0.02; // stays below the next shelf board (gap is 0.26)
        g.add(box(0.07, bh, s.d - 0.1, -s.w / 2 + 0.12 + j * 0.15, y + t / 2 + bh / 2, 0.02, std(colors[(i + j) % colors.length], 0.7)));
      }
    }
    return g;
  },
  chair() {
    const g = new THREE.Group(), s = ITEM_SPECS.chair as { w: number; d: number };
    const wood = std(0x9a6b3f), seat = std(0xb85c4a, 0.85);
    g.add(box(s.w, 0.06, s.d, 0, 0.45, 0, seat));
    g.add(box(s.w, 0.5, 0.05, 0, 0.73, -s.d / 2 + 0.025, wood));
    for (const sx of [-1, 1]) for (const sz of [-1, 1])
      g.add(box(0.05, 0.42, 0.05, sx * (s.w / 2 - 0.035), 0.21, sz * (s.d / 2 - 0.035), wood));
    return g;
  },
  twinBed: () => bed(ITEM_SPECS.twinBed as BoxSpec, 1, 0x5b7fa8),
  kingBed: () => bed(ITEM_SPECS.kingBed as BoxSpec, 2, 0x8a5a7a),
  vase() {
    const g = new THREE.Group(), r = (ITEM_SPECS.vase as { r: number }).r;
    const glaze = std(0x2f6f8f, 0.3);
    g.add(cyl(r * 0.75, r * 0.55, 0.25, 0.125, glaze)); // foot to belly
    g.add(cyl(r * 0.45, r * 0.75, 0.3, 0.4, glaze));    // belly to neck
    g.add(cyl(r * 0.5, r * 0.45, 0.08, 0.59, glaze));   // lip
    const stem = std(0x3f7a3a), petals = [0xe85d75, 0xf2c14e, 0xffffff, 0xc77dff, 0xff8c42];
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2, lean = 0.18 + (k % 3) * 0.08, len = 0.45 + (k % 2) * 0.12;
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 6), stem);
      s.position.set(Math.cos(a) * Math.sin(lean) * len / 2, 0.6 + Math.cos(lean) * len / 2, Math.sin(a) * Math.sin(lean) * len / 2);
      s.rotation.set(Math.sin(a) * lean, 0, -Math.cos(a) * lean);
      g.add(s);
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), std(petals[k % petals.length], 0.7));
      f.position.set(Math.cos(a) * Math.sin(lean) * len, 0.6 + Math.cos(lean) * len, Math.sin(a) * Math.sin(lean) * len);
      g.add(f);
    }
    return g;
  },
  statue() {
    const g = new THREE.Group(), s = ITEM_SPECS.statue as BoxSpec;
    const marble = std(0xe8e4dc, 0.35), stone = std(0xbdb6aa, 0.6);
    g.add(box(s.w, 0.08, s.d, 0, 0.04, 0, stone));
    g.add(box(s.w * 0.8, 0.8, s.d * 0.8, 0, 0.48, 0, marble));
    g.add(box(s.w, 0.06, s.d, 0, 0.91, 0, stone));
    g.add(cyl(0.09, 0.13, 0.5, 1.19, marble));   // body
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), marble);
    head.position.y = 1.53; g.add(head);
    for (const sx of [-1, 1]) {                   // arms
      const arm = cyl(0.03, 0.035, 0.4, 0, marble);
      arm.position.set(sx * 0.13, 1.2, 0); arm.rotation.z = sx * 0.15; g.add(arm);
    }
    return g;
  },
  desk() {
    const g = new THREE.Group(), s = ITEM_SPECS.desk as BoxSpec;
    const wood = std(0x8b6a4a), dark = std(0x5c4430), H = 0.75;
    g.add(box(s.w, 0.04, s.d, 0, H - 0.02, 0, wood));
    g.add(box(0.42, H - 0.04, s.d - 0.04, s.w / 2 - 0.23, (H - 0.04) / 2, 0, wood)); // drawers
    for (let k = 0; k < 3; k++) g.add(box(0.36, 0.18, 0.01, s.w / 2 - 0.23, 0.12 + k * 0.23, s.d / 2 - 0.015, dark));
    for (const sz of [-1, 1]) g.add(box(0.05, H - 0.04, 0.05, -s.w / 2 + 0.05, (H - 0.04) / 2, sz * (s.d / 2 - 0.05), dark));
    g.add(box(s.w - 0.5, 0.35, 0.02, -0.2, H - 0.25, -s.d / 2 + 0.03, wood)); // modesty panel
    g.add(box(0.34, 0.02, 0.24, -0.2, H + 0.01, 0.05, std(0x33373d, 0.4)));      // laptop
    return g;
  },
  recliner() {
    const g = new THREE.Group(), s = ITEM_SPECS.recliner as BoxSpec;
    const leather = std(0x6b4a33, 0.55), arm = 0.16;
    g.add(box(s.w, 0.3, s.d, 0, 0.15, 0, leather));                                       // base
    g.add(box(s.w - 2 * arm, 0.14, s.d - 0.2, 0, 0.37, 0.08, std(0x7a5640, 0.6)));       // seat cushion
    for (const sx of [-1, 1]) g.add(box(arm, 0.32, s.d - 0.05, sx * (s.w / 2 - arm / 2), 0.46, 0.02, leather)); // arms
    const back = box(s.w - 2 * arm + 0.04, 0.7, 0.2, 0, 0.72, -s.d / 2 + 0.16, leather);
    back.rotation.x = -0.2; g.add(back);
    return g;
  },
};

type BoxSpec = { w: number; d: number };
/** A bed: headboard at the back (-z), pillows, mattress and a blanket over the foot end. */
function bed(s: BoxSpec, pillows: number, blanket: number): THREE.Group {
  const g = new THREE.Group();
  const wood = std(0x6e4b2f), linen = std(0xf4f1ea, 0.9);
  g.add(box(s.w, 0.28, s.d, 0, 0.14, 0, wood));
  g.add(box(s.w - 0.06, 0.22, s.d - 0.08, 0, 0.39, 0.02, linen));
  g.add(box(s.w - 0.02, 0.05, s.d * 0.62, 0, 0.52, s.d / 2 - s.d * 0.31 - 0.02, std(blanket, 0.85)));
  g.add(box(s.w, 0.95, 0.07, 0, 0.475, -s.d / 2 + 0.035, wood));
  const pw = (s.w - 0.2) / pillows;
  for (let k = 0; k < pillows; k++) g.add(box(pw - 0.08, 0.12, 0.34, -s.w / 2 + 0.1 + pw * (k + 0.5), 0.56, -s.d / 2 + 0.3, linen));
  return g;
}

export type ZoomMode = 'fit' | 'follow';

export class View {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
  private sofa = new THREE.Group();
  private levelGroup = new THREE.Group(); // everything specific to the current level
  private floorGroups: THREE.Group[] = []; // one per floor; only the viewed floor is visible
  /** Floor being shown. */
  floor = 0;
  /** Height of the plane used to turn taps into plan points: the sofa's height, so grabbing works on stairs. */
  private pickHeight = 0.35;
  private sun!: THREE.DirectionalLight;
  private goalMat!: THREE.MeshBasicMaterial;
  private itemGroups: THREE.Group[] = [];
  private flagged = new Set<number>(); // penalty items already shown as bumped
  private center = new THREE.Vector2();
  private dist = 20;
  private raycaster = new THREE.Raycaster();
  private t = 0;
  zoom: ZoomMode = 'fit';

  private level!: Level;
  /** Staircase meshes, for tap-to-peek: which staircase, drawn on which floor. */
  private stairPicks: { obj: THREE.Object3D; index: number; floor: number }[] = [];
  /** While peeking at another floor, the camera follows this plan point instead of the sofa. */
  focusOverride: { x: number; y: number } | null = null;

  constructor(private canvas: HTMLCanvasElement, level: Level) {
    // "?lite" is for old GPUs: no antialiasing, no shadows, 1x pixel ratio.
    const lite = new URLSearchParams(location.search).has('lite');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !lite });
    this.renderer.setPixelRatio(lite ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !lite;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.localClippingEnabled = true; // cuts stairwells out of upper floors
    this.scene.background = new THREE.Color(0x2b2f36);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f70, 1.1));
    this.scene.add(this.levelGroup);
    this.createSun();
    this.setLevel(level);
    this.resize();
    this.snapCamera();
  }

  /** Replace the scene contents with a new level. */
  setLevel(level: Level) {
    this.level = level;
    for (const child of [...this.levelGroup.children]) {
      this.levelGroup.remove(child);
      child.traverse(o => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          (mat as THREE.MeshBasicMaterial).map?.dispose();
          mat.dispose();
        }
      });
    }
    this.placeSun();
    this.floorGroups = level.floorList.map(() => new THREE.Group());
    this.levelGroup.add(...this.floorGroups);
    for (const f of level.floorList) this.buildFloor(f);
    this.stairPicks = [];
    (level.stairs ?? []).forEach((st, index) => {
      for (const f of [st.from, st.to]) {
        const obj = this.buildStairs(st, f);
        this.floorGroups[f].add(obj);
        this.stairPicks.push({ obj, index, floor: f });
      }
    });
    this.goalMat = this.buildGoal();
    this.buildItems();
    this.showFloor(sofaFloor(level));
    this.sofa = new THREE.Group();
    this.buildSofa();
    this.levelGroup.add(this.sofa);
    const b = level.bounds;
    this.center.set((b.x1 + b.x2) / 2, (b.y1 + b.y2) / 2);
    this.snapCamera();
  }

  private createSun() {
    const sun = (this.sun = new THREE.DirectionalLight(0xffffff, 2.0));
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.castShadow = this.renderer.shadowMap.enabled;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 80;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun, sun.target);
  }

  /** Aim the sun and size its shadow map to cover the current level. */
  private placeSun() {
    const b = this.level.bounds;
    const cx = (b.x1 + b.x2) / 2, cz = (b.y1 + b.y2) / 2;
    const half = Math.max(b.x2 - b.x1, b.y2 - b.y1) / 2 + 2;
    this.sun.position.set(cx - 6, 18, cz - 4);
    this.sun.target.position.set(cx, 0, cz);
    const cam = this.sun.shadow.camera;
    cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half;
    cam.updateProjectionMatrix();
  }

  /** Flat polygon in the plan (x, y) -> world (x, height, y). */
  private flatShape(poly: Pt[]): THREE.Shape {
    return new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, -y)));
  }

  /** Show only one floor (the others are hidden). */
  showFloor(index: number) {
    this.floor = index;
    this.floorGroups.forEach((g, i) => (g.visible = i === index));
  }

  /** Planes that cut the rectangles of staircases leading down from this floor out of its floor surface. */
  private stairwellClip(f: Floor): THREE.Plane[] | null {
    const storey = storeyOf(this.level);
    const st = (this.level.stairs ?? []).find(s =>
      (s.from === f.index || s.to === f.index) && Math.min(storey(s.from), storey(s.to)) < f.level);
    if (!st) return null; // (only one stairwell per floor is cut out)
    const c = Math.cos(st.angle), n = Math.sin(st.angle);
    const d = new THREE.Vector3(c, 0, n), across = new THREE.Vector3(-n, 0, c);
    const mid = new THREE.Vector3(st.x, 0, st.y);
    // Outward normals: with clipIntersection, only points behind all four planes (inside the rectangle) are cut.
    return [
      [d, st.length / 2], [d.clone().negate(), st.length / 2], [across, st.width / 2], [across.clone().negate(), st.width / 2],
    ].map(([nv, half]) => {
      const normal = nv as THREE.Vector3;
      return new THREE.Plane(normal, -normal.dot(mid) - (half as number));
    });
  }

  private buildFloor(f: Floor) {
    const group = this.floorGroups[f.index];
    const clip = this.stairwellClip(f);
    const addFloor = (poly: Pt[], color: number, y: number, cut: Pt[][] = []) => {
      const shape = this.flatShape(poly);
      for (const h of cut) shape.holes.push(this.flatShape(h));
      const g = new THREE.ShapeGeometry(shape);
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
        color, roughness: 0.9, side: THREE.DoubleSide,
        clippingPlanes: clip ?? undefined, clipIntersection: true,
      }));
      m.position.y = y;
      m.receiveShadow = true;
      group.add(m);
    };
    addFloor(f.outline, FLOOR_COLOR.wood, 0, f.holes);
    for (const z of f.zones) addFloor(z.poly, FLOOR_COLOR[z.kind], 0.004);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xf3efe8, roughness: 0.8 });
    const topMat = new THREE.MeshStandardMaterial({ color: 0xd9d2c5, roughness: 0.8 });
    // Holes are solid blocks: cap them at wall height.
    for (const h of f.holes) {
      const g = new THREE.ShapeGeometry(this.flatShape(h));
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, topMat);
      m.position.y = WALL_H;
      m.receiveShadow = true;
      group.add(m);
    }
    for (const quad of f.walls) {
      const g = new THREE.ExtrudeGeometry(this.flatShape(quad), { depth: WALL_H, bevelEnabled: false });
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, [topMat, wallMat]); // group 0: caps, group 1: sides
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    }
  }

  /**
   * A staircase as seen from one of its floors: steps rising (or sinking into a stairwell) from that floor's
   * height, railings along both sides, and stairwell walls below the floor where it goes down.
   */
  private buildStairs(st: StairDef, floor: number): THREE.Group {
    const storey = storeyOf(this.level);
    const base = storey(floor);
    const h0 = (storey(st.from) - base) * STOREY_H, h1 = (storey(st.to) - base) * STOREY_H; // at s = 0 and s = length
    const L = st.length, W = st.width, rise = h1 - h0;
    const g = new THREE.Group();
    g.position.set(st.x, 0, st.y);
    g.rotation.y = -st.angle; // local x runs along the stairs (s), local z across (t)
    const bottom = Math.min(h0, h1), n = Math.max(2, Math.round(Math.abs(rise) / 0.17));
    for (let i = 0; i < n; i++) {
      const top = h0 + rise * ((rise > 0 ? i + 1 : i) / n);
      // Steps that climb past the walls toward the floor above fade out, so they don't hide the room.
      const fade = Math.min(Math.max((top - WALL_H) / (STOREY_H - WALL_H), 0), 1);
      const mat = new THREE.MeshStandardMaterial({
        color: i % 2 ? 0xa77b4f : 0xb58858, roughness: 0.8, transparent: fade > 0, opacity: 1 - 0.85 * fade,
      });
      const step = box(L / n, Math.max(top - bottom, 0.02), W, -L / 2 + (i + 0.5) * (L / n), (top + bottom) / 2, 0, mat);
      step.castShadow = fade === 0; step.receiveShadow = true;
      g.add(step);
    }
    // Railings: a handrail following the slope on posts, on both sides.
    const rail = std(0x5a3d26, 0.6), slope = Math.atan2(rise, L), len = Math.hypot(L, rise);
    for (const side of [-1, 1]) {
      const z = side * (W / 2 - 0.05);
      const hand = box(len, 0.05, 0.05, 0, (h0 + h1) / 2 + 0.9, z, rail);
      hand.rotation.z = slope;
      g.add(hand);
      for (let k = 0; k <= 4; k++) {
        const x = -L / 2 + (k / 4) * L, y = h0 + rise * (k / 4);
        g.add(box(0.04, 0.9, 0.04, x, y + 0.45, z, rail));
      }
    }
    // Going down: line the stairwell below this floor.
    if (bottom < 0) {
      const well = std(0x8c8478, 0.9);
      for (const side of [-1, 1]) g.add(box(L, -bottom, 0.04, 0, bottom / 2, side * (W / 2 + 0.02), well));
      g.add(box(0.04, -bottom, W, (h0 < h1 ? -L / 2 - 0.02 : L / 2 + 0.02), bottom / 2, 0, well));
    }
    return g;
  }

  private buildGoal(): THREE.MeshBasicMaterial {
    const g = this.level.goal;
    const c = document.createElement('canvas');
    // Same line weight and dash length in meters for every goal size (matches the look of level 2's goal).
    const PX = 218; // canvas pixels per meter
    c.width = Math.round((g.x2 - g.x1) * PX); c.height = Math.round((g.y2 - g.y1) * PX);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgba(80, 220, 140, 0.28)';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = 'rgba(30, 160, 90, 1)';
    ctx.lineWidth = 16;
    ctx.setLineDash([52, 36]);
    ctx.strokeRect(16, 16, c.width - 32, c.height - 32);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(g.x2 - g.x1, g.y2 - g.y1), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set((g.x1 + g.x2) / 2, 0.015, (g.y1 + g.y2) / 2);
    this.floorGroups[goalFloor(this.level)].add(m);
    return mat;
  }

  private buildItems() {
    this.itemGroups = []; this.flagged.clear();
    itemsOf(this.level).forEach(it => {
      const g = MODELS[it.type]();
      g.position.set(it.x, 0, it.y);
      g.rotation.y = -(it.angle ?? 0);
      g.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.floorGroups[it.floor].add(g);
      this.itemGroups.push(g);
    });
  }

  /** Tint penalty items red once the sofa has bumped them. */
  markBumped(bumped: ReadonlySet<number>) {
    if (bumped.size === this.flagged.size) return;
    for (const i of bumped) {
      if (this.flagged.has(i) || !this.itemGroups[i]) continue;
      this.flagged.add(i);
      this.itemGroups[i].traverse(o => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m?.emissive) m.emissive.set(0xd02020);
      });
    }
  }

  private buildSofa() {
    const shape = this.level.sofa;
    const L = shape.length, D = shape.depth;
    const fabric = new THREE.MeshStandardMaterial({ color: 0x3f6fb5, roughness: 0.85 });
    const cushion = new THREE.MeshStandardMaterial({ color: 0x5a8bd1, roughness: 0.85 });
    const add = (g: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, 0.06), mat);
      m.position.set(x, y, z);
      m.castShadow = true; m.receiveShadow = true;
      g.add(m);
    };
    const backT = 0.2, armT = 0.18;

    // One straight section, centered at the origin, back on the -z side.
    const section = (len: number, armStart: boolean, armEnd: boolean, cushStart: number, cushEnd: number) => {
      const g = new THREE.Group();
      add(g, len, 0.3, D, 0, 0.15, 0, fabric);                          // base
      add(g, len, 0.55, backT, 0, 0.45, -(D / 2 - backT / 2), fabric);  // back
      if (armStart) add(g, armT, 0.42, D, -len / 2 + armT / 2, 0.36, 0, fabric);
      if (armEnd) add(g, armT, 0.42, D, len / 2 - armT / 2, 0.36, 0, fabric);
      const c0 = -len / 2 + (armStart ? armT : 0) + cushStart;
      const c1 = len / 2 - (armEnd ? armT : 0) - cushEnd;
      const n = Math.max(1, Math.round((c1 - c0) / 0.9));
      const cw = (c1 - c0) / n;
      if (cw > 0.1) for (let i = 0; i < n; i++)
        add(g, cw - 0.03, 0.14, D - backT - 0.03, c0 + cw * (i + 0.5), 0.37, backT / 2, cushion);
      return g;
    };

    if (!hasWings(shape)) {
      this.sofa.add(section(L, true, true, 0, 0));
      return;
    }
    // Wings hinge at the outer back corners and bend toward the seat side.
    const inset = D * Math.sin(bendRad(shape)); // keep cushions from overlapping at the joint
    this.sofa.add(section(L, false, false, inset, inset));
    for (const side of [1, -1]) {
      const pivot = new THREE.Group();
      pivot.position.set((side * L) / 2, 0, -D / 2);
      pivot.scale.x = side;                // mirror for the left wing
      pivot.rotation.y = -side * bendRad(shape);
      const w = shape.wing!;
      const wing = section(w, false, true, 0, 0);
      wing.position.set(w / 2, 0, D / 2);  // wing frame: origin at its outer back corner
      pivot.add(wing);
      this.sofa.add(pivot);
    }
  }

  /** Place the sofa. `e` is its height above the main floor and its tilt on stairs. */
  setPose(p: Pose, e: Elevation = { y: 0, tilt: 0 }) {
    const y = e.y - storeyOf(this.level)(this.floor) * STOREY_H; // relative to the floor being shown
    this.sofa.position.set(p.x, y, p.y);
    this.sofa.rotation.set(0, -p.angle, e.tilt, 'YZX'); // turn, then tip along the sofa's length
    this.pickHeight = y + 0.35;
    this.focus.set(p.x, p.y);
  }
  private focus = new THREE.Vector2();

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private target(): { c: THREE.Vector2; d: number } {
    const b = this.level.bounds;
    const aspect = this.camera.aspect;
    const k = 2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    if (this.zoom === 'fit') {
      const bw = (b.x2 - b.x1) * 1.04, bh = (b.y2 - b.y1) * 1.12;
      return { c: this.center, d: Math.max(bw / aspect, bh) / k };
    }
    // Meters visible along the screen's shorter side: tighter on phones.
    const minDim = Math.min(window.innerWidth, window.innerHeight) < 700 ? 8 : 11;
    const vh = aspect >= 1 ? minDim : minDim / aspect;
    const vw = vh * aspect;
    const f = this.focusOverride ?? this.focus;
    const c = new THREE.Vector2(
      THREE.MathUtils.clamp(f.x, b.x1 + vw / 2, Math.max(b.x1 + vw / 2, b.x2 - vw / 2)),
      THREE.MathUtils.clamp(f.y, b.y1 + vh / 2, Math.max(b.y1 + vh / 2, b.y2 - vh / 2)),
    );
    return { c, d: vh / k };
  }

  private placeCamera() {
    const { x, y } = this.center;
    this.camera.position.set(x, this.dist * Math.cos(TILT), y + this.dist * Math.sin(TILT));
    this.camera.lookAt(x, 0, y);
    this.camera.updateMatrixWorld();
  }

  private snapCamera() {
    const t = this.target();
    this.center.copy(t.c); this.dist = t.d;
    this.placeCamera();
  }

  /** Index of the staircase drawn under a screen point on the floor being shown, or -1. */
  pickStair(clientX: number, clientY: number): number {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const shown = this.stairPicks.filter(p => p.floor === this.floor);
    const hit = this.raycaster.intersectObjects(shown.map(p => p.obj), true)[0];
    if (!hit) return -1;
    for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) {
      const p = shown.find(q => q.obj === o);
      if (p) return p.index;
    }
    return -1;
  }

  set sofaVisible(v: boolean) { this.sofa.visible = v; }

  /** Project a screen point onto the horizontal plane at the given height. */
  screenToWorld(clientX: number, clientY: number, height = this.pickHeight): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -height), hit);
    return { x: hit.x, y: hit.z };
  }

  render(dt: number, won: boolean, bumped: ReadonlySet<number> = new Set()) {
    this.t += dt;
    const t = this.target();
    const a = 1 - Math.exp(-5 * dt);
    this.center.lerp(t.c, a);
    this.dist += (t.d - this.dist) * a;
    this.placeCamera();
    this.markBumped(bumped);
    this.goalMat.opacity = won ? 1 : 0.75 + 0.25 * Math.sin(this.t * 3);
    this.renderer.render(this.scene, this.camera);
  }
}
