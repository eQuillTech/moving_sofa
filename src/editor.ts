import { buildLevel, validateOutline, type LevelDef, type Pt } from './level';
import { levelDefs, DRAFT_KEY } from './levels';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv');
const ctx = cv.getContext('2d')!;

type Mode = 'outline' | 'sofa' | 'goal';
const HELP: Record<Mode, string> = {
  outline: 'Click to add a point (on an edge it inserts there). Drag a point to move it. Double-click or Delete removes a point.',
  sofa: 'Click or drag to place the sofa start. Edit size and angle in the fields.',
  goal: 'Drag to draw the goal rectangle. All four sofa corners must end up inside it.',
};

let def: LevelDef = structuredClone(levelDefs[0]);
try {
  const raw = localStorage.getItem(DRAFT_KEY);
  if (raw) def = JSON.parse(raw);
} catch { /* ignore */ }

let mode: Mode = 'outline';
const history: string[] = [];
let view = { cx: 3, cy: 4, scale: 40 }; // world center, pixels per meter
let drag: { kind: 'vertex'; i: number } | { kind: 'sofa' } | { kind: 'goal'; a: Pt } | { kind: 'pan'; x: number; y: number } | null = null;
let hover: Pt | null = null;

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
  return `{
  "name": ${JSON.stringify(d.name)},
  "hint": ${JSON.stringify(d.hint)},
  "sofa": ${JSON.stringify(d.sofa)},
  "outline": ${pts(d.outline)},
  "zones": [\n${zones}\n  ],
  "goal": ${JSON.stringify(d.goal)}
}
`;
}
function syncFields() {
  $<HTMLInputElement>('name').value = def.name;
  $<HTMLInputElement>('hint').value = def.hint;
  $<HTMLInputElement>('sl').value = String(def.sofa.length);
  $<HTMLInputElement>('sd').value = String(def.sofa.depth);
  $<HTMLInputElement>('sa').value = String(Math.round((def.sofa.angle * 180) / Math.PI));
  if (document.activeElement !== $('json')) $<HTMLTextAreaElement>('json').value = formatJson(def);
  const issues = validateOutline(def.outline);
  const st = $('status');
  st.textContent = issues.length ? '⚠ ' + issues.slice(0, 2).join(' ') : `OK — ${def.outline.length} points`;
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
function nearestVertex(w: Pt): number {
  let best = -1, bd = 12 / view.scale;
  def.outline.forEach((p, i) => { const d = Math.hypot(p[0] - w[0], p[1] - w[1]); if (d < bd) { bd = d; best = i; } });
  return best;
}
function nearestEdge(w: Pt): number {
  let best = -1, bd = 8 / view.scale;
  const n = def.outline.length;
  for (let i = 0; i < n; i++) {
    const a = def.outline[i], b = def.outline[(i + 1) % n];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((w[0] - a[0]) * dx + (w[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(a[0] + t * dx - w[0], a[1] + t * dy - w[1]);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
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
    if (v >= 0) { pushHistory(); drag = { kind: 'vertex', i: v }; return; }
    pushHistory();
    const edge = nearestEdge(raw);
    const at = edge >= 0 ? edge + 1 : def.outline.length;
    def.outline.splice(at, 0, w);
    drag = { kind: 'vertex', i: at };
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
  } else if (drag?.kind === 'vertex') { def.outline[drag.i] = w; save(); return; }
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
  if (mode !== 'outline' || def.outline.length <= 3) return;
  const v = nearestVertex(toWorld(e));
  if (v >= 0) { pushHistory(); def.outline.splice(v, 1); save(); }
});
cv.addEventListener('wheel', e => {
  e.preventDefault();
  const before = toWorld(e);
  view.scale = Math.max(8, Math.min(200, view.scale * Math.exp(-e.deltaY * 0.0015)));
  const after = toWorld(e);
  view.cx += before[0] - after[0]; view.cy += before[1] - after[1];
  draw();
}, { passive: false });

function undo() {
  const prev = history.pop();
  if (prev) { def = JSON.parse(prev); save(); }
}
window.addEventListener('keydown', e => {
  if ((e.target as HTMLElement).matches('input, textarea, select')) return;
  if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); undo(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && mode === 'outline' && hover && def.outline.length > 3) {
    const v = nearestVertex(hover);
    if (v >= 0) { pushHistory(); def.outline.splice(v, 1); save(); }
  }
});

document.querySelectorAll<HTMLButtonElement>('#modes button').forEach(b =>
  b.addEventListener('click', () => { mode = b.dataset.mode as Mode; syncFields(); }));
$('undo').addEventListener('click', undo);
$('snap').addEventListener('change', draw);

const bind = (id: string, apply: (v: string) => void) =>
  $(id).addEventListener('change', e => { pushHistory(); apply((e.target as HTMLInputElement).value); save(); });
bind('name', v => (def.name = v));
bind('hint', v => (def.hint = v));
bind('sl', v => (def.sofa.length = Math.max(0.3, parseFloat(v) || def.sofa.length)));
bind('sd', v => (def.sofa.depth = Math.max(0.2, parseFloat(v) || def.sofa.depth)));
bind('sa', v => (def.sofa.angle = ((parseFloat(v) || 0) * Math.PI) / 180));
$('json').addEventListener('change', e => {
  try {
    const next = JSON.parse((e.target as HTMLTextAreaElement).value) as LevelDef;
    if (!Array.isArray(next.outline) || !next.sofa || !next.goal) throw new Error('missing outline, sofa or goal');
    pushHistory(); def = next; $('status').textContent = ''; save();
  } catch (err) {
    $('status').className = ''; $('status').textContent = '⚠ JSON: ' + (err as Error).message;
  }
});
$('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(formatJson(def));
  $('status').className = 'ok'; $('status').textContent = 'Copied JSON to clipboard.';
});
$('play').addEventListener('click', () => {
  if (validateOutline(def.outline).length) { if (!confirm('The outline has problems. Play anyway?')) return; }
  save();
  window.open('index.html#draft', '_blank');
});
const loadSel = $<HTMLSelectElement>('load');
loadSel.innerHTML = '<option value="">—</option>' + levelDefs.map((l, i) => `<option value="${i}">${l.name}</option>`).join('');
loadSel.addEventListener('change', () => {
  if (loadSel.value === '') return;
  pushHistory(); def = structuredClone(levelDefs[+loadSel.value]); loadSel.value = ''; save();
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
  if (valid) {
    // wall preview, then floor
    ctx.fillStyle = '#d9d2c5';
    for (const q of buildLevel(def).walls) { ctx.beginPath(); path(q); ctx.fill(); }
    ctx.beginPath(); path(def.outline); ctx.fillStyle = '#c99a62'; ctx.fill();
    for (const z of def.zones ?? []) {
      ctx.beginPath(); path(z.poly);
      ctx.fillStyle = z.kind === 'grass' ? '#7fb069' : z.kind === 'room' ? '#e6d3b3' : '#c99a62'; ctx.fill();
    }
  }
  // outline edges + vertices
  ctx.strokeStyle = '#222'; ctx.lineWidth = 2;
  ctx.beginPath(); def.outline.forEach((p, i) => { const [x, y] = toScreen(...p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  if (valid) ctx.closePath(); ctx.stroke();
  if (mode === 'outline') {
    def.outline.forEach((p, i) => {
      const [x, y] = toScreen(...p);
      ctx.fillStyle = i === 0 ? '#e5534b' : '#4a7bd0'; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill();
    });
  }

  // goal
  const g = def.goal, [gx, gy] = toScreen(g.x1, g.y1), [gx2, gy2] = toScreen(g.x2, g.y2);
  ctx.fillStyle = 'rgba(80,220,140,.3)'; ctx.fillRect(gx, gy, gx2 - gx, gy2 - gy);
  ctx.setLineDash([8, 6]); ctx.strokeStyle = '#1ea05a'; ctx.lineWidth = 2; ctx.strokeRect(gx, gy, gx2 - gx, gy2 - gy); ctx.setLineDash([]);

  // sofa
  const s = def.sofa, [sx, sy] = toScreen(s.x, s.y);
  ctx.save(); ctx.translate(sx, sy); ctx.rotate(s.angle);
  ctx.fillStyle = '#3f6fb5'; ctx.fillRect((-s.length / 2) * view.scale, (-s.depth / 2) * view.scale, s.length * view.scale, s.depth * view.scale);
  ctx.fillStyle = '#2d5290'; ctx.fillRect((-s.length / 2) * view.scale, (-s.depth / 2) * view.scale, s.length * view.scale, 0.2 * view.scale);
  ctx.restore();

  if (hover) {
    ctx.fillStyle = '#ddd'; ctx.font = `${12 * dpr}px ui-monospace, monospace`;
    ctx.fillText(`(${hover[0]}, ${hover[1]})`, 10 * dpr, cv.height - 10 * dpr);
  }
}

window.addEventListener('resize', draw);
syncFields();
draw();
