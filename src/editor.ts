import { validateOutline, validateStairs, wallQuads, WALL_THICKNESS, type FloorDef, type LevelDef, type Pt } from './level';
import { stairCorners, fromStair, inStair, type StairDef } from './stairs';
import { levelDefs, DRAFT_KEY } from './levels';
import { sofaParts, MAX_BEND } from './sofa';
import { ITEM_SPECS, ITEM_TYPES, itemOutline, onItem, validateItems, type ItemType } from './items';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv');
const ctx = cv.getContext('2d')!;

type Mode = 'outline' | 'sofa' | 'goal' | 'items' | 'stairs' | 'level';
const HELP: Record<Mode, string> = {
  outline: 'Click to add a point to the selected shape (on its edge it inserts there). Drag any point to move it. Double-click or Delete removes a point. Holes are solid blocks the sofa must go around.',
  sofa: 'Click or drag to place the sofa start on the floor being edited. Edit size and angle in the fields.',
  items: 'Pick a type, then click empty floor to place one (copies are fine). Click an item to select it: the menu shows its type, and changing the menu changes it. Drag to move; set its angle in the field. Delete removes the selected item. Items are solid; the lamp costs points when bumped.',
  stairs: 'Click empty floor to add stairs going from this floor to the "To floor". Drag stairs to move them; drag the round handle at either end to stretch and turn them (15° steps). The far end must sit inside the other floor\'s outline (dashed). Delete removes the selected stairs.',
  level: 'Name, hint and scoring for the whole level, plus loading a level and its JSON. (Right-drag pans and the wheel zooms in every tab.)',
  goal: 'Drag to draw the goal rectangle on the floor being edited. Every corner of the sofa must end up inside it.',
};

/** How each item type looks in the plan: fill color and icon. */
const ITEM_LOOK: Record<ItemType, { color: string; icon: string }> = {
  lamp: { color: '#e8c35a', icon: '💡' },
  vase: { color: '#e891b0', icon: '💐' },
  statue: { color: '#cfc9bd', icon: '🗿' },
  shelf: { color: '#8a6a4a', icon: '📚' },
  chair: { color: '#9a7350', icon: '🪑' },
  twinBed: { color: '#7d93ad', icon: '🛏️' },
  kingBed: { color: '#9a7d93', icon: '🛏️' },
  desk: { color: '#8b6a4a', icon: '🖥️' },
  recliner: { color: '#7a5a42', icon: '💺' },
};

const normalize = (d: LevelDef): LevelDef => {
  for (const f of [d, ...(d.floors ?? [])]) {
    f.holes = (f.holes ?? []).map(h => h.slice());
    f.zones = f.zones ?? [];
    f.items = f.items ?? [];
  }
  return d;
};
let def: LevelDef = normalize(structuredClone(levelDefs[0]));
let curFloor = 0; // floor being edited: 0 = main floor (top-level fields), then def.floors
let active = 0; // shape being edited: 0 = outline, then the holes, then the floor zones
try {
  const raw = localStorage.getItem(DRAFT_KEY);
  if (raw) def = normalize(JSON.parse(raw));
} catch { /* ignore */ }

let mode: Mode = 'outline';
const history: string[] = [];
let view = { cx: 3, cy: 4, scale: 40 }; // world center, pixels per meter
let drag: { kind: 'vertex'; k: number; i: number } | { kind: 'sofa' } | { kind: 'item'; i: number } | { kind: 'goal'; a: Pt } | { kind: 'stair'; i: number; dx: number; dy: number } | { kind: 'stairEnd'; i: number; end: 0 | 1 } | { kind: 'pan'; x: number; y: number } | null = null;
let hover: Pt | null = null;
let badItems = new Set<number>(); // items with a validation problem, drawn in red
let selItem = -1; // selected item index, or -1
let selStair = -1; // selected index into def.stairs, or -1
let badStairs = new Set<number>();
/** Settings for the next stairs placed when none is selected. `to` = -1 picks the nearest other floor. */
const newStair = { to: -1, length: 4, width: 1.2, angle: 0 };

type FloorShapes = Pick<FloorDef, 'outline' | 'holes' | 'zones' | 'items'>;
/** The shapes of the floor being edited: the level itself for the main floor, else one of def.floors. */
const F = (): FloorShapes => (curFloor === 0 ? def : def.floors![curFloor - 1]);
const floorCount = () => 1 + (def.floors?.length ?? 0);
const floorName = (k: number) => (k === 0 ? def.floor_name ?? 'Main floor' : def.floors![k - 1].name);
const floorLevel = (k: number) => (k === 0 ? 0 : def.floors![k - 1].level);
const onThisFloor = (f: number | undefined) => (f ?? 0) === curFloor;
/** Store a floor number, leaving it out of the JSON for the main floor. */
function setFloor(o: { floor?: number }) { if (curFloor === 0) delete o.floor; else o.floor = curFloor; }
const polys = (): Pt[][] => [F().outline, ...(F().holes ?? []), ...(F().zones ?? []).map(z => z.poly)];
const holeCount = () => F().holes?.length ?? 0;
/** The zone being edited, or null if the active shape is the outline or a hole. */
const activeZone = () => (active > holeCount() ? F().zones![active - holeCount() - 1] : null);
const shapeLabel = (k: number) =>
  k === 0 ? 'Outer outline' : k <= holeCount() ? `Hole ${k}` : `Zone ${k - holeCount()} (${F().zones![k - holeCount() - 1].kind})`;
const snapStep = () => parseFloat($<HTMLSelectElement>('snap').value);
const snap = (v: number) => Math.round(v / snapStep()) * snapStep();
const r2 = (v: number) => Math.round(v * 1000) / 1000;

// ---- persistence / UI sync ---------------------------------------------
function pushHistory() {
  history.push(JSON.stringify(def));
  if (history.length > 100) history.shift();
}
function save() {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(def)); } catch { /* ignore */ }
  syncFields();
  draw();
}
function formatJson(d: LevelDef): string {
  const pts = (p: Pt[]) => '[' + p.map(q => `[${q[0]}, ${q[1]}]`).join(', ') + ']';
  const zones = (d.zones ?? []).map(z => `    { "kind": "${z.kind}", "poly": ${pts(z.poly)} }`).join(',\n');
  const items = (d.items ?? []).map(it => `    ${JSON.stringify(it)}`).join(',\n');
  return `{
  "name": ${JSON.stringify(d.name)},
  "hint": ${JSON.stringify(d.hint)},
  "sofa": ${JSON.stringify(d.sofa)},
  "outline": ${pts(d.outline)},
  "holes": [${(d.holes ?? []).map(h => '\n    ' + pts(h)).join(',')}${d.holes?.length ? '\n  ' : ''}],
  "zones": [\n${zones}\n  ],${d.floor_name ? `\n  "floor_name": ${JSON.stringify(d.floor_name)},` : ''}${d.floors?.length ? `\n  "floors": ${JSON.stringify(d.floors, null, 2).replace(/\n/g, '\n  ')},` : ''}${d.stairs?.length ? `\n  "stairs": [\n${d.stairs.map(st => `    ${JSON.stringify(st)}`).join(',\n')}\n  ],` : ''}
  "goal": ${JSON.stringify(d.goal)}${d.items?.length ? `,\n  "items": [\n${items}\n  ]` : ''}${d.par_time_s != null ? `,\n  "par_time_s": ${d.par_time_s}` : ''}${d.best_score != null ? `,\n  "best_score": ${d.best_score}` : ''}
}
`;
}
function syncFields() {
  $<HTMLInputElement>('name').value = def.name;
  $<HTMLInputElement>('hint').value = def.hint;
  $<HTMLInputElement>('sl').value = String(def.sofa.length);
  $<HTMLInputElement>('sd').value = String(def.sofa.depth);
  $<HTMLInputElement>('par').value = def.par_time_s != null ? String(def.par_time_s) : '';
  $<HTMLInputElement>('best').value = def.best_score != null ? String(def.best_score) : '';
  $<HTMLInputElement>('sw').value = String(def.sofa.wing ?? 0);
  $<HTMLInputElement>('sb').value = String(def.sofa.bend ?? 0);
  $<HTMLInputElement>('sa').value = String(Math.round((def.sofa.angle * 180) / Math.PI));
  if (document.activeElement !== $('json')) $<HTMLTextAreaElement>('json').value = formatJson(def);
  const sel = $<HTMLSelectElement>('target');
  sel.innerHTML = polys().map((_, k) => `<option value="${k}">${shapeLabel(k)}</option>`).join('');
  active = Math.min(active, polys().length - 1);
  sel.value = String(active);
  const zone = activeZone();
  $('kindRow').style.display = zone ? '' : 'none';
  if (zone) $<HTMLSelectElement>('zoneKind').value = zone.kind;
  $<HTMLButtonElement>('delShape').disabled = active === 0;
  $<HTMLButtonElement>('delItem').disabled = selItem < 0;
  if (selItem >= 0) $<HTMLSelectElement>('itemType').value = F().items![selItem].type;
  $<HTMLInputElement>('ia').disabled = selItem < 0;
  $<HTMLInputElement>('ia').value = selItem >= 0 ? String(Math.round(((F().items![selItem].angle ?? 0) * 180) / Math.PI)) : '';
  curFloor = Math.min(curFloor, floorCount() - 1);
  const fsel = $<HTMLSelectElement>('floor');
  fsel.innerHTML = Array.from({ length: floorCount() }, (_, k) =>
    `<option value="${k}">${k}: ${floorName(k)} (storey ${floorLevel(k)})</option>`).join('');
  fsel.value = String(curFloor);
  if (document.activeElement !== $('floorName')) $<HTMLInputElement>('floorName').value = floorName(curFloor);
  $<HTMLInputElement>('floorLevel').value = String(floorLevel(curFloor));
  $<HTMLInputElement>('floorLevel').disabled = curFloor === 0;
  $<HTMLButtonElement>('delFloor').disabled = curFloor === 0;
  $('floorInfo').textContent = `Sofa starts on ${floorName(def.sofa.floor ?? 0)}; goal is on ${floorName(def.goal.floor ?? 0)}.`;
  syncStairFields();
  badItems = new Set();
  badStairs = new Set();
  const issues = [
    ...validateOutline(F().outline, F().holes),
    ...validateItems({
      ...F(), goal: onThisFloor(def.goal.floor) ? def.goal : undefined, sofa: onThisFloor(def.sofa.floor) ? def.sofa : undefined,
    }, badItems),
    ...validateStairs(def, badStairs),
  ];
  const st = $('status');
  st.textContent = issues.length ? '⚠ ' + issues.slice(0, 2).join(' ') : `OK — ${F().outline.length} points, ${holeCount()} holes, ${F().zones?.length ?? 0} zones, ${F().items?.length ?? 0} items`;
  st.className = issues.length ? '' : 'ok';
  document.querySelectorAll<HTMLButtonElement>('#modes button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
  $('modeHelp').textContent = HELP[mode];
  document.querySelectorAll<HTMLElement>('.panel').forEach(el => { el.hidden = !el.dataset.panel!.split(' ').includes(mode); });
}

/** The floor a new staircase leads to: the chosen one, else the floor whose storey is nearest above (or below). */
function defaultStairTo(): number {
  if (newStair.to >= 0 && newStair.to < floorCount() && newStair.to !== curFloor) return newStair.to;
  let best = -1, bd = Infinity;
  for (let k = 0; k < floorCount(); k++) {
    if (k === curFloor) continue;
    const d = floorLevel(k) - floorLevel(curFloor), score = Math.abs(d) + (d < 0 ? 0.5 : 0);
    if (score < bd) { bd = score; best = k; }
  }
  return best;
}
const stairsHere = () => (def.stairs ?? []).map((st, i) => ({ st, i })).filter(({ st }) => st.from === curFloor || st.to === curFloor);
function syncStairFields() {
  const st = selStair >= 0 ? def.stairs?.[selStair] : undefined;
  if (!st) selStair = -1;
  const opts = Array.from({ length: floorCount() }, (_, k) => `<option value="${k}">${k}: ${floorName(k)}</option>`).join('');
  const from = $<HTMLSelectElement>('stFrom'), to = $<HTMLSelectElement>('stTo');
  from.innerHTML = opts; to.innerHTML = opts;
  from.value = String(st ? st.from : curFloor); from.disabled = !st;
  to.value = String(st ? st.to : defaultStairTo());
  const g = st ?? newStair;
  $<HTMLInputElement>('stLen').value = String(g.length);
  $<HTMLInputElement>('stWid').value = String(g.width);
  $<HTMLInputElement>('stAng').value = String(Math.round((g.angle * 180) / Math.PI));
  $<HTMLButtonElement>('delStair').disabled = !st;
  $('stairHead').textContent = floorCount() < 2
    ? 'Add a second floor first (+ Floor), then place stairs that lead to it.'
    : st ? `Editing stairs ${selStair + 1}: ${floorName(st.from)} → ${floorName(st.to)}.` : 'No stairs selected: these settings apply to the next stairs you place.';
}
/** End handle (0 = start, 1 = far end) of a stair touching this floor near plan point w. */
function nearestStairEnd(w: Pt): { i: number; end: 0 | 1 } | null {
  let best: { i: number; end: 0 | 1 } | null = null, bd = (9 * (window.devicePixelRatio || 1)) / view.scale;
  for (const { st, i } of stairsHere()) for (const end of [0, 1] as const) {
    const p = fromStair(st, end * st.length, 0), d = Math.hypot(p[0] - w[0], p[1] - w[1]);
    if (d < bd) { bd = d; best = { i, end }; }
  }
  return best;
}
/** Move one end of a staircase to w, keeping the other end fixed. The angle snaps to 15°. */
function dragStairEnd(st: StairDef, end: 0 | 1, w: Pt) {
  const fixed = fromStair(st, end ? 0 : st.length, 0);
  const dx = w[0] - fixed[0], dy = w[1] - fixed[1];
  const step = Math.PI / 12;
  let a = Math.round(Math.atan2(dy, dx) / step) * step;
  if (!end) a += Math.PI; // dragging the start: the stair runs from w toward the fixed end
  a = Math.atan2(Math.sin(a), Math.cos(a));
  const len = Math.max(0.5, r2(snap(Math.hypot(dx, dy))));
  const sgn = end ? 1 : -1;
  st.angle = r2(a); st.length = len;
  st.x = r2(fixed[0] + (sgn * Math.cos(a) * len) / 2);
  st.y = r2(fixed[1] + (sgn * Math.sin(a) * len) / 2);
}

// ---- coordinate helpers ------------------------------------------------
const toScreen = (x: number, y: number): [number, number] => [
  cv.width / 2 + (x - view.cx) * view.scale, cv.height / 2 + (y - view.cy) * view.scale];
function toWorld(ev: { clientX: number; clientY: number }): Pt {
  const r = cv.getBoundingClientRect();
  const px = (ev.clientX - r.left) * (cv.width / r.width), py = (ev.clientY - r.top) * (cv.height / r.height);
  return [view.cx + (px - cv.width / 2) / view.scale, view.cy + (py - cv.height / 2) / view.scale];
}
function nearestVertex(w: Pt): { k: number; i: number } | null {
  let best: { k: number; i: number } | null = null, bd = 12 / view.scale;
  polys().forEach((poly, k) => poly.forEach((p, i) => {
    const d = Math.hypot(p[0] - w[0], p[1] - w[1]);
    if (d < bd) { bd = d; best = { k, i }; }
  }));
  return best;
}
function nearestEdge(w: Pt, poly: Pt[]): number {
  let best = -1, bd = 8 / view.scale;
  const n = poly.length;
  for (let i = 0; i < n && n > 1; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((w[0] - a[0]) * dx + (w[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(a[0] + t * dx - w[0], a[1] + t * dy - w[1]);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
function removeVertex(v: { k: number; i: number }) {
  const poly = polys()[v.k];
  if (poly.length <= 3) return;
  pushHistory(); poly.splice(v.i, 1); save();
}

// ---- input -------------------------------------------------------------
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('pointerdown', e => {
  cv.setPointerCapture(e.pointerId);
  if (e.button === 1 || e.button === 2) { drag = { kind: 'pan', x: e.clientX, y: e.clientY }; return; }
  const raw = toWorld(e);
  const w: Pt = [r2(snap(raw[0])), r2(snap(raw[1]))];
  if (mode === 'outline') {
    const v = nearestVertex(raw);
    if (v) { pushHistory(); active = v.k; drag = { kind: 'vertex', k: v.k, i: v.i }; syncFields(); return; }
    pushHistory();
    const poly = polys()[active];
    const edge = nearestEdge(raw, poly);
    const at = edge >= 0 ? edge + 1 : poly.length;
    poly.splice(at, 0, w);
    drag = { kind: 'vertex', k: active, i: at };
    save();
  } else if (mode === 'items') {
    const hit = F().items!.findIndex(it => onItem(it, raw, 4 / view.scale));
    pushHistory();
    if (hit >= 0) selItem = hit;
    else { F().items!.push({ type: $<HTMLSelectElement>('itemType').value as ItemType, x: w[0], y: w[1], angle: 0 }); selItem = F().items!.length - 1; }
    drag = { kind: 'item', i: selItem };
    save();
  } else if (mode === 'stairs') {
    const end = nearestStairEnd(raw);
    if (end) { pushHistory(); selStair = end.i; drag = { kind: 'stairEnd', ...end }; save(); return; }
    const hit = stairsHere().reverse().find(({ st }) => inStair(st, { x: raw[0], y: raw[1] }));
    if (hit) {
      pushHistory(); selStair = hit.i;
      drag = { kind: 'stair', i: hit.i, dx: hit.st.x - w[0], dy: hit.st.y - w[1] }; save(); return;
    }
    if (selStair >= 0) { selStair = -1; syncFields(); draw(); return; } // first click on empty floor just deselects
    const to = defaultStairTo();
    if (to < 0) { $('status').className = ''; $('status').textContent = '⚠ Add a second floor first (+ Floor), then place stairs.'; return; }
    pushHistory();
    (def.stairs ??= []).push({ from: curFloor, to, x: w[0], y: w[1], length: newStair.length, width: newStair.width, angle: newStair.angle });
    selStair = def.stairs.length - 1;
    drag = { kind: 'stair', i: selStair, dx: 0, dy: 0 };
    save();
  } else if (mode === 'sofa') {
    pushHistory(); drag = { kind: 'sofa' };
    def.sofa.x = w[0]; def.sofa.y = w[1]; setFloor(def.sofa); save();
  } else if (mode === 'goal') {
    pushHistory(); drag = { kind: 'goal', a: w };
  }
});
cv.addEventListener('pointermove', e => {
  const raw = toWorld(e);
  const w: Pt = [r2(snap(raw[0])), r2(snap(raw[1]))];
  hover = w;
  if (drag?.kind === 'pan') {
    const r = cv.getBoundingClientRect(), k = cv.width / r.width;
    view.cx -= ((e.clientX - drag.x) * k) / view.scale; view.cy -= ((e.clientY - drag.y) * k) / view.scale;
    drag = { kind: 'pan', x: e.clientX, y: e.clientY };
  } else if (drag?.kind === 'vertex') { polys()[drag.k][drag.i] = w; save(); return; }
  else if (drag?.kind === 'item') { const it = F().items![drag.i]; it.x = w[0]; it.y = w[1]; save(); return; }
  else if (drag?.kind === 'stair') { const st = def.stairs![drag.i]; st.x = r2(w[0] + drag.dx); st.y = r2(w[1] + drag.dy); save(); return; }
  else if (drag?.kind === 'stairEnd') { dragStairEnd(def.stairs![drag.i], drag.end, raw); save(); return; }
  else if (drag?.kind === 'sofa') { def.sofa.x = w[0]; def.sofa.y = w[1]; save(); return; }
  else if (drag?.kind === 'goal') {
    def.goal = { ...def.goal, floor: curFloor || undefined, x1: Math.min(drag.a[0], w[0]), y1: Math.min(drag.a[1], w[1]), x2: Math.max(drag.a[0], w[0]), y2: Math.max(drag.a[1], w[1]) };
    save(); return;
  }
  draw();
});
const endDrag = () => { drag = null; };
cv.addEventListener('pointerup', endDrag);
cv.addEventListener('pointercancel', endDrag);
cv.addEventListener('dblclick', e => {
  if (mode !== 'outline') return;
  const v = nearestVertex(toWorld(e));
  if (v) removeVertex(v);
});
cv.addEventListener('wheel', e => {
  e.preventDefault();
  const before = toWorld(e);
  view.scale = Math.max(8, Math.min(200, view.scale * Math.exp(-e.deltaY * 0.0015)));
  const after = toWorld(e);
  view.cx += before[0] - after[0]; view.cy += before[1] - after[1];
  draw();
}, { passive: false });

function deleteStair() {
  if (selStair < 0) return;
  pushHistory(); def.stairs!.splice(selStair, 1); selStair = -1; save();
}
function deleteItem() {
  if (selItem < 0) return;
  pushHistory(); F().items!.splice(selItem, 1); selItem = -1; save();
}
function undo() {
  const prev = history.pop();
  if (prev) {
    def = normalize(JSON.parse(prev));
    curFloor = Math.min(curFloor, floorCount() - 1);
    selItem = Math.min(selItem, F().items!.length - 1);
    selStair = Math.min(selStair, (def.stairs?.length ?? 0) - 1);
    save();
  }
}
window.addEventListener('keydown', e => {
  if ((e.target as HTMLElement).matches('input, textarea, select')) return;
  if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); undo(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && mode === 'items') deleteItem();
  else if ((e.key === 'Delete' || e.key === 'Backspace') && mode === 'stairs') deleteStair();
  else if ((e.key === 'Delete' || e.key === 'Backspace') && mode === 'outline' && hover) {
    const v = nearestVertex(hover);
    if (v) removeVertex(v);
  }
});

document.querySelectorAll<HTMLButtonElement>('#modes button').forEach(b =>
  b.addEventListener('click', () => { mode = b.dataset.mode as Mode; syncFields(); draw(); }));
$('floor').addEventListener('change', e => {
  curFloor = +(e.target as HTMLSelectElement).value; active = 0; selItem = -1; selStair = -1; syncFields(); draw();
});
$('addFloor').addEventListener('click', () => {
  pushHistory();
  const top = Math.max(0, ...(def.floors ?? []).map(f => f.level));
  const cx = r2(snap(view.cx)), cy = r2(snap(view.cy)), h = 3;
  (def.floors ??= []).push({
    name: `Floor ${def.floors.length + 1}`, level: top + 1,
    outline: [[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h]], holes: [], zones: [], items: [],
  });
  curFloor = def.floors.length; active = 0; selItem = -1; selStair = -1; mode = 'outline'; save();
});
$('delFloor').addEventListener('click', () => {
  const k = curFloor;
  if (k === 0 || !confirm(`Delete floor ${k} (${floorName(k)}) and the stairs to it?`)) return;
  pushHistory();
  def.floors!.splice(k - 1, 1);
  // Later floors move down one number; stairs to the deleted floor go.
  const renumber = (f: number) => (f > k ? f - 1 : f);
  def.stairs = (def.stairs ?? []).filter(st => st.from !== k && st.to !== k)
    .map(st => ({ ...st, from: renumber(st.from), to: renumber(st.to) }));
  for (const o of [def.sofa, def.goal]) {
    const f = o.floor ?? 0;
    if (f === k) delete o.floor; else if (f > k) o.floor = f - 1;
  }
  curFloor = 0; active = 0; selItem = -1; selStair = -1; save();
});
$('floorName').addEventListener('change', e => {
  pushHistory();
  const v = (e.target as HTMLInputElement).value.trim();
  if (curFloor === 0) { if (v) def.floor_name = v; else delete def.floor_name; }
  else def.floors![curFloor - 1].name = v || `Floor ${curFloor}`;
  save();
});
$('floorLevel').addEventListener('change', e => {
  if (curFloor === 0) return;
  pushHistory(); def.floors![curFloor - 1].level = Math.round(parseFloat((e.target as HTMLInputElement).value) || 1); save();
});
$('delItem').addEventListener('click', deleteItem);
$('delStair').addEventListener('click', deleteStair);
/** Apply a stairs field to the selected stairs, or to the settings for the next one. */
function stairField(id: string, apply: (g: { length: number; width: number; angle: number; to?: number; from?: number }, v: string) => void) {
  $(id).addEventListener('change', e => {
    const v = (e.target as HTMLInputElement).value;
    if (selStair >= 0) {
      pushHistory(); apply(def.stairs![selStair], v);
      const st = def.stairs![selStair];
      if (st.from !== curFloor && st.to !== curFloor) selStair = -1; // moved off this floor
      save();
    } else { apply(newStair, v); syncFields(); draw(); }
  });
}
stairField('stFrom', (g, v) => { g.from = +v; });
stairField('stTo', (g, v) => { g.to = +v; });
stairField('stLen', (g, v) => { g.length = Math.max(0.5, parseFloat(v) || g.length); });
stairField('stWid', (g, v) => { g.width = Math.max(0.5, parseFloat(v) || g.width); });
stairField('stAng', (g, v) => { g.angle = r2(((parseFloat(v) || 0) * Math.PI) / 180); });
$('itemType').innerHTML = ITEM_TYPES.map(t => `<option value="${t}">${ITEM_SPECS[t].label}${ITEM_SPECS[t].penalty ? ` (−${ITEM_SPECS[t].penalty} if bumped)` : ''}</option>`).join('');
$('itemType').addEventListener('change', e => {
  if (selItem < 0) return; // otherwise it just picks the type of the next item placed
  pushHistory(); F().items![selItem].type = (e.target as HTMLSelectElement).value as ItemType; save();
});
$('ia').addEventListener('change', e => {
  if (selItem < 0) return;
  pushHistory(); F().items![selItem].angle = ((parseFloat((e.target as HTMLInputElement).value) || 0) * Math.PI) / 180; save();
});
$('undo').addEventListener('click', undo);
$('target').addEventListener('change', e => { active = +(e.target as HTMLSelectElement).value; mode = 'outline'; syncFields(); draw(); });
$('addHole').addEventListener('click', () => {
  pushHistory();
  const cx = r2(snap(view.cx)), cy = r2(snap(view.cy)), h = Math.max(snapStep(), r2(snap(1)));
  F().holes!.push([[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h]]);
  active = F().holes!.length; mode = 'outline'; save();
});
$('addZone').addEventListener('click', () => {
  pushHistory();
  const cx = r2(snap(view.cx)), cy = r2(snap(view.cy)), h = Math.max(snapStep(), r2(snap(2)));
  F().zones!.push({ kind: 'room', poly: [[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h]] });
  active = holeCount() + F().zones!.length; mode = 'outline'; save();
});
$('delShape').addEventListener('click', () => {
  if (active === 0) return;
  pushHistory();
  if (active <= holeCount()) F().holes!.splice(active - 1, 1);
  else F().zones!.splice(active - holeCount() - 1, 1);
  active = 0; save();
});
$('zoneKind').addEventListener('change', e => {
  const z = activeZone();
  if (!z) return;
  pushHistory(); z.kind = (e.target as HTMLSelectElement).value as typeof z.kind; save();
});
$('snap').addEventListener('change', draw);

const bind = (id: string, apply: (v: string) => void) =>
  $(id).addEventListener('change', e => { pushHistory(); apply((e.target as HTMLInputElement).value); save(); });
bind('name', v => (def.name = v));
bind('hint', v => (def.hint = v));
bind('sl', v => (def.sofa.length = Math.max(0.3, parseFloat(v) || def.sofa.length)));
bind('sd', v => (def.sofa.depth = Math.max(0.2, parseFloat(v) || def.sofa.depth)));
const optNumber = (v: string) => (v.trim() === '' || !(parseFloat(v) > 0) ? undefined : parseFloat(v));
bind('par', v => { const n = optNumber(v); if (n === undefined) delete def.par_time_s; else def.par_time_s = n; });
bind('best', v => { const n = optNumber(v); if (n === undefined) delete def.best_score; else def.best_score = n; });
bind('sw', v => (def.sofa.wing = Math.max(0, parseFloat(v) || 0)));
bind('sb', v => (def.sofa.bend = Math.min(MAX_BEND, Math.max(0, parseFloat(v) || 0))));
bind('sa', v => (def.sofa.angle = ((parseFloat(v) || 0) * Math.PI) / 180));
$('json').addEventListener('change', e => {
  try {
    const next = JSON.parse((e.target as HTMLTextAreaElement).value) as LevelDef;
    if (!Array.isArray(next.outline) || !next.sofa || !next.goal) throw new Error('missing outline, sofa or goal');
    pushHistory(); def = normalize(next); curFloor = Math.min(curFloor, floorCount() - 1); selItem = -1; selStair = -1; $('status').textContent = ''; save();
  } catch (err) {
    $('status').className = ''; $('status').textContent = '⚠ JSON: ' + (err as Error).message;
  }
});
$('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(formatJson(def));
  $('status').className = 'ok'; $('status').textContent = 'Copied JSON to clipboard.';
});
$('play').addEventListener('click', () => {
  if (validateOutline(F().outline, F().holes).length) { if (!confirm('The outline has problems. Play anyway?')) return; }
  save();
  window.open('index.html#draft', '_blank');
});
const loadSel = $<HTMLSelectElement>('load');
loadSel.innerHTML = '<option value="">—</option>' + levelDefs.map((l, i) => `<option value="${i}">${l.name}</option>`).join('');
loadSel.addEventListener('change', () => {
  if (loadSel.value === '') return;
  pushHistory(); def = normalize(structuredClone(levelDefs[+loadSel.value])); curFloor = 0; active = 0; selItem = -1; selStair = -1; loadSel.value = ''; save();
});

// ---- drawing -----------------------------------------------------------
function path(poly: Pt[]) {
  poly.forEach((p, i) => { const [x, y] = toScreen(p[0], p[1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.closePath();
}
function draw() {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  ctx.fillStyle = '#22252b'; ctx.fillRect(0, 0, cv.width, cv.height);

  // grid
  const [x0, y0] = toWorld({ clientX: cv.getBoundingClientRect().left, clientY: cv.getBoundingClientRect().top });
  const [x1, y1] = toWorld({ clientX: cv.getBoundingClientRect().right, clientY: cv.getBoundingClientRect().bottom });
  ctx.lineWidth = 1;
  for (let x = Math.floor(x0); x <= x1; x++) {
    const [sx] = toScreen(x, 0); ctx.strokeStyle = x % 5 === 0 ? '#3d424c' : '#2d3138';
    ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, cv.height); ctx.stroke();
  }
  for (let y = Math.floor(y0); y <= y1; y++) {
    const [, sy] = toScreen(0, y); ctx.strokeStyle = y % 5 === 0 ? '#3d424c' : '#2d3138';
    ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(cv.width, sy); ctx.stroke();
  }

  // Other floors: faint dashed outlines, to line up stairs.
  ctx.save(); ctx.setLineDash([6, 5]); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(160,170,190,.45)';
  for (let k = 0; k < floorCount(); k++) {
    if (k === curFloor) continue;
    const o = k === 0 ? def.outline : def.floors![k - 1].outline;
    if (o.length >= 3) { ctx.beginPath(); path(o); ctx.stroke(); }
  }
  ctx.restore();

  const valid = F().outline.length >= 3;
  const holes = (F().holes ?? []).filter(h => h.length >= 3);
  if (valid) {
    // wall preview, then floor
    ctx.fillStyle = '#d9d2c5';
    for (const q of [...wallQuads(F().outline), ...holes.flatMap(h => wallQuads(h, WALL_THICKNESS, -1))]) {
      ctx.beginPath(); path(q); ctx.fill();
    }
    ctx.beginPath(); path(F().outline); ctx.fillStyle = '#c99a62'; ctx.fill();
    for (const z of F().zones ?? []) {
      ctx.beginPath(); path(z.poly);
      ctx.fillStyle = z.kind === 'grass' ? '#7fb069' : z.kind === 'room' ? '#e6d3b3' : '#c99a62'; ctx.fill();
    }
    for (const h of holes) { ctx.beginPath(); path(h); ctx.fillStyle = '#d9d2c5'; ctx.fill(); }
  }
  // outline / hole edges + vertices
  polys().forEach((poly, k) => {
    ctx.strokeStyle = k === active && mode === 'outline' ? '#4a7bd0' : '#222'; ctx.lineWidth = 2;
    ctx.beginPath(); poly.forEach((p, i) => { const [x, y] = toScreen(...p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    if (poly.length >= 3) ctx.closePath();
    ctx.stroke();
    if (mode === 'outline') poly.forEach((p, i) => {
      const [x, y] = toScreen(...p);
      ctx.fillStyle = i === 0 ? '#e5534b' : k === active ? '#4a7bd0' : '#8a93a3'; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill();
    });
  });

  // stairs that reach this floor
  ctx.save();
  for (const { st, i } of stairsHere()) {
    ctx.beginPath(); path(stairCorners(st));
    ctx.fillStyle = badStairs.has(i) ? 'rgba(229,83,75,.6)' : 'rgba(181,136,88,.55)'; ctx.fill();
    const sel = i === selStair && mode === 'stairs';
    ctx.setLineDash(sel ? [] : [4, 3]); ctx.strokeStyle = sel ? '#4a7bd0' : '#5a3d26'; ctx.lineWidth = sel ? 3 : 1.5; ctx.stroke(); ctx.setLineDash([]);
    for (let k = 1; k < 8; k++) { // step lines
      const [ax, ay] = toScreen(...fromStair(st, (k / 8) * st.length, -st.width / 2));
      const [bx, by] = toScreen(...fromStair(st, (k / 8) * st.length, st.width / 2));
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.strokeStyle = 'rgba(90,61,38,.6)'; ctx.lineWidth = 1; ctx.stroke();
    }
    const [lx, ly] = toScreen(st.x, st.y);
    ctx.fillStyle = '#222'; ctx.font = `${11 * (window.devicePixelRatio || 1)}px system-ui`; ctx.textAlign = 'center';
    const other = st.from === curFloor ? st.to : st.from;
    const dir = floorLevel(other) > floorLevel(curFloor) ? 'up' : 'down';
    ctx.fillText(`${st.from} → ${st.to} (${dir} to ${floorName(other)})`, lx, ly);
    // arrow along the middle, from start to far end
    const [ax, ay] = toScreen(...fromStair(st, st.length * 0.2, 0)), [bx, by] = toScreen(...fromStair(st, st.length * 0.8, 0));
    const ang = Math.atan2(by - ay, bx - ax), hd = 9 * dpr;
    ctx.strokeStyle = '#222'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
    ctx.moveTo(bx - hd * Math.cos(ang - 0.5), by - hd * Math.sin(ang - 0.5)); ctx.lineTo(bx, by);
    ctx.lineTo(bx - hd * Math.cos(ang + 0.5), by - hd * Math.sin(ang + 0.5)); ctx.stroke();
    if (mode === 'stairs') for (const end of [0, 1]) { // drag handles at the two ends
      const [hx, hy] = toScreen(...fromStair(st, end * st.length, 0));
      ctx.beginPath(); ctx.arc(hx, hy, 6 * dpr, 0, 7);
      ctx.fillStyle = (end ? st.to : st.from) === curFloor ? '#4a7bd0' : '#8a93a3'; ctx.fill();
      ctx.strokeStyle = '#222'; ctx.lineWidth = 1; ctx.stroke();
    }
  }
  ctx.restore();

  // goal
  if (onThisFloor(def.goal.floor)) {
  const g = def.goal, [gx, gy] = toScreen(g.x1, g.y1), [gx2, gy2] = toScreen(g.x2, g.y2);
  ctx.fillStyle = 'rgba(80,220,140,.3)'; ctx.fillRect(gx, gy, gx2 - gx, gy2 - gy);
  ctx.setLineDash([8, 6]); ctx.strokeStyle = '#1ea05a'; ctx.lineWidth = 2; ctx.strokeRect(gx, gy, gx2 - gx, gy2 - gy); ctx.setLineDash([]);
  }

  // items
  (F().items ?? []).forEach((it, i) => {
    const out = itemOutline(it);
    ctx.beginPath(); path(out);
    const penalty = ITEM_SPECS[it.type]?.penalty;
    ctx.fillStyle = badItems.has(i) ? '#e5534b' : ITEM_LOOK[it.type]?.color ?? (penalty ? '#e8c35a' : '#8a6a4a'); ctx.fill();
    ctx.lineWidth = i === selItem ? 3 : 1.5; ctx.strokeStyle = i === selItem ? '#4a7bd0' : '#222'; ctx.stroke();
    const a = it.angle ?? 0, [cx, cy] = toScreen(it.x, it.y);
    if (ITEM_SPECS[it.type]?.shape === 'box') { // front marker: a short line toward +y of the item
      const len = 0.15 * view.scale;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx - Math.sin(a) * len, cy + Math.cos(a) * len); ctx.strokeStyle = '#222'; ctx.stroke();
    }
    // An icon, so items of the same size and shape (lamp, vase) can be told apart.
    const size = Math.min(0.32 * view.scale, 28 * dpr);
    if (size >= 9 * dpr && ITEM_LOOK[it.type]) {
      ctx.font = `${size}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(ITEM_LOOK[it.type].icon, cx, cy);
      ctx.textBaseline = 'alphabetic';
    }
  });

  // sofa start (only on its floor)
  if (onThisFloor(def.sofa.floor)) {
  const s = def.sofa, [sx, sy] = toScreen(s.x, s.y);
  ctx.save(); ctx.translate(sx, sy); ctx.rotate(s.angle);
  const k = view.scale;
  for (const poly of sofaParts(s)) {
    ctx.beginPath();
    poly.forEach((p, i) => (i ? ctx.lineTo(p[0] * k, p[1] * k) : ctx.moveTo(p[0] * k, p[1] * k)));
    ctx.closePath(); ctx.fillStyle = '#3f6fb5'; ctx.fill();
  }
  ctx.strokeStyle = '#2d5290'; ctx.lineWidth = 0.2 * k; ctx.lineCap = 'butt';
  for (const poly of sofaParts(s)) { // back edge of each section, stroked on the inside
    const [a, b] = [poly[0], poly[1]];
    const ex = b[0] - a[0], ey = b[1] - a[1], el = Math.hypot(ex, ey) || 1;
    let nx = -ey / el, ny = ex / el;
    const cx = poly.reduce((t, q) => t + q[0], 0) / poly.length, cy = poly.reduce((t, q) => t + q[1], 0) / poly.length;
    if (nx * (cx - a[0]) + ny * (cy - a[1]) < 0) { nx = -nx; ny = -ny; }
    const d = 0.1;
    ctx.beginPath(); ctx.moveTo((a[0] + nx * d) * k, (a[1] + ny * d) * k); ctx.lineTo((b[0] + nx * d) * k, (b[1] + ny * d) * k); ctx.stroke();
  }
  ctx.restore();
  }

  if (hover) {
    ctx.fillStyle = '#ddd'; ctx.font = `${12 * dpr}px ui-monospace, monospace`;
    ctx.fillText(`(${hover[0]}, ${hover[1]})`, 10 * dpr, cv.height - 10 * dpr);
  }
}

window.addEventListener('resize', draw);
syncFields();
draw();
