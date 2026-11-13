# Moving Sofa

A browser puzzle game based on the moving-sofa problem. Drag the sofa through the front door,
around the corners, and into the destination zone.

Stack: TypeScript, Vite, Three.js (rendering), planck.js (2D physics).

```
npm install
npm run dev     # then open the printed URL (LAN URL works on phones)
npm run build
```

Controls: drag the sofa to pull it; rotate with the ⟲/⟳ buttons, Q/E or arrow keys,
the mouse wheel, or a two-finger twist. R resets, Z toggles zoom.

Levels are JSON files in `levels/` (floor outline, sofa start, goal), registered in `src/levels.ts`.
Walls are generated outward from the outline. Optional `holes` (solid obstacles inside the outline) allow looped hallways. Design them at `/editor.html` (Outline / Sofa / Goal modes, Play ▶ to test).

Physics (`src/physics.ts`) has no DOM dependency.
