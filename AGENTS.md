# Project Rules & Architecture Guide (`Designing Lusory Attitude`)

This repository is an interactive 3D presentation (Three.js + editable 2D typography overlay + live scene/text studio drawers + JSON persistence in `presentation.json`).

All AI agents and contributors adding new acts, props, shaders, or UI MUST follow the global invariants below.

---

## 1. Strict 16:9 Presentation Stage (Global Invariant)

The presentation MUST render at an exact **16:9** aspect ratio regardless of browser window size or monitor aspect ratio.

- **Stage container**: `#presentation-stage` in `index.html` / `styles.css` is centered in the viewport (`width: min(100vw, calc(100vh * 16 / 9))`, `height: min(100vh, calc(100vw * 9 / 16))`, `aspect-ratio: 16 / 9`, `container-type: size`).
- **Outer letterbox**: `html, body` remains `#000000`. Sky/horizon background tint updates MUST target `#presentation-stage`, never `document.body`.
- **3D Renderer & Camera**:
  - `camera.aspect` is ALWAYS locked to `16 / 9` (`PRESENTATION_ASPECT` in `js/main.js`).
  - `renderer.setSize(stageW, stageH, false)` and `post.resize()` MUST size to `#presentation-stage`, NOT `window.innerWidth / window.innerHeight`.
  - Do NOT add narrow-screen FOV hacks or viewport-width media queries that alter `.editorial-scrim` or camera framing.
- **2D Overlay & Typography**:
  - `#scene-container`, `.editorial-scrim`, and `#cover-overlay` live inside `#presentation-stage` (`position: absolute; inset: 0`).
  - Any proportional text/box sizing inside `#cover-overlay` MUST use stage container units (`cqw` / `cqh`) or `%` of `#cover-overlay` — **never** viewport `vw` / `vh`, otherwise text drifts relative to the 3D scene when the window is not 16:9.
- **Pointer & Raycasting**:
  - Convert pointer coordinates to NDC relative to `#presentation-stage.getBoundingClientRect()` (via `clientToStageNDC` in `js/main.js`), never `window.innerWidth / window.innerHeight`.
- **Editor UI**:
  - The `S` (Scene Studio) drawer, `T` (Text Editor) drawer, and Camera Roam HUD remain fixed to the outer browser viewport so editing controls are never clipped by the 16:9 stage.

---

## 2. Per-Act Registry & Parameter Isolation

- All acts are registered in a single source of truth: the `ACTS` array in `js/main.js`.
- Each entry in `ACTS` has:
  - `id`: string act identifier (`'1'`, `'2'`, ... `'10'`)
  - `label`: display badge/button text (e.g. `'第 7 幕'`)
  - `title`: short Chinese description used in act-switcher tooltips
  - Controller mode fields (e.g. `bookMode`, `lcdMode`, and any future prop controller mode fields)
  - `inheritFromActId` / `defaultSceneOverrides`: initial defaults when the act has not yet been saved to `presentation.json`
- Every act's `scene` parameters and `textLayout` are completely isolated under `presentation.json -> acts[actId]`. Never let edits in one act mutate another act.
- **UI auto-sync**: Both the `T` drawer (`js/text-panel.js`) and `S` drawer (`js/tuning-panel.js`) dynamically render the quick act-jump buttons directly from `ACTS`. Never hardcode the total number of acts in UI components.

---

## 3. Mandatory Rule: Instant Act Jumping (`{ instant }`)

The presentation supports **two** ways to switch acts:
1. **Live presentation navigation** (`ArrowRight`, `Space`, `PageDown`, `ArrowLeft`, `PageUp`): calls `setActIndex(nextIndex, { instant: false })` and plays the full choreographed transitions.
2. **Quick act jump** (clicking any act button in the `T` or `S` drawer, or calling `window.lusoryPresentation.jumpToAct(actId)` / `goToAct(actId, { instant: true })`): calls `setActIndex(nextIndex, { instant: true })` and MUST land on the target act **immediately with zero animation wait**.

### Contract for Every New Act & 3D Controller

Whenever you add a new act or a new 3D controller module (like `js/book-act.js`, `js/gameboy.js`, or future act modules):

1. **Declarative resting state (no animation-history dependency)**:
   - Every act MUST have a well-defined resting state (mesh visibility, transforms, rig poses, material/texture states, UI bubbles/particles) that can be computed directly without having played earlier acts' transition animations.
2. **Support `{ instant = false }` in every controller**:
   - Every controller called from `applyActControllers(actDef, { instant })` in `js/main.js` MUST accept `{ instant = false }`.
   - When `instant: true`:
     - Immediately apply the target act's resting state (visibility, phase, angles, materials, textures).
     - Reset/hide all transient transition artifacts (turning pages, sweat/particle pools, timers, wipe shaders, one-shot reaction triggers like `glanceFired`).
     - Synchronously evaluate one zero-dt update (`update(0, lastElapsed)`) so the very first rendered frame after jumping is 100% accurate with zero 1-frame flicker.
3. **Bidirectional transition continuity after snapping**:
   - After jumping to any Act `K` with `instant: true`, pressing `ArrowRight` (to Act `K+1`) or `ArrowLeft` (to Act `K-1`) MUST still run normal smooth transitions cleanly from Act `K`'s resting state.
4. **Text & Camera synchronization**:
   - `setActIndex(..., { instant: true })` in `js/main.js` handles snapping the camera (`snapCameraToTarget`), cancelling delayed text fade/open-wait timers (`textSwapTimer`, `pendingBookOpenReveal`), and immediately rendering the target act's `textLayout`. Any new act-level delayed text reveal MUST also be bypassed when `instant === true`.

---

## 4. Local Development & Persistence

- Start the local editor server with `python editor_server.py` (or `npm start`) so edits in `S`/`T` panels auto-save to `presentation.json`.
- Before finishing any change to acts or layout, verify:
  1. Both wide (e.g. 21:9 / 16:9) and narrow/tall (e.g. 4:3 / portrait) viewports preserve an exact 16:9 stage with aligned 2D text and 3D scene.
  2. Clicking non-adjacent acts in the `T` / `S` drawer (e.g. Act 1 -> Act 6 -> Act 4 -> Act 2 -> Act 5 -> Act 1) jumps instantaneously with no stuck animations or stale visuals.
  3. Normal `ArrowRight` / `ArrowLeft` stepping still animates smoothly after an instant jump.
