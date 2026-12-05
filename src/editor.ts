import { buildLevel, validateOutline, type LevelDef, type Pt } from './level';
import { levelDefs, DRAFT_KEY } from './levels';
import { sofaParts, MAX_BEND } from './sofa';
import { ITEM_SPECS, ITEM_TYPES, itemOutline, onItem, validateItems, type ItemType } from './items';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv');
const ctx = cv.getContext('2d')!;

type Mode = 'outline' | 'sofa' | 'goal' | 'items';
const HELP: Record<Mode, string> = {
  outline: 'Click to add a point to the selected shape (on its edge it inserts there). Drag any point to move it. Double-click or Delete removes a point. Holes are solid blocks the sofa must go around.',
  sofa: 'Click or drag to place the sofa start. Edit size and angle in the fields.',
  items: 'Pick a type, then click empty floor to place one (copies are fine). Drag an item to move it; set its angle in the field. Delete removes the selected item. Items are solid; the lamp costs points when bumped.',
  goal: 'Drag to draw the goal rectangle. Every corner of the sofa must end up inside it.',
};

const normalize = (d: LevelDef): LevelDef => {
  d.holes = (d.holes ?? []).map(h => h.slice());
  d.zones = d.zones ?? [];
  d.items = d.items ?? [];
  return d;
};
let def: LevelDef = normalize(structuredClone(levelDefs[0]));
let active = 0; // shape being edited: 0 = outline, then the holes, then the floor zones
try {
  const raw = localStorage.getItem(DRAFT_KEY);
  if (raw) def = normalize(JSON.parse(raw));
} catch { /* ignore */ }

let mode: Mode = 'outline';
const history: string[] = [];
let view = { cx: 3, cy: 4, scale: 40 }; // world center, pixels per meter
let drag: { kind: 'vertex'; k: number; i: number } | { kind: 'sofa' } | { kind: 'item'; i: number } | { kind: 'goal'; a: Pt } | { kind: 'pan'; x: number; y: number } | null = null;
let hover: Pt | null = null;
let badItems = new Set<number>(); // items with a validation problem, drawn in red
let selItem = -1; // selected item index, or -1

const polys = (): Pt[][] => [def.outline, ...(def.holes ?? []), ...(def.zones ?? []).map(z => z.poly)];
const holeCount = () => def.holes?.length ?? 0;
/** The zone being edited, or null if the active shape is the outline or a hole. */
const activeZone = () => (active > holeCount() ? def.zones![active - holeCount() - 1] : null);
const shapeLabel = (k: number) =>
  k === 0 ? 'Outer outline' : k <= holeCount() ? `Hole ${k}` : `Zone ${k - holeCount()} (${def.zones![k - holeCount() - 1].kind})`;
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
  "zones": [\n${zones}\n  ],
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
  $<HTMLInputElement>('ia').disabled = selItem < 0;
  $<HTMLInputElement>('ia').value = selItem >= 0 ? String(Math.round(((def.items![selItem].angle ?? 0) * 180) / Math.PI)) : '';
  badItems = new Set();
  const issues = [...validateOutline(def.outline, def.holes), ...validateItems(def, badItems)];
  const st = $('status');
  st.textContent = issues.length ? '⚠ ' + issues.slice(0, 2).join(' ') : `OK — ${def.outline.length} points, ${holeCount()} holes, ${def.zones?.length ?? 0} zones, ${def.items?.length ?? 0} items`;
  st.className = issues.length ? '' : 'ok';
  document.querySelectorAll<HTMLButtonElement>('#modes button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
  $('modeHelp').textContent = HELP[mode];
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
    const hit = def.items!.findIndex(it => onItem(it, raw, 4 / view.scale));
    pushHistory();
    if (hit >= 0) selItem = hit;
    else { def.items!.push({ type: $<HTMLSelectElement>('itemType').value as ItemType, x: w[0], y: w[1], angle: 0 }); selItem = def.items!.length - 1; }
    drag = { kind: 'item', i: selItem };
    save();
  } else if (mode === 'sofa') {
    pushHistory(); drag = { kind: 'sofa' };
    def.sofa.x = w[0]; def.sofa.y = w[1]; save();
  } else {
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
  else if (drag?.kind === 'item') { const it = def.items![drag.i]; it.x = w[0]; it.y = w[1]; save(); return; }
  else if (drag?.kind === 'sofa') { def.sofa.x = w[0]; def.sofa.y = w[1]; save(); return; }
  else if (drag?.kind === 'goal') {
    def.goal = { x1: Math.min(drag.a[0], w[0]), y1: Math.min(drag.a[1], w[1]), x2: Math.max(drag.a[0], w[0]), y2: Math.max(drag.a[1], w[1]) };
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

function deleteItem() {
  if (selItem < 0) return;
  pushHistory(); def.items!.splice(selItem, 1); selItem = -1; save();
}
function undo() {
  const prev = history.pop();
  if (prev) { def = normalize(JSON.parse(prev)); selItem = Math.min(selItem, def.items!.length - 1); save(); }
}
window.addEventListener('keydown', e => {
  if ((e.target as HTMLElement).matches('input, textarea, select')) return;
  if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); undo(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && mode === 'items') deleteItem();
  else if ((e.key === 'Delete' || e.key === 'Backspace') && mode === 'outline' && hover) {
    const v = nearestVertex(hover);
    if (v) removeVertex(v);
  }
});

document.querySelectorAll<HTMLButtonElement>('#modes button').forEach(b =>
  b.addEventListener('click', () => { mode = b.dataset.mode as Mode; syncFields(); draw(); }));
$('delItem').addEventListener('click', deleteItem);
$('itemType').innerHTML = ITEM_TYPES.map(t => `<option value="${t}">${ITEM_SPECS[t].label}${ITEM_SPECS[t].penalty ? ` (−${ITEM_SPECS[t].penalty} if bumped)` : ''}</option>`).join('');
$('ia').addEventListener('change', e => {
  if (selItem < 0) return;
  pushHistory(); def.items![selItem].angle = ((parseFloat((e.target as HTMLInputElement).value) || 0) * Math.PI) / 180; save();
});
$('undo').addEventListener('click', undo);
$('target').addEventListener('change', e => { active = +(e.target as HTMLSelectElement).value; mode = 'outline'; syncFields(); draw(); });
$('addHole').addEventListener('click', () => {
  pushHistory();
  const cx = r2(snap(view.cx)), cy = r2(snap(view.cy)), h = Math.max(snapStep(), r2(snap(1)));
  def.holes!.push([[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h]]);
  active = def.holes!.length; mode = 'outline'; save();
});
$('addZone').addEventListener('click', () => {
  pushHistory();
  const cx = r2(snap(view.cx)), cy = r2(snap(view.cy)), h = Math.max(snapStep(), r2(snap(2)));
  def.zones!.push({ kind: 'room', poly: [[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h]] });
  active = holeCount() + def.zones!.length; mode = 'outline'; save();
});
$('delShape').addEventListener('click', () => {
  if (active === 0) return;
  pushHistory();
  if (active <= holeCount()) def.holes!.splice(active - 1, 1);
  else def.zones!.splice(active - holeCount() - 1, 1);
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
    pushHistory(); def = normalize(next); selItem = -1; $('status').textContent = ''; save();
  } catch (err) {
    $('status').className = ''; $('status').textContent = '⚠ JSON: ' + (err as Error).message;
  }
});
$('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(formatJson(def));
  $('status').className = 'ok'; $('status').textContent = 'Copied JSON to clipboard.';
});
$('play').addEventListener('click', () => {
  if (validateOutline(def.outline, def.holes).length) { if (!confirm('The outline has problems. Play anyway?')) return; }
  save();
  window.open('index.html#draft', '_blank');
});
const loadSel = $<HTMLSelectElement>('load');
loadSel.innerHTML = '<option value="">—</option>' + levelDefs.map((l, i) => `<option value="${i}">${l.name}</option>`).join('');
loadSel.addEventListener('change', () => {
  if (loadSel.value === '') return;
  pushHistory(); def = normalize(structuredClone(levelDefs[+loadSel.value])); active = 0; selItem = -1; loadSel.value = ''; save();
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

  const valid = def.outline.length >= 3;
  const holes = (def.holes ?? []).filter(h => h.length >= 3);
  if (valid) {
    // wall preview, then floor
    ctx.fillStyle = '#d9d2c5';
    for (const q of buildLevel(def).walls) { ctx.beginPath(); path(q); ctx.fill(); }
    ctx.beginPath(); path(def.outline); ctx.fillStyle = '#c99a62'; ctx.fill();
    for (const z of def.zones ?? []) {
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

  // goal
  const g = def.goal, [gx, gy] = toScreen(g.x1, g.y1), [gx2, gy2] = toScreen(g.x2, g.y2);
  ctx.fillStyle = 'rgba(80,220,140,.3)'; ctx.fillRect(gx, gy, gx2 - gx, gy2 - gy);
  ctx.setLineDash([8, 6]); ctx.strokeStyle = '#1ea05a'; ctx.lineWidth = 2; ctx.strokeRect(gx, gy, gx2 - gx, gy2 - gy); ctx.setLineDash([]);

  // items
  (def.items ?? []).forEach((it, i) => {
    const out = itemOutline(it);
    ctx.beginPath(); path(out);
    const penalty = ITEM_SPECS[it.type]?.penalty;
    ctx.fillStyle = badItems.has(i) ? '#e5534b' : penalty ? '#e8c35a' : '#8a6a4a'; ctx.fill();
    ctx.lineWidth = i === selItem ? 3 : 1.5; ctx.strokeStyle = i === selItem ? '#4a7bd0' : '#222'; ctx.stroke();
    if (it.type !== 'lamp') { // front marker: a short line toward +y of the item
      const a = it.angle ?? 0, [cx, cy] = toScreen(it.x, it.y), len = 0.15 * view.scale;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx - Math.sin(a) * len, cy + Math.cos(a) * len); ctx.strokeStyle = '#222'; ctx.stroke();
    }
  });

  // sofa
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

  if (hover) {
    ctx.fillStyle = '#ddd'; ctx.font = `${12 * dpr}px ui-monospace, monospace`;
    ctx.fillText(`(${hover[0]}, ${hover[1]})`, 10 * dpr, cv.height - 10 * dpr);
  }
}

window.addEventListener('resize', draw);
syncFields();
draw();
