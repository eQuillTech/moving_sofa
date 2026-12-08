import { levels as builtIn, levelProblems, DRAFT_KEY } from './levels';
import { buildLevel, type Level } from './level';
import { SofaWorld } from './physics';
import { View } from './view';
import { levelScore, maxScore } from './score';
import { fromStair } from './stairs';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('scene');

function showError(what: string, err: unknown) {
  const el = $('err');
  el.classList.remove('hidden');
  el.textContent = `${what}\n${err instanceof Error ? err.message : String(err)}\n${navigator.userAgent}`;
}
window.addEventListener('error', e => showError('Error:', e.error ?? e.message));
window.addEventListener('unhandledrejection', e => showError('Error:', e.reason));

// "#draft" plays the level most recently saved by the editor.
function loadDraft(): Level | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? buildLevel(JSON.parse(raw)) : null;
  } catch { return null; }
}
const draft = __EDITOR__ && location.hash === '#draft' ? loadDraft() : null;
const levels: Level[] = draft ? [draft] : builtIn;
if (draft) $('edit').classList.remove('hidden');

let levelIdx = 0;
let sim!: SofaWorld;
let view!: View;
let startTime = 0;
let finishedAt: number | null = null;
let elapsed = 0;       // seconds spent on the current level (Reset does not restart it)
let total = 0;         // sum of the scores of completed levels

function load(idx: number, keepClock = false) {
  levelIdx = idx;
  if (!keepClock) elapsed = 0;
  const level = levels[idx];
  sim = new SofaWorld(level);
  if (!view) {
    try {
      view = new View(canvas, level);
    } catch (err) {
      showError('Could not start 3D graphics (WebGL).', err);
      throw err;
    }
    // Phones start zoomed in on the sofa; bigger screens show the whole plan.
    view.zoom = Math.min(window.innerWidth, window.innerHeight) < 700 ? 'follow' : 'fit';
  } else {
    view.setLevel(level);
  }
  $('title').textContent = level.name;
  $('hint').textContent = level.hint;
  $('win').classList.add('hidden');
  $('info').classList.remove('hidden');
  startTime = performance.now();
  finishedAt = null;
  pointers.clear();
  grabId = null;
  setPeek(null);
}

// ---- input -------------------------------------------------------------
const pointers = new Map<number, { x: number; y: number }>();
let grabId: number | null = null;
let twistPrev: number | null = null;
let twistPending = 0;   // radians accumulated from gestures/wheel since last frame
let buttonSpin = 0;     // rad/s from keys / on-screen buttons
/** A press that didn't grab the sofa: if it ends quickly without moving, it's a tap (for peeking). */
let tapStart: { id: number; x: number; y: number; t: number } | null = null;
const SPIN = 1.6;

const keys = new Set<string>();
function updateKeySpin() {
  buttonSpin = (keys.has('e') || keys.has('arrowright') ? 1 : 0) - (keys.has('q') || keys.has('arrowleft') ? 1 : 0);
  buttonSpin *= SPIN;
}
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k === 'r') load(levelIdx, true);
  else if (k === 'escape') setPeek(null);
  else if (k === 'z') toggleZoom();
  else { keys.add(k); updateKeySpin(); }
});
window.addEventListener('keyup', e => { keys.delete(e.key.toLowerCase()); updateKeySpin(); });

function pairAngle(): number | null {
  if (pointers.size < 2) return null;
  const [a, b] = [...pointers.values()];
  return Math.atan2(b.y - a.y, b.x - a.x);
}

canvas.addEventListener('pointerdown', e => {
  $('info').classList.add('hidden'); // tapping anywhere dismisses the hint
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  // While peeking at another floor the sofa can't be grabbed; a tap goes back.
  if (grabId === null && peek === null && sim.grab(view.screenToWorld(e.clientX, e.clientY))) grabId = e.pointerId;
  tapStart = grabId !== e.pointerId && pointers.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() } : null;
  twistPrev = pairAngle();
});
canvas.addEventListener('pointermove', e => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  p.x = e.clientX; p.y = e.clientY;
  if (tapStart?.id === e.pointerId && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) > 12) tapStart = null;
  const ang = pairAngle();
  if (ang !== null && twistPrev !== null) {
    let d = ang - twistPrev;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    twistPending += d;
  }
  twistPrev = ang;
});
function endPointer(e: PointerEvent) {
  pointers.delete(e.pointerId);
  if (e.pointerId === grabId) { sim.release(); grabId = null; }
  if (tapStart?.id === e.pointerId && e.type === 'pointerup' && performance.now() - tapStart.t < 500) onTap(e.clientX, e.clientY);
  tapStart = null;
  twistPrev = pairAngle();
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', e => { e.preventDefault(); twistPending += e.deltaY * 0.003; }, { passive: false });
canvas.addEventListener('contextmenu', e => e.preventDefault());

function holdButton(id: string, dir: number) {
  const el = $(id);
  const down = (e: Event) => { e.preventDefault(); buttonSpin = dir * SPIN; };
  const up = () => { buttonSpin = 0; updateKeySpin(); };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointerleave', up);
  el.addEventListener('pointercancel', up);
}
holdButton('rotL', -1);
holdButton('rotR', 1);
function toggleZoom() {
  view.zoom = view.zoom === 'fit' ? 'follow' : 'fit';
  $('zoom').textContent = view.zoom === 'fit' ? 'Follow' : 'Show all';
}
$('zoom').addEventListener('click', toggleZoom);
$('reset').addEventListener('click', () => load(levelIdx, true));
$('next').addEventListener('click', () => {
  if (levelIdx >= levels.length - 1) { total = 0; load(0); } // game over: play again from the start
  else load(levelIdx + 1);
});
window.addEventListener('resize', () => view.resize());

// ---- floors ------------------------------------------------------------
let fadeTimer = 0;
/** Show another floor behind a quick fade, so the jump between floors reads as a cut. */
function switchFloor(floor: number) {
  const fade = $('fade');
  fade.classList.add('on');
  view.showFloor(floor);
  clearTimeout(fadeTimer);
  fadeTimer = window.setTimeout(() => fade.classList.remove('on'), 120);
}

// ---- peeking at the floor a staircase leads to ---------------------------
/** Floor shown instead of the sofa's floor, or null. */
let peek: number | null = null;
function setPeek(floor: number | null, focus: { x: number; y: number } | null = null) {
  peek = floor;
  if (view) view.focusOverride = floor === null ? null : focus;
  const el = $('peek');
  el.classList.toggle('hidden', floor === null);
  if (floor !== null) el.textContent = `👁 Looking at ${levels[levelIdx].floorList[floor].name} · tap to go back`;
}
/** Tapping a staircase shows the floor at its other end; tapping anything else while peeking goes back. */
function onTap(x: number, y: number) {
  const level = levels[levelIdx];
  const i = view.pickStair(x, y);
  if (i < 0) { setPeek(null); return; }
  const st = level.stairs![i];
  const other = st.from === view.floor ? st.to : st.from;
  if (other === sim.floor) { setPeek(null); return; }
  const [fx, fy] = fromStair(st, other === st.to ? st.length : 0, 0); // camera on the stairs' end on that floor
  setPeek(other, { x: fx, y: fy });
}

// ---- score readout -----------------------------------------------------
let lastStats = '';
function updateStats(level: Level) {
  const live = Math.round(levelScore(level, elapsed, sim.penalty));
  const floorName = level.floorList.length > 1 ? `${level.floorList[view.floor].name}<br>` : '';
  const text = `${floorName}Score ${total}<br>This level ${sim.won ? '✓' : live} · ${Math.floor(elapsed)} s`
    + (sim.penalty ? `<br><span class="bump">Bumped −${sim.penalty}</span>` : '');
  if (text !== lastStats) { $('stats').innerHTML = text; lastStats = text; }
}

// ---- main loop ---------------------------------------------------------
let last = performance.now();
function frame(now: number) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (dt > 0) {
    // Gesture twists become a spin speed for this frame; clamp for stability.
    const twistSpin = Math.max(-6, Math.min(6, twistPending / dt));
    twistPending = 0;
    sim.setSpin(buttonSpin + twistSpin);

    const first = grabId !== null ? pointers.get(grabId) : undefined;
    if (first) sim.setTarget(view.screenToWorld(first.x, first.y));

    if (!sim.won) elapsed += Math.min(dt, 1); // ignore long gaps, e.g. a hidden tab
    sim.update(dt);
    const shown = peek ?? sim.floor;
    if (shown !== view.floor) switchFloor(shown);
    view.setPose(sim.pose(), sim.elevation());
    view.sofaVisible = peek === null || sim.stair >= 0; // off the stairs, the sofa isn't on the floor being peeked at

    const level = levels[levelIdx];
    if (sim.won && finishedAt === null) {
      finishedAt = now;
      const points = Math.round(levelScore(level, elapsed, sim.penalty));
      total += points;
      const last = levelIdx >= levels.length - 1;
      $('winTitle').textContent = last ? 'All levels complete! 🎉' : 'Sofa delivered! 🛋️';
      $('time').textContent = `${elapsed.toFixed(1)} s`;
      $('bumpRow').classList.toggle('hidden', sim.penalty === 0);
      $('bumpText').textContent = `−${sim.penalty}`;
      $('lvlScore').textContent = String(points);
      $('lvlMax').textContent = `of ${maxScore(level)}`;
      $('totalScore').textContent = String(total);
      $('next').textContent = last ? 'Play again' : 'Next level';
      $('win').classList.remove('hidden');
    }
    updateStats(level);
  }
  view.render(dt, sim.won, sim.bumped);
  requestAnimationFrame(frame);
}

if (levelProblems.length) showError('Some levels were skipped:', new Error(levelProblems.join('\n')));
load(0);
$('zoom').textContent = view.zoom === 'fit' ? 'Follow' : 'Show all';
requestAnimationFrame(frame);
