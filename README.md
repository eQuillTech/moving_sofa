# Moving Sofa

A browser puzzle game based on the moving-sofa problem. Drag the sofa through the front door,
around the corners, and into the destination zone.

**Play it:** https://equilltech.github.io/moving_sofa/

Stack: TypeScript, Vite, Three.js (rendering), planck.js (2D physics). Needs Node 24 or newer.

## Run it locally

```
npm install
npm run dev          # open the printed URL (the Network URL works on phones)
```

- Game: `http://localhost:5173/`
- Level editor: `http://localhost:5173/editor.html`

Controls: drag the sofa to pull it; rotate with the ⟲/⟳ buttons, Q/E or arrow keys,
the mouse wheel, or a two-finger twist. R resets, Z toggles zoom. Tap anywhere to hide the hint.
Tap a staircase to look at the floor it leads to (tap stairs there to look further); tap anywhere else or press
Esc to go back. The sofa can't be moved while looking.
Add `?lite` to the address for old graphics hardware (no shadows or antialiasing).

## Add a level

1. Design it in the editor (Outline, Sofa and Goal modes; **Play ▶** tests it), then **Copy JSON**.
2. Save the JSON as a new file in `levels/`, for example `levels/level5.json`.
3. Register it in `src/levels.ts`: add an `import` line and put it in the `levelDefs` array.
   The order of that array is the play order.
4. Push to `main`. The site rebuilds and republishes itself.

A level file holds:

- `outline`: the floor area the sofa may use, as `[x, y]` points in meters. Walls are generated outward from it.
- `holes` (optional): solid obstacles inside the outline. A hallway around one makes a looped path.
- `zones` (optional): floor colors (`wood`, `room`, `grass`). Cosmetic only.
- `sofa`: `length`, `depth`, start `x`, `y`, and `angle` in radians. Optional `wing` (end length) and
  `bend` (degrees, 0–90) fold the ends forward into a U shape.
- `goal`: a rectangle (`x1`, `y1`, `x2`, `y2`). Every corner of the sofa must end up inside it.
- `items` (optional): furniture, `{ "type", "x", "y", "angle" }`, with as many copies as you like. Types:
  `lamp` (floor lamp), `shelf` (bookshelf), `chair`, `twinBed`, `kingBed`, `vase` (floor vase with flowers),
  `statue`, `desk` and `recliner`. Items are solid and can't be dragged. Bumping a lamp costs 50 points, a vase
  100 and a statue 150 (once per item); it's taken off the level score and the item turns red. The rest are plain
  obstacles. Sizes, penalties and labels live in `ITEM_SPECS` in `src/items.ts`, models in `src/view.ts`. Use
  the **Items** tab in the editor to place them.
- `floors` and `stairs` (optional): more floors joined by staircases. The top-level `outline`, `holes`, `zones` and
  `items` are the main floor (floor 0, named by `floor_name`). Each entry of `floors` is another floor (1, 2, ...):
  `name`, `level` (storey: 1 is upstairs, -1 downstairs) and its own `outline`, `holes`, `zones` and `items`.
  A staircase is `{ "from", "to", "x", "y", "length", "width", "angle" }`: a straight rectangle centered at `x`,
  `y`, running `length` meters in direction `angle` (radians) from floor `from` to floor `to`. It opens onto
  `from` at its start and onto `to` at its end; `from`'s outline must cover the first half of the stair
  rectangle and `to`'s the second half. Stairs have solid side rails, and floor walls inside the rectangle are
  ignored while the sofa is on the stairs. The sofa
  tilts as it climbs, and the view switches floors at the middle of the stairs. `sofa.floor` and `goal.floor`
  (default 0) say which floor the sofa starts on and the goal is on. In the editor, the **Floor** menu picks the
  floor to edit (+ Floor and Delete floor add and remove floors); placing the sofa or goal puts it on that floor.
  In **Stairs** mode, click empty floor to add stairs from the current floor to the chosen "To floor"; drag
  stairs to move them, drag the handle at either end to stretch and turn them, and set from/to, length, width
  and angle in the fields. Stairs with a problem are drawn red.
- `par_time_s` and `best_score` (optional): scoring. A level is worth `best_score` if finished within
  `par_time_s` seconds, then `best_score * exp(-(t - par_time_s) / par_time_s)`. The game total is the sum
  over completed levels. Defaults are 60 s and 500 points.

A level that is missing `outline`, `sofa` or `goal` is skipped, and the game shows which one.

## Publish

Pushing to `main` runs `.github/workflows/pages.yml`, which builds the play-only version
(`npm run build:game`, no editor) and publishes it to GitHub Pages. In the repo settings, Pages
must use **Source: GitHub Actions**.

`npm run build` makes the full build, with the editor, in `dist/`. `npm run build:game` makes the
play-only build in `dist-game/`. `.github/workflows/deploy.yml` can upload it to a web host by FTP,
but it only runs by hand.

## Code layout

- `src/physics.ts`: planck.js simulation, with no DOM code, so it runs headless (`npm run sim` plays level 1, `npm run sim:stairs` carries the sofa up to Level 5's attic).
- `src/level.ts`: level format, wall generation and validation.
- `src/stairs.ts`: staircase geometry (positions along the stairs, heights, which floor a point is on).
- `src/items.ts`: furniture types, footprints and bump penalties.
- `src/sofa.ts`: sofa shape shared by physics, the 3D view and the editor.
- `src/view.ts`: Three.js scene. `src/main.ts`: input and game loop. `src/editor.ts`: level editor.
