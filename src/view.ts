import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Level, FloorKind, Pt } from './level';
import type { Pose } from './physics';
import { hasWings, bendRad } from './sofa';

const TILT = THREE.MathUtils.degToRad(12);
const FOV = 35;
const WALL_H = 0.8;
const FLOOR_COLOR: Record<FloorKind, number> = { grass: 0x7fb069, wood: 0xc99a62, room: 0xe6d3b3 };

export type ZoomMode = 'fit' | 'follow';

export class View {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
  private sofa = new THREE.Group();
  private levelGroup = new THREE.Group(); // everything specific to the current level
  private sun!: THREE.DirectionalLight;
  private goalMat!: THREE.MeshBasicMaterial;
  private center = new THREE.Vector2();
  private dist = 20;
  private raycaster = new THREE.Raycaster();
  private t = 0;
  zoom: ZoomMode = 'fit';

  private level!: Level;

  constructor(private canvas: HTMLCanvasElement, level: Level) {
    // "?lite" is for old GPUs: no antialiasing, no shadows, 1x pixel ratio.
    const lite = new URLSearchParams(location.search).has('lite');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !lite });
    this.renderer.setPixelRatio(lite ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !lite;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
    this.buildLevel();
    this.goalMat = this.buildGoal();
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

  private buildLevel() {
    const holes = (this.level.holes ?? []).filter(h => h.length >= 3);
    const addFloor = (poly: Pt[], color: number, y: number, cut: Pt[][] = []) => {
      const shape = this.flatShape(poly);
      for (const h of cut) shape.holes.push(this.flatShape(h));
      const g = new THREE.ShapeGeometry(shape);
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
        color, roughness: 0.9, side: THREE.DoubleSide,
      }));
      m.position.y = y;
      m.receiveShadow = true;
      this.levelGroup.add(m);
    };
    addFloor(this.level.outline, FLOOR_COLOR.wood, 0, holes);
    for (const z of this.level.zones ?? []) addFloor(z.poly, FLOOR_COLOR[z.kind], 0.004);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xf3efe8, roughness: 0.8 });
    const topMat = new THREE.MeshStandardMaterial({ color: 0xd9d2c5, roughness: 0.8 });
    // Holes are solid blocks: cap them at wall height.
    for (const h of holes) {
      const g = new THREE.ShapeGeometry(this.flatShape(h));
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, topMat);
      m.position.y = WALL_H;
      m.receiveShadow = true;
      this.levelGroup.add(m);
    }
    for (const quad of this.level.walls) {
      const g = new THREE.ExtrudeGeometry(this.flatShape(quad), { depth: WALL_H, bevelEnabled: false });
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, [topMat, wallMat]); // group 0: caps, group 1: sides
      m.castShadow = true;
      m.receiveShadow = true;
      this.levelGroup.add(m);
    }
  }

  private buildGoal(): THREE.MeshBasicMaterial {
    const g = this.level.goal;
    const c = document.createElement('canvas');
    c.width = 512; c.height = Math.round(512 * (g.y2 - g.y1) / (g.x2 - g.x1));
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgba(80, 220, 140, 0.28)';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = 'rgba(30, 160, 90, 1)';
    ctx.lineWidth = 8;
    ctx.setLineDash([26, 18]);
    ctx.strokeRect(8, 8, c.width - 16, c.height - 16);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(g.x2 - g.x1, g.y2 - g.y1), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set((g.x1 + g.x2) / 2, 0.015, (g.y1 + g.y2) / 2);
    this.levelGroup.add(m);
    return mat;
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

  setPose(p: Pose) {
    this.sofa.position.set(p.x, 0, p.y);
    this.sofa.rotation.y = -p.angle;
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
    const c = new THREE.Vector2(
      THREE.MathUtils.clamp(this.focus.x, b.x1 + vw / 2, Math.max(b.x1 + vw / 2, b.x2 - vw / 2)),
      THREE.MathUtils.clamp(this.focus.y, b.y1 + vh / 2, Math.max(b.y1 + vh / 2, b.y2 - vh / 2)),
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

  /** Project a screen point onto the horizontal plane at the given height. */
  screenToWorld(clientX: number, clientY: number, height = 0.35): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -height), hit);
    return { x: hit.x, y: hit.z };
  }

  render(dt: number, won: boolean) {
    this.t += dt;
    const t = this.target();
    const a = 1 - Math.exp(-5 * dt);
    this.center.lerp(t.c, a);
    this.dist += (t.d - this.dist) * a;
    this.placeCamera();
    this.goalMat.opacity = won ? 1 : 0.75 + 0.25 * Math.sin(this.t * 3);
    this.renderer.render(this.scene, this.camera);
  }
}
