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
  - The `S` (Scene Studio) drawer, `T` (Text Editor) drawer, Camera Roam HUD, and Prop Edit HUD remain fixed to the outer browser viewport so editing controls are never clipped by the 16:9 stage.

---

## 2. Per-Act Registry & Parameter Isolation

- All acts are registered in a single source of truth: the `ACTS` array in `js/main.js`.
- Each entry in `ACTS` has:
  - `id`: string act identifier (`'1'`, `'2'`, ... `'10'`)
  - `label`: display badge/button text (e.g. `'第 7 幕'`)
  - `title`: short Chinese description used in act-switcher tooltips
  - Controller mode fields (e.g. `bookMode`, `lcdMode`, and any future prop controller mode fields)
  - `inheritFromActId` / `defaultSceneOverrides`: initial defaults when the act has not yet been saved to `presentation.json`
- Every act's `scene` parameters, `textLayout`, and 3D `props` transform overrides are completely isolated under `presentation.json -> acts[actId]`. Never let edits in one act mutate another act.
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

## 4. Mandatory Rule: 3D Prop Grouping & Per-Act Editable Transforms (`props`)

Every foreground 3D character, prop, or multi-part ensemble added to the presentation MUST be **grouped by logical entity** and wired into the per-act declarative `props` editing system (`js/prop-transforms.js`, `js/prop-gizmo.js`, `PROP_GROUPS` in `js/main.js`).

### Contract for Every New 3D Prop or Character

1. **Logical Entity Grouping (Parent + Attachments = One Group)**:
   - Any character or prop and all of its visual attachments (e.g. a grasshopper + its held protest/screen/Bogost sign + its floating comic speech bubble; a book + its pages/door; a prop + its sub-meshes) MUST belong to **one** semantic `propGroupId`.
   - Attach held accessories directly under the group's root `THREE.Group` (like `carrierL.rigRoot.add(protestSign)`) or derive their world transform from the group's final matrix/scale so translating, rotating, or uniformly scaling the group ALWAYS moves/rotates/scales the entire entity as one cohesive unit.
   - Tag the group root with `markPropGroup(groupRoot, '<propGroupId>')` from `js/prop-transforms.js`.
   - Register the group in `PROP_GROUPS` in `js/main.js` with:
     - `id`: unique camelCase group identifier (e.g. `'gameboy'`, `'playerGrasshopper'`, `'book'`, `'carrierL'`, `'carrierR'`, `'broccoli'`, ...)
     - `getLabel(actDef)`: act-aware Chinese display name shown in the `S` drawer and floating Prop Edit HUD
     - `isActiveInAct(actDef)`: exact predicate for which acts the group is present in
     - `getObject()`: returns the tagged `THREE.Object3D` root
     - `getGizmoOrigin(obj, tx, out)`: returns a steady world-space visual center for the Unity 3-axis gizmo (never jittering from breathing/idle animation)
   - Never leave new 3D props ungrouped or unregistered!

2. **Visibility-Aware Raycasting for Toggleable Attachments**:
   - Three.js `Raycaster.intersectObject(..., true)` traverses `visible === false` children. For any mesh/attachment whose visibility toggles across acts (e.g. signs, doors, alternate props), assign `mesh.raycast = visibilityCheckedRaycast` from `js/prop-transforms.js` instead of `() => {}`. Hidden meshes stay unclickable while visible attachments cleanly select their parent `propGroupId`.

3. **Declarative Resting Delta & Natural Transitions (`presentation.json -> acts[actId].props`)**:
   - Per-act overrides are stored as deltas relative to the act's default resting state:
     `{ dx, dy, dz, rx, ry, rz, scale }` (Euler `'YXZ'` radians; **`scale` is strictly uniform** in `[0.25, 3.0]`, never non-uniform).
   - Controllers MUST merge these deltas into their declarative resting state (using `dampPropTransform` / `propTransformToQuat` from `js/prop-transforms.js`) rather than expecting external code to mutate `mesh.position` directly:
     - Grounded characters/props SHOULD resample `getTerrainHeight(x, z)` at their shifted `(x, z)` and add `dy` on top so horizontal adjustments hug terrain slopes naturally.
     - On `{ instant: true }` (quick act jumps & live gizmo dragging): snap `propCurrent` immediately to `propTarget` and update world matrices synchronously on frame 0.
     - On `{ instant: false }` (live presentation stepping): smoothly transition from the previous act's adjusted pose to the target act's adjusted resting pose (e.g. running/jogging carriers naturally turn and step to their new destination; curved flights compute their landing curve toward the adjusted target).

4. **Selection & Unity Gizmo UX Invariants**:
   - **Selection gating**: Clicking 3D objects to select a prop group is ONLY allowed while the `S` drawer is open (`tuningPanel.isOpen()`). Closing `S` keeps the current selection and 3D gizmo active so the user can inspect the unobstructed 16:9 stage; pressing `Esc` (when `S` is closed) deselects the prop.
   - **Unity hotkeys & 3-color axes**: `W` = Translate (Red X / Green Y / Blue Z arrows + plane squares), `E` = Rotate (Red/Green/Blue rings), `R` = Uniform Scale (Red/Green/Blue cube arms + center hub, strictly uniform).
   - **Post-DOF overlay**: `propGizmo.render(renderer)` MUST render in its own overlay `gizmoScene` AFTER `post.render()` with `clearDepth()`, so the gizmo stays crisp above Tilt-Shift Bokeh DOF and uses `clientToStageNDC` for all raycasts.

---

## 5. Local Development & Persistence

- Start the local editor server with `python editor_server.py` (or `npm start`) so edits in `S`/`T` panels auto-save to `presentation.json`.
- Before finishing any change to acts, props, or layout, verify:
  1. Both wide (e.g. 21:9 / 16:9) and narrow/tall (e.g. 4:3 / portrait) viewports preserve an exact 16:9 stage with aligned 2D text and 3D scene.
  2. Clicking non-adjacent acts in the `T` / `S` drawer (e.g. Act 1 -> Act 6 -> Act 4 -> Act 2 -> Act 5 -> Act 1) jumps instantaneously with no stuck animations or stale visuals.
  3. Normal `ArrowRight` / `ArrowLeft` stepping still animates smoothly after an instant jump, including smooth transitions between acts with custom `props` offsets.
  4. Every 3D prop group in each act can be selected while `S` is open, remains editable with `W`/`E`/`R` after hiding `S`, and persists cleanly to `presentation.json -> acts[actId].props`.
