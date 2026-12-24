# Wanguu's Ball — Research and Implementation Plan

**Prepared:** 17 December 2026  
**Project:** Wanguu's Ball  
**Creator:** Anna Paulo Massawe  
**Christmas present for:** Francis Masanja Manane

---

## 1. The idea

**Wanguu's Ball** is an interactive Christmas gift: a palm-sized sphere made of **1,000 tiny blue balls** suspended in a black void. At rest the balls spin on their own axes, slowly orbit as one globe, and stay cobalt blue. A visitor raises a hand to their webcam and gestures change what the sphere is:

- **Fist** — the sphere tightens, spins faster, glows, and charges like an energy ball. At 100% the charge latches.
- **Open palm** — a charged sphere blasts outward: every ball morphs into a flying sword and the whole cloud roams across the screen, then the blades turn back into balls and cool to blue. If nothing is charged, the balls simply scatter and drift back.
- **Two fingers** — the balls are caught in a fluid vortex around the fingertips, shift colour with their speed, then cool back to blue when they settle. Now sensitive enough that a relaxed peace sign (fingers together or spread) stirs the whole screen.
- **Devil horns (index + pinky raised, middle + ring folded)** — **Chaos**: every ball breaks loose, scatters across the whole screen on its own wandering path, and flashes through vivid cyan → gold → ember colours on its own fast rhythm. Releasing the horns lets the cloud settle back to the blue shell.

### Christmas finale (added after the first playtest)

After the **charged blast** finishes — the sword cloud runs its course and the blast window closes — the sphere reassembles itself into a **Christmas tree built from the same 1,000 balls**: 851 green foliage balls across stacked tiers, 105 twinkling lights (red, gold, emerald, ice, warm white, tangerine), 26 warm-brown trunk balls, and an 18-ball gold star at the top. The site around it turns into a snowy Christmas night: midnight-blue sky, slow falling snow, a string of coloured lights along the top edge, and warm gold accents on the HUD, controls and landing copy.

Once the tree is up it is the **only mode that remains**: the Charge / Release / Stir controls and their shortcuts (`F`, `P`, `T`) are removed and ignored, the energy ring disappears, and the HUD becomes a "Christmas tree" card with a festive prompt. **Devil horns / Chaos** stays live and is the single working gesture: holding it breaks the tree apart across the screen in full chaos; releasing it gathers the balls back into the tree. `R` resets the whole simulation back to the idle blue sphere and restores every mode. The swap is purely additive: the tree layout lives in `src/engine/xmas.ts`, the physics/state in `sim.ts`, rendering in `Engine.ts`, and theme in `src/styles/xmas.css`.

The site has a real landing page naming the project, crediting Anna Paulo Massawe, and dedicating it to Francis Masanja Manane. The gift is never spoiled in the hero: scrolling reveals a sealed card with an **OPEN FOR THE GIFT** button; only opening it shows the dedication. Camera access is optional: mouse, touch, and keyboard provide the same experience without a camera.

**Core architecture in one line:** a thin **React 19 shell** around a custom, imperative **Three.js (WebGL2) instanced-particle engine**, with **MediaPipe Hand Landmarker** running in a Web Worker and a deterministic fixed-step physics loop on the main thread.

---

## 2. The brief, decoded into testable requirements

| Brief | Product decision | Acceptance test |
|---|---|---|
| 1,000 balls | Fixed `N = 1000` in typed arrays; rendered in one instanced draw call | Instance count is always 1000; no path creates or removes balls |
| Radius at most 1.5 mm | 1 world unit = 1 mm. Geometry radius is `1.5`; instance scale is always `1.0` | Ball radius is never above 1.5 model units (5.669 CSS px at full scale) |
| Forming a ball with distinguished space | Hollow spherical shell, radius `R0 = 54 mm` (108 mm globe), populated by a golden-angle Fibonacci lattice | At rest, minimum edge-to-edge gap is **2.28 mm**; at full charge, still **1.65 mm** |
| Blue by default; rotate on own axis | Cobalt base colour; each ball has its own spin quaternion, axis, and angular speed; shader includes an object-space pattern so rotation is visible | Idle screenshot is blue; spin is visible on every ball without any gesture |
| Colour changes fluidly with movement; back to blue when stopped | Per-ball excitation `e_i ∈ [0,1]` driven by velocity *relative to the ball's moving home point*, smoothed differently on rise and fall; colour from an OKLab lookup table | After any gesture ends, all balls return within perceptual tolerance of the idle blue in < 2.5 s |
| Fluid flow when hand moves | Divergence-free curl-noise field + fingertip drag + vortex; soft repulsion and soft bounds | Two-finger gesture moves a coherent body of balls; release settles them home |
| Fist = fast revolving energy ball whose energy level increases | Hold FIST: charge `E` rises 0→1 in ~3 s, globe spin increases to 2.5 rev/s, shell contracts 12%, glow and HUD meter rise. At 100% the charge latches | HUD reaches 100%; orb visibly tightens/spins; after latch it stays charged until blasted or reset |
| Palm = blast a created energy ball; otherwise just spread | Palm **rising edge** only. If `E ≥ 0.15`, blast with strength scaling with `E`; else restrained radial spread with no flash | One palm transition fires once; holding the palm does not repeat it |
| Two fingers = move balls in a fluid flow | Index + middle extended and spread, ring + pinky curled. Midpoint of the two fingertips is the stir cursor | Cursor produces swirl + drag; balls flow and recolor; release returns to blue |
| Black background with motion animation | True black void, additive cobalt/gold halo around the orb, bloom, velocity trails, blast shockwave; camera zooms out slightly during a burst | No opaque page background; glow/trails/shockwave animate with the orb |
| Landing page | Hero names the project + creator + live orb only — **never** the recipient or a play CTA. Scrolling reveals a sealed gift card with an exact **OPEN FOR THE GIFT** button; opening it shows the dedication to Francis Masanja Manane and the creator credit. Gesture guide (4 gestures incl. devil horns), footer. | Name, creator, and the exact button text are readable; dedication is hidden until the gift is opened |
| Devil horns → chaos | New 4th gesture; `Mode` gains `CHAOS`, `Gesture` gains `DEVIL`; balls scatter across the screen on wandering paths and flash through vivid colours; `chaosBlend` telemetry | Devil horns enter CHAOS; balls roam screen-wide within bounds; every ball flares through the palette; release settles to blue |
| Project name | **Wanguu's Ball** everywhere (curly apostrophe in display copy, straight in metadata) | Consistent title, wordmark, OG title, favicon |
| Creator and gift | "Created by Anna Paulo Massawe" · "A Christmas present for Francis Masanja Manane" | Exact spelling on landing, dedication, footer, and share metadata |

**Non-goals for v1:** sound, multiplayer, cloud accounts, analytics, recording or uploading video, a full Navier–Stokes solver, two-hand gestures, and a WebGPU-only path.

---

## 3. Research findings that shaped the plan

| # | Finding | Source | Decision it drives |
|---|---|---|---|
| 1 | MediaPipe **Hand Landmarker** returns 21 landmarks per hand in two coordinate spaces: normalized image `landmarks` and metric `worldLandmarks`, in `VIDEO` mode via `detectForVideo(frame, timestamp)`. JS results expose `landmarks`, `worldLandmarks`, and `handedness` (the older `handednesses` field is deprecated). | Google AI Edge docs; `@mediapipe/tasks-vision@1.4.0` type definitions | Use it. Normalized landmarks drive the stir cursor; world landmarks (metres) drive scale-invariant gesture geometry |
| 2 | Published model latency on a Pixel 6: **12.27 ms GPU / 17.12 ms CPU** for the full Hand Landmarker. | Google AI Edge model benchmark | A synchronous call on the render thread would eat most of a 16.7 ms frame. Run inference + classification in a Worker and send small snapshots to the main thread |
| 3 | The model bundle is about **7.8 MB** (`hand_landmarker.task`, FP16); the WASM files are about **15 MB** uncompressed in the npm package. | Hugging Face model card; local `npm pack` inspection | Never load tracker assets on the landing page. Load only after "Turn on camera"; self-host WASM + model with long-lived caching; show a progress state |
| 4 | Browser GPU delegation can fail; CPU fallback exists, and Worker + `OffscreenCanvas` worked in reports but is not guaranteed on every browser. | GitHub issues on `google-ai-edge/mediapipe`; package API | Worker with GPU delegate → Worker with CPU delegate → main-thread tracker. Never make the camera path single-point-of-failure |
| 5 | `getUserMedia` requires a **secure context** (HTTPS or localhost), explicit permission, and throws `NotAllowedError` / `NotFoundError` / `NotReadableError`. Camera frames must stay local. | MDN `MediaDevices.getUserMedia()` | Explicit pre-flight gate; request camera only on click; clear error copy; stop tracks on leave; no recording/upload |
| 6 | Three.js `InstancedMesh` renders many copies of one geometry in one draw call; per-instance transforms live in `instanceMatrix`, per-instance colours in `instanceColor`, and both need `needsUpdate = true`. | Three.js `InstancedMesh` docs | 1000 balls = one `InstancedMesh` with a custom `ShaderMaterial`, low-poly sphere geometry, and per-instance attributes; never 1000 meshes or DOM nodes |
| 7 | WebGPU is now supported across Chrome, Edge, Firefox, and Safari, but support still has OS/browser gaps (e.g. Firefox Linux/Android, Safari pre-26, older devices). MediaPipe's web GPU delegate still uses WebGL2. | web.dev "WebGPU is now supported in major browsers" (25 Nov 2025), platform notes | **WebGL2 is the baseline.** WebGPU is an optional future compute upgrade, not a dependency |
| 8 | Curl noise produces divergence-free procedural velocity fields that read as fluid without a grid solver. | Bridson, Hourihan & Nordenstam, *Curl-noise for procedural fluid flow*, SIGGRAPH 2007 | Fluid = swirl + fingertip drag + 2D curl-noise stream function. Cheap, stable, deterministic |
| 9 | The **1€ filter** is a speed-adaptive low-pass filter built for noisy interactive signals: low cutoff at rest, high cutoff during fast motion. | Casiez, Roussel & Vogel, CHI 2012 | One 1€ filter per cursor axis; far less lag than a fixed EMA during stirring |
| 10 | Perceptual colour blending should happen in **OKLab**, not sRGB. | OKLab (Björn Ottosson); MDN colour interpolation docs | Build a 256-entry OKLab→linear-sRGB palette LUT; no muddy blue-to-gold transitions |
| 11 | In CSS, absolute lengths are anchored at **1 in = 96 px = 25.4 mm**, so 1 mm = 3.7795 CSS px. A browser cannot measure a monitor's true physical DPI without calibration. | W3C CSS Values 4, absolute lengths | Treat "mm" as CSS-mm: ball radius ≤ **5.669 CSS px**. On narrow screens scale down further so the orb fits. State this caveat honestly in docs |

### Versions checked on npm (17 Dec 2026)

`react` / `react-dom` 19.3.1 · `three` 0.187.0 · `vite` 8.4.4 · `typescript` 7.0.2 · `@mediapipe/tasks-vision` 1.4.0 · `zustand` 5.1.0 · `vitest` 5.1.2 · `playwright` 1.66.0.

Pin exact versions in `package.json` with a lockfile. If any plugin has a compatibility gap with a just-released major, pin to the previous stable line rather than fighting it.

### Stack decisions

| Layer | Choice | Why |
|---|---|---|
| UI shell | React 19 + TypeScript + Vite | Fast static build, simple component model, no server required |
| 3D | Three.js + WebGL2, custom shader, `InstancedMesh` | 1000 balls is trivial geometry but needs full control of per-instance colour/emission; WebGL2 has the widest reach |
| State | Zustand only for discrete app state; engine telemetry via a small throttled event bus | No React re-render per animation frame |
| Hand tracking | `@mediapipe/tasks-vision` Hand Landmarker, self-hosted WASM + model, Web Worker | Best-documented browser hand landmarks; local processing |
| Styling | Plain CSS with design tokens + CSS Modules | One bespoke page; no UI kit or utility-class overhead |
| Tests | Vitest (unit/property), Playwright (E2E, visual, fallback, landmark injection) | Deterministic math + browser coverage |
| Deploy | Static host with HTTPS + SPA rewrite for `/play` | Camera requires HTTPS; no backend exists |

**Rejected:** React Three Fiber (adds composition magic around an imperative 1000-body typed-array loop for no benefit); 1000 DOM/canvas-2D balls (paint cost, no real depth/bloom); a WebGPU-first renderer (reach); full FLIP/SPH fluid (costly, less controllable, and readability of the patterns is the point); the MediaPipe Gesture Recognizer model (we need custom thresholds for our exact three gestures, and a geometric classifier on landmarks is inspectable and testable).

---

## 4. Experience and visual direction

**Kind:** interactive software toy / digital gift (dark, technical, warm in copy).  
**One main action:** **Open the sphere**.  
**One visual system:** the orb is the only hero effect and only WebGL scene. Background is pure black. Landing sections below the hero are typography and three small instructional diagrams, never competing effects.

### Palette

| Role | Token | Value |
|---|---|---|
| Void | `--bg` | `#000000` |
| Primary text | `--ink` | `#F4F2EC` (warm off-white) |
| Secondary text | `--ink-muted` | `#A7ADBA` |
| Hairlines | `--line` | `rgba(255,255,255,0.12)` |
| Idle ball blue | `--blue` | `#1F5BFF` cobalt |
| Charge gold | `--gold` | `#FFD166` |
| Peak / warm white | `--peak` | `#FFF6E0` |
| Accent for small UI details | `--amber` | `#FFC857` |

No violet or lavender anywhere in UI or particle palette. Christmas warmth comes from amber/gold light and the dedication typography, not from red/green kitsch or Santa imagery.

**Ball colour ramp (by excitation `e`):** `#1F5BFF` (0.00) → `#1487FF` (0.20) → `#18C9FF` (0.40) → `#5DF2E3` (0.58) → `#FFD166` (0.75) → `#FFB347` (0.90) → `#FFF6E0` (1.00). The ramp is sampled in OKLab and converted to linear sRGB for the GPU.

### Typography (self-hosted WOFF2, subset)

- **Display / H1 / dedication:** Instrument Serif (OFL) — large, editorial, a gift rather than a gadget.
- **UI / body / buttons:** Geist Sans (OFL) — plain, 16–18 px body, strong at small HUD sizes.
- **Labels / telemetry / eyebrows:** Geist Mono (OFL), uppercase 11–12 px with +0.08em tracking.

### Landing page (`/`) — one idea per screen

The hero is an **introduction, not a reveal**: it names the project and credits the creator but never shows the recipient or any play option. The recipient and the "open" moment live behind a scroll-reached sealed card.

```
DESKTOP 1440×900 (hero, 100svh)
┌──────────────────────────────────────────────────────────────────────┐
│ Wanguu's Ball                         How it works   [Pause motion]  │
│                                                                      │
│  An interactive sphere of small worlds                               │
│                                                                      │
│  Wanguu's                     ·  · ·   · · ·  ·                      │
│  Ball                          ·  ·  ●●●  ·  ·      (live orb in     │
│                                 · · ●●●●●●● · ·      anchor, 408 px)   │
│  A thousand small blue worlds,  ·  ·  ●●●  ·  ·                      │
│  moved by your hand.             · · · · · · ·                       │
│                                                                      │
│  [ See how it moves ]   [ Scroll down ]                              │
│                                                                      │
│  Created by Anna Paulo Massawe                                       │
└──────────────────────────────────────────────────────────────────────┘

[scroll]

┌──────────────────────────────────────────────────────────────────────┐
│  Four gestures. One living sphere.                                   │
│                                                                       │
│  01  ✊ Close your fist        02  ✋ Open your palm                  │
│  03  ✌ Raise two fingers      04  🤘 Throw up your horns             │
│                                                                       │
│  BEFORE YOU GO                                                       │
│  Some things are better opened slowly. …                             │
│                                                                       │
│  [ OPEN FOR THE GIFT ]  ← sealed, exact text                         │
└──────────────────────────────────────────────────────────────────────┘

[after clicking OPEN FOR THE GIFT — #gift-reveal]

┌──────────────────────────────────────────────────────────────────────┐
│  A CHRISTMAS PRESENT                                                 │
│                                                                      │
│  For Francis Masanja Manane.                                         │
│  A little universe to play with this Christmas.                      │
│                                                                      │
│  Created by Anna Paulo Massawe                                       │
│                                                                      │
│  [ Open the sphere ]   [ Play without camera ]                       │
└──────────────────────────────────────────────────────────────────────┘

MOBILE 390×844 (hero, 100svh)
nav → eyebrow → H1 → subline → orb anchor (≈280 px) → two full-width
buttons → creator line. Nothing overlaps; the anchor is measured by JS.
The gesture grid collapses 4-col → 2-col (≤900px) → 1-col (≤560px).
```

**Copy deck (draft):**

- Eyebrow: *An interactive sphere of small worlds*
- H1: **Wanguu's Ball**
- Subline: *A thousand small blue worlds, moved by your hand.*
- Primary CTA: **See how it moves** → gesture guide section
- Secondary CTA: **Scroll down**
- Nav: "The gift" (jumps to the sealed gift card)
- Creator line: *Created by Anna Paulo Massawe*
- Gift card eyebrow: *Before you go / Some things are better opened slowly.*
- Sealed button (exact): **OPEN FOR THE GIFT**
- Reveal: *A Christmas present · For Francis Masanja Manane · A little universe to play with this Christmas · Created by Anna Paulo Massawe*
- Reveal actions: **Open the sphere** → `/play` pre-flight gate · **Play without camera** → `/play?mode=fallback`

**Section 2 — "Four gestures. One living sphere."** (1 screen) Four numbered instruction blocks, each with a minimal drawn hand glyph, a verb heading, and one sentence:

1. **Close your fist** — *The sphere tightens, spins faster, and gathers light. Hold until the ring is full.*
2. **Open your palm** — *A charged sphere bursts outward: every ball becomes a flying sword and roams across the screen, then turns back into balls.*
3. **Raise two fingers** — *Move them and the balls follow like water, then settle back to blue. Works whether your fingers are spread or together.*
4. **Throw up your horns** — *Devil horns unleash total chaos: every ball scatters across the screen and flashes through vivid colours on its own.*

**Footer:** one line: *Wanguu's Ball · Created by Anna Paulo Massawe* plus an "Open for the gift" link that jumps back to the sealed card. Camera privacy note, `Pause motion` toggle, third-party notices link. No invented reviews, numbers, or stock photography.

**Landing motion rules:** hero enters once on load; the live orb idles (slow globe orbit, individual spin, blue) with an additive glow. Hover/press states on buttons. When the hero scrolls out of view, the orb pauses via `IntersectionObserver` to save battery. Respect `prefers-reduced-motion`: no entrance movement, idle globe spin reduced to a barely perceptible drift, bloom off, and the `Pause motion` control remains available. No scroll-triggered fade-ins, parallax text, or scroll-jacking.

### Play view (`/play`)

```
┌──────────────────────────────────────────────────────────────────────┐
│ Wanguu's Ball            ● Camera on · local only        [Pause] [×] │
│                                                                      │
│                                          ┌────────────────────────┐  │
│                      · · ●●● · ·          │   ENERGY        64%    │  │
│                   · · ●●●●●●●●● · ·       │   ▓▓▓▓▓▓▓▓▓▓▓░░░░░░    │  │
│                   ·  ●●●● (  ● ) ●●●       │   Hold your fist       │  │
│                   · · ●●●●●●●●● · ·       └────────────────────────┘  │
│                      · · ●●● · ·                                     │
│                                                                      │
│              ◜◝ faint cursor halo only while stirring                │
│                                                                      │
│      [✊ Hold to charge] [✋ Release] [✌ Stir]   (touch fallback)     │
│         Hold a fist to charge · two fingers to stir                  │
└──────────────────────────────────────────────────────────────────────┘
```

- **Single persistent canvas** behind both views. The orb's anchor moves smoothly from the landing hero column to the viewport center when entering play, so there is one WebGL context and a cinematic transition instead of a page reload.
- **Pre-flight gate** (shown over the play view until a choice is made):
  - "This sphere listens to your hand."
  - "Your camera is used only in this browser to follow three gestures: a fist, an open palm, and two fingers. Nothing is recorded or uploaded."
  - Primary: **Turn on camera**. Secondary: **Play without camera**. A back link returns to the landing page.
- **Camera indicator & preview:** status chip reads "Camera on · local only". The video preview is **off by default** (tracking works without showing it); a small "Show preview" toggle reveals a 160×120 mirrored thumbnail for framing help only. No video is ever sent anywhere.
- **HUD:** circular energy ring around the orb (0–100%) plus compact meter card; numeric percent is always shown so energy is never communicated by colour alone. Contextual prompt line at the bottom:
  - rest: "Hold a fist to charge, or raise two fingers to stir."
  - charge: "Keep holding — the sphere is charging."
  - full: "Charged. Open your palm."
  - fluid: "Move your hand to stir."
  - burst: "Release." / "Scatter."
  - settling: "Settling…"
- **Fallback controls** (always available, also pointer/touch friendly):
  - Keyboard: hold `F` = fist; press `P` = palm; hold `T` and move pointer = two fingers/stir; `R` = reset; `Esc` = pause/leave; `Space` never hijacks scroll.
  - Touch: three buttons (≥44 px) — hold **Charge**, tap **Release**, press-and-drag **Stir** over the orb. Pointer position drives the stir cursor.
- **Pause motion:** pauses the engine loop and camera processing; resume restores state. Leaving stops camera tracks and terminates the worker.

---

## 5. Geometry, millimetres, and pixels

### 5.1 World units and the 1.5 mm cap

- Simulation units: **1 world unit = 1 millimetre**. Right-handed axes: `+X` right, `+Y` up, `+Z` toward the viewer. Origin = orb centre.
- Each ball is a low-poly sphere of **radius exactly 1.5 units**. Instance scale is fixed at `(1, 1, 1)`; only translation and rotation vary. No state may enlarge a ball.
- **CSS pixel scale:** CSS defines `1 in = 96 px = 25.4 mm`, so

  `pxPerMm_max = 96 / 25.4 = 3.779527559 CSS px per mm`

  A 1.5 mm radius therefore projects to at most

  `r_px = 1.5 × 3.779527559 = 5.669 CSS px` (diameter 11.339 CSS px).

  Honest caveat: physical monitor DPI cannot be read reliably from the web; CSS-mm is the only deterministic mapping. This is documented rather than pretending pixel-perfect physical millimetres.

- **Responsive scale:** the orb must fit its stage without shrinking the balls' gap below visibility. Define

  `pxPerMm = min(96/25.4, f × min(W_css, H_css) / 108)`

  where `108 mm = 2 × R0` is the idle globe diameter, and `f = 0.84` for the landing anchor (sized by its measured DOM rect) or `f = 0.72` for the full play viewport (leaving HUD margin). On narrow screens the balls get *smaller* than the CSS-mm cap, never larger.

  | Context | `pxPerMm` | Globe diameter | Ball diameter | Min gap at rest |
  |---|---|---|---|---|
  | Desktop 1440×900, play | 3.780 | 408.2 px | 11.34 px | 8.62 px |
  | Phone 390×844, play | 2.600 | 280.8 px | 7.80 px | 5.93 px |
  | Small phone 320×568, play | 2.133 | 230.4 px | 6.40 px | 4.86 px |

- **Orthographic camera:** use an orthographic camera whose world-to-pixel ratio is exactly `pxPerMm` at every width. This keeps the 1.5 mm radius invariant across depth (a perspective camera would magnify near-side balls beyond the cap). Depth still reads through occlusion, lighting, bloom, trails, and motion. World origin is offset so it projects to the measured anchor centre; the offset lerps from the landing anchor to viewport centre when entering play.

### 5.2 Why a hollow shell, and the exact spacing

A solid dense packing of 1000 spheres of radius 1.5 mm would occupy only about `1000 × (4/3)π(1.5)³ / 0.64 ≈ 22,100 mm³`, i.e. a solid globe of radius ≈ **17.4 mm** — about a marble — with no room for 1000 distinguishably spaced balls. A hollow shell satisfies both the ball size and the visible spacing.

**Fibonacci sphere** for `i = 0 … N−1`, `N = 1000`, golden ratio `φ = (1+√5)/2`:

```
z_i = 1 − 2(i + 0.5) / N
θ_i = 2π i / φ                       (golden angle ≈ 137.508°)
s_i = (√(1 − z_i²)·cos θ_i, √(1 − z_i²)·sin θ_i, z_i)
```

Home positions in the orb's rotating frame: `a_i = R_shell · s_i`. Initial orb orientation rotates the shell so the spiral seam is not aligned with the camera.

**Measured lattice properties** for this exact construction (computed for N=1000 at planning time):

| Quantity | Unit sphere (chord) | At `R0 = 54 mm` |
|---|---|---|
| Nearest-neighbour distance, minimum | 0.09777 | **5.280 mm** centre-to-centre |
| Nearest-neighbour distance, mean | 0.10662 | 5.757 mm centre-to-centre |
| Clear gap = centre distance − 3.0 mm, minimum | — | **2.280 mm** (8.62 CSS px at full scale) |
| Clear gap, mean | — | 2.757 mm (10.42 CSS px) |
| Max charge contraction (88% radius) | `R = 47.52 mm` | min centre 4.646 mm → **min gap 1.646 mm** (6.22 CSS px) |

The shell contracts only 12% at full charge so the gap never collapses. The original physical requirement ("distinguished space") is therefore guaranteed by construction at rest and while charged, not left to chance.

### 5.3 Bounds and burst framing

- **Landing / headless:** soft spherical bound `R_bound = 0.92 × min(halfWidthMm, halfHeightMm)` around the orb centre (≈130 mm on the landing anchor), keeping the idle globe compact.
- **Play:** a world-space axis-aligned box `±(halfW − 4 mm), ±(halfH − 4 mm)` in X/Y, clamped in Z to `±70 mm`, computed from the viewport half extents minus a 4 mm guard. This lets a full blast carry the sword-cloud across the whole screen while balls never leave the viewport. `SCREEN_Z_LIMIT = 70 mm` keeps chaos balls in front of the camera.
- During a **blast**, the camera zooms out smoothly to `0.72×` (phone) / `0.90×` (desktop) `pxPerMm` over ~120 ms and eases back as the balls settle. Effective bounds recompute from the zoomed scale so a full-power blast stays on screen. Zoom only ever reduces on-screen ball size, never increases it.
- On resize / orientation change: recompute anchor rect, `pxPerMm`, camera extents, and bounds; keep ball world positions unchanged and let bounds resolve gently.

---

## 6. Architecture

```
┌──────────────────────────── React shell (DOM, a11y, copy) ────────────────────────────┐
│  App (view: landing | play, route via History API)                                    │
│   ├─ OrbCanvasHost  (single fixed <canvas>, one WebGL context)                        │
│   ├─ Landing        (hero, gesture guide, dedication, footer)                         │
│   ├─ PlayOverlay    (pre-flight gate, HUD, prompts, fallback controls, pause)         │
│   └─ Telemetry (throttled 10 Hz)  ←  useSyncExternalStore / refs; no 60 fps setState   │
└───────────────────────────────────────┬───────────────────────────────────────────────┘
                                        │ commands (setMode, setAnchor, setCursor, trigger)
┌───────────────────────────────────────▼───────────────────────────────────────────────┐
│                         OrbEngine (plain TS class, owns rAF loop)                     │
│  layout: Fibonacci sites → anchors         input state: gesture, energy, mode         │
│  physics (fixed h = 1/120): forces → integrate → repulsion grid → bounds              │
│  color: rest-relative excitation → OKLab LUT → per-instance linear RGB                │
│  render: instanced balls + trails + halo + shockwave → EffectComposer                  │
└───────────────▲───────────────────────────────────────────────────────────────────────┘
                │ snapshots 30 Hz: {gesture, cursor x/y, hand present, timestamp}
┌───────────────┴───────────────────────────────────────────────────────────────────────┐
│ TrackerClient (main thread)                                                           │
│  getUserMedia → hidden <video> → requestVideoFrameCallback → createImageBitmap →      │
│  postMessage(bitmap, timestamp, [bitmap])                                             │
│         │                                                                             │
│  tracker.worker.ts: HandLandmarker (GPU, fallback CPU) → classifier → stabilized       │
│  gesture + cursor/vel + landmarks snapshot. No video ever leaves the worker.           │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

**Why classification in the worker?** Keep the main thread free for physics + rendering; the worker only sends ~30 small messages/second. Classification functions are pure and shareable with unit tests in Node. The engine receives only normalized gesture results and a cursor position.

### File layout

```
wanguu/
├─ index.html
├─ package.json / package-lock.json
├─ vite.config.ts
├─ public/
│  ├─ mediapipe/hand_landmarker.task        # fetched by script, SHA-256 verified
│  ├─ mediapipe/wasm/                       # copied from @mediapipe/tasks-vision
│  ├─ fonts/                                # self-hosted WOFF2 + licenses
│  ├─ og/wanguu-ball.jpg                    # captured from the real orb + title
│  ├─ favicon.svg
│  └─ third-party-notices.txt
├─ scripts/
│  ├─ fetch-model.mjs                       # download + verify checksum
│  └─ copy-wasm.mjs                         # deterministic copy into public/
├─ src/
│  ├─ main.tsx / App.tsx
│  ├─ styles/tokens.css, base.css, landing.css, play.css
│  ├─ landing/Hero.tsx, GestureGuide.tsx, Dedication.tsx, Footer.tsx
│  ├─ play/PlayOverlay.tsx, PreflightGate.tsx, EnergyHUD.tsx, PromptLine.tsx,
│  │       FallbackControls.tsx, CameraChip.tsx, PauseButton.tsx
│  ├─ orb/OrbCanvasHost.tsx, useOrbEngine.ts
│  ├─ engine/
│  │  ├─ constants.ts
│  │  ├─ fibonacci.ts
│  │  ├─ Engine.ts              # rAF, fixed-step accumulator, mode orchestration
│  │  ├─ camera.ts              # orthographic fit, anchor projection, burst zoom
│  │  ├─ physics.ts             # forces, integrator, spatial hash, bounds
│  │  ├─ flow.ts                # curl-noise + vortex + drag
│  │  ├─ color.ts               # OKLab LUT, excitation
│  │  ├─ scene.ts               # renderer, composer, bloom, resize/dispose
│  │  ├─ orbMaterial.ts         # ShaderMaterial for instanced balls
│  │  ├─ shockwave.ts / trails.ts / halo.ts
│  │  └─ telemetry.ts
│  ├─ input/
│  │  ├─ tracker.worker.ts
│  │  ├─ TrackerClient.ts       # camera lifecycle, worker RPC, fallback
│  │  ├─ classifier.ts          # pure landmark → gesture features
│  │  ├─ oneEuro.ts
│  │  ├─ mapping.ts             # normalized tip midpoint → cursor world
│  │  └─ virtualInput.ts        # keyboard / pointer / touch fallback
│  ├─ state/appStore.ts
│  └─ test/fixtures/*.json      # consented, local-only recorded landmark sequences
└─ tests/e2e/                   # Playwright specs + screenshots
```

### React / engine boundary

- React never stores ball positions, energies, or per-frame numbers. It owns: view, camera status, pre-flight visibility, active prompt, pause flag, modals, and fallback controls.
- The engine exposes an imperative API: `mount(canvas, anchorRect)`, `setMode('landing' | 'play')`, `setAnchor(rect)`, `setGesture(gesture, cursor)`, `setPaused(bool)`, `dispose()`, and a 10 Hz telemetry callback.
- Discrete telemetry (`state`, `energyPercent` rounded, `gesture`, `fps`) updates HUD via a throttled subscription. The energy ring may be driven directly from telemetry at 10 Hz plus a CSS transition; no 60 Hz React renders.
- One `rAF` loop exists in the whole app. When paused or hidden it stops scheduling.

---

## 7. Rendering plan

### 7.1 Balls

- Geometry: UV-sphere / icosphere radius 1.5 mm, roughly **200–400 triangles** (e.g. `SphereGeometry(1.5, 16, 12)`), rendered via one `InstancedMesh(geometry, material, 1000)` with `frustumCulled = false`.
- Per-frame uploads:
  - `instanceMatrix` (`Float32Array`, 16 floats/ball): translation `p_i` + ball spin quaternion `q_i`; scale always 1.
  - `aColor` instanced `Float32Array(3)` linear RGB from palette LUT.
  - `aEnergy` instanced `Float32Array(1)` for emission, rim boost, and pattern contrast.
  - Total ≈ 80 KB/frame — negligible.
- Material: custom `ShaderMaterial` (explicitly using `instanceMatrix`) with stylised but physically readable shading:
  - key light from upper-left-front, cool blue fill from lower-right, Fresnel rim `pow(1 − N·V, 2.5)` in ball colour;
  - Blinn–Phong / GGX-like specular highlight with roughness ≈ 0.25;
  - emissive term `aColor × (0.10 + 2.4 × e_i²)` so only excited balls push above the bloom threshold; idle balls stay rich cobalt with a crisp highlight, not neon;
  - tone mapping ACES Filmic + sRGB output handled at the end of the composer chain.
- **Visible own-axis spin:** a uniform sphere looks identical when rotated, so the shader adds a restrained object-space "meridian" pattern — a soft narrow band plus a faint cap speckle in local coordinates (≈10–15% brightness modulation). Because it lives in object space, it travels across each ball as `q_i` turns. Idle spin: random axis tilted 25–65° from the world Y axis, angular speed 0.8–2.2 rad/s per ball. During charge multiply angular speed by `1 + 3.5E`; during flow multiply by `1 + 0.6 e_i`. Quaternion integration: `q_i ← normalize(q_i + ½h·(ω_i,0) ⊗ q_i)` at the fixed physics step.

- **Blast → swords:** on a charged palm blast, every ball morphs into a low-poly flying sword (blade, guard, grip, pommel merged into one faceted geometry, ~1.4 units tall, scaled per-instance to ~14–17 mm) drawn from a second `InstancedMesh` sharing the per-instance colour/energy attributes. Blade orientation follows each ball's velocity (tip-first) with a slow per-instance roll so guards catch the light. While `swordBlend > 0` balls shrink (`scale = 1 − 1.4·swordBlend`) and the palette biases toward gold→ember so blades stay readable; the central halo and bloom are pulled back. After `swordTimer` (1.0 s) the blades morph back into balls and cool to blue.

### 7.2 Background, glow, trails, shockwave

- Clear colour pure black. One additive camera-facing **halo billboard** behind the orb (radial falloff, cobalt at rest → cyan/gold with excitation/charge), size and intensity scale with `E` and mean excitation. A CSS vignette overlay darkens the screen corners without covering the orb.
- **Velocity trails:** one `LineSegments` draw with 1000 segments, vertex `i0 = p_i`, `i1 = p_i − v_world_i · τ_trail` using world velocity `v_world_i = Q·(Ω × x_i + u_i + Ṙ·s_i)` (`τ_trail ≈ 0.045 s`, max 32 mm). Additive, coloured from the ball LUT, per-vertex opacity proportional to `e_i`; skipped entirely when all `e_i < 0.03`. Cheap (2000 vertices) and a large contributor to the fluid read.
- **Shockwave:** one camera-facing ring quad/mesh (additive) centered on the orb for blast only: radius eases from `R_shell` to `1.05 × R_bound` over 0.55 s, thickness 2–8 mm, colour gold → warm white, opacity `(1 − u)²`; bloom briefly pulses and decays. No full-screen white flash, no more than one flash per blast.
- **Stir cursor halo:** a faint additive ring at the stir cursor, visible only while TWO is active, helps users connect hand and flow without showing camera video.

### 7.3 Post-processing and quality scaling

- `EffectComposer`: `RenderPass` → `UnrealBloomPass` (threshold ≈ 0.78, strength ≈ 0.85, radius ≈ 0.55) → `OutputPass` (renderer `ACESFilmicToneMapping`, `SRGBColorSpace`). On landing, bloom strength is lower (≈0.55) so idle blue stays crisp.
- Renderer pixel ratio capped at `min(devicePixelRatio, 2)` desktop and `min(devicePixelRatio, 1.5)` when the primary pointer is coarse/mobile.
- **Adaptive quality controller:** rolling average frame time over 120 frames.
  - > 22 ms: reduce pixel ratio to 1.25, lower bloom resolution, drop trails.
  - > 30 ms: disable bloom pass, keep halo/emissive highlights.
  - Tracker cadence may drop to 20 fps independently; render loop stays at display refresh.
- Handle `webglcontextlost` (prevent default, pause, rebuild on restore) and `webglcontextrestored`. If WebGL2 is unavailable at mount, show the static CSS poster orb on landing and a clear message in play; the landing page remains complete.
- Dispose every geometry, material, render target, composer pass, event listener, and `renderer.dispose()` on unmount; stop `rAF`.

### 7.4 Background animation during motion

The black background is not static when the orb acts: the additive halo expands and shifts from cobalt to cyan/gold with charge or flow; bloom strength follows excitation; a blast adds the expanding ring and brief zoom-out; trails streak from fast balls; the energy ring fills. All background motion is generated by the same excitation values as the balls, so it always feels caused by the orb rather than decorative.

---

## 8. Hand input pipeline

### 8.1 Camera lifecycle (only after explicit user action)

1. User clicks **Turn on camera** on the pre-flight gate (a real user gesture).
2. In parallel: start camera request and worker/tracker initialization so permission thinking time overlaps model loading. Show "Warming up the hand tracker…" with a progress bar (model 7.8 MB + WASM streamed from same origin).
3. `getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } } })`.
4. Hidden `<video muted playsinline autoplay>` plays the stream. No audio track is requested.
5. Wait for worker ready; then start frame forwarding.
6. **Stop/cleanup:** stop every `MediaStreamTrack`, set `video.srcObject = null`, terminate worker, release landmarker (`close()`), clear pending bitmaps. Called on Leave, component unmount, and explicit "Turn camera off". On tab hide, suspend frame forwarding but keep the stream warm; on `pagehide`, always stop tracks.

**Error copy (specific, actionable):**

- `NotAllowedError` → "Camera permission was blocked. Allow camera access in your browser's site settings, or play without the camera."
- `NotFoundError` → "No camera was found. You can still play with the mouse, touch, or keyboard."
- `NotReadableError` / `AbortError` → "The camera is busy in another app. Close it there, then try again."
- Insecure context / unsupported → "Camera needs a secure HTTPS connection and a modern browser. Play without the camera instead."
- Worker/tracker init failure → automatic CPU/main-thread fallback; if that fails, show the fallback play mode with a short note, never a dead end.

### 8.2 Worker and tracker setup

```ts
// worker-side (conceptual)
const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
const landmarker = await HandLandmarker.createFromOptions(fileset, {
  baseOptions: { modelAssetPath: "/mediapipe/hand_landmarker.task", delegate: "GPU" },
  runningMode: "VIDEO",
  numHands: 1,
  minHandDetectionConfidence: 0.5,
  minHandPresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
});
const out = landmarker.detectForVideo(bitmap, frameTimestampMs);
// out.landmarks[0]: 21 normalized {x,y,z};  out.worldLandmarks[0]: 21 metric {x,y,z}
// out.handedness[0][0]: {categoryName:'Left'|'Right', score}
```

- **Frame forwarding:** prefer `video.requestVideoFrameCallback` (fires once per decoded camera frame, with a `DOMHighResTimeStamp`); fallback to `rAF` + `video.currentTime !== lastTime`. On each new frame call `createImageBitmap(video)` and transfer it to the worker. The worker runs detection, closes the bitmap promptly, classifies, and posts back a compact snapshot. Timestamps passed to `detectForVideo` are strictly increasing (required by VIDEO mode).
- **Why not detect inside the main `rAF`?** Synchronous inference adds up to ~12 ms (published Pixel 6 GPU figure) to a 16.7 ms frame budget, causing jank. The worker isolates it.
- **Fallback ladder:** Worker + GPU delegate → Worker + CPU delegate → main-thread tracker (dynamic import of the same package, detection only on new camera frames, render loop keeps going). Log which path is active in telemetry (`trackerBackend`) for QA; show a subtle "Lite tracking" note only if degraded.
- **Self-hosting:** model and WASM live under `/public/mediapipe/`; no runtime CDN dependency. `scripts/fetch-model.mjs` downloads `hand_landmarker.task`, checks SHA-256, and fails the build on mismatch. CSP must allow same-origin scripts and WASM (`'wasm-unsafe-eval'`, `worker-src 'self'`); no `SharedArrayBuffer` or cross-origin isolation needed.
- **Frame rate:** camera inference at up to 30 fps, render at display rate. If a frame takes too long, drop incoming frames rather than queueing (latest frame wins) to keep gesture latency low.

### 8.3 Landmark → cursor mapping and filtering

Only **normalized image `landmarks`** are used for the stir cursor. Selfie mirror is applied in math only (the frame sent to the model stays unmirrored, preserving handedness labels):

```
mx = 1 − x_mid          (mirror horizontally so moving right moves right)
my = y_mid
u_x = clamp((mx − 0.5) / 0.40, −1, 1)      # ±40% of camera width maps to ±1
u_y = clamp((0.5 − my) / 0.36, −1, 1)      # keep isotropic hand feel
cursorWorld.xy = orbCenter.xy + R_reach · (u_x, u_y)
R_reach = 0.82 · min(halfWidthMm, halfHeightMm)   # using current camera extents
cursorWorld.z = 0
```

Where `(x_mid, y_mid)` is the midpoint of index tip `#8` and middle tip `#12` for TWO, otherwise the wrist or hand centre (ignored by non-fluid states). The multiplier `R_reach` lets comfortable hand travel reach the whole interaction field without leaving the frame. Values are clamped so the cursor never escapes the stage.

**1€ filter** applied independently to `x_mid` and `y_mid` (or directly to `u_x, u_y`), at the actual camera frame rate. Initial parameters: `minCutoff = 1.2 Hz`, `beta = 0.04`, `dCutoff = 1.0 Hz`; tune with fixture recordings. Standard update:

```
dx = (x − x_prev) · freq
edx = lowpass(dx, alpha(dCutoff, dt))
cutoff = minCutoff + beta · |edx|
x_hat = lowpass(x, alpha(cutoff, dt))
alpha(c, dt) = 1 / (1 + 1/(2π · c · dt))
```

Hand velocity `u_hand = (cursorWorld_t − cursorWorld_{t−dt}) / dt`, clamped to ±1000 mm/s and low-passed with `τ = 60 ms`. On the engine side, the cursor is extrapolated/interpolated between 30 Hz snapshots so stirring at 60 fps is smooth.

### 8.4 Gesture classifier (pure geometric, scale- and position-invariant)

Inputs: **world landmarks** in metres for one hand. Translate by subtracting wrist `P0`; scale by palm length `L = ‖P9 − P0‖` (fallback to `L = ‖P5 − P0‖`, clamp `L ≥ 0.03 m`). All thresholds are dimensionless.

For each non-thumb finger with joints `m = MCP, p = PIP, d = DIP, t = TIP`:

```
extension ratio  R_f = ‖t − m‖ / (‖p − m‖ + ‖d − p‖ + ‖t − d‖)
PIP bend angle   α_f = arccos( ((m − p)·(d − p)) / (‖m − p‖·‖d − p‖) )
                 α_f = 180° when straight, small when curled
```

Initial per-finger thresholds with hysteresis (ambiguous zone keeps the previous frame's flag):

| State | Condition |
|---|---|
| Extended | `R_f ≥ 0.85` **and** `α_f ≥ 155°` |
| Curled | `R_f ≤ 0.74` **or** `α_f ≤ 110°` |

Secondary features:

- **Thumb extension (weak evidence only):** thumb tip `#4` distance from index MCP `#5` divided by `L`; above ≈ 0.75 = thumb out, below ≈ 0.45 = thumb tucked. Never required alone to fire a gesture.
- **Openness:** `O = (1/5) Σ_f ‖tip_f − wrist‖ / L` (all five tips). Typical open palm ≈ 1.8–2.0; fist ≈ 1.0–1.3. Use as supporting evidence, thresholds tuned on fixtures.

Classification per frame (index 5–8, middle 9–12, ring 13–16, pinky 17–20):

| Raw gesture | Rule |
|---|---|
| **FIST** | Index, middle, ring, pinky all **curled**; `O ≤ 1.30`; thumb ignored for the core rule (tucked thumb adds confidence) |
| **PALM** | Index, middle, ring, pinky all **extended**; `O ≥ 1.55`; thumb not required (so a relaxed palm still works) |
| **TWO** | Index and middle **extended**, ring and pinky **curled**. Works whether the fingers are spread apart or held together (no fingertip-separation gate) — a relaxed peace sign always stirs |
| **DEVIL** | Index and pinky **raised**, middle and ring **folded** — devil horns. Checked after FIST/PALM so a fist or open palm never misreads as horns |
| **NONE** | Anything else, including ambiguous mixed finger states |

The four rules are mutually exclusive on the index/middle/ring/pinky flags, so evaluation order cannot create conflicts.

**Temporal stabilisation (anti-flicker):**

- Maintain a 5-frame ring buffer of raw labels. A new label becomes stable when it appears in **at least 3 of the last 5** frames. Once a gesture is established it is held through up to two noisy frames (≥2/5 votes); switching to a different gesture needs a clear majority (4/5). Hand loss for >180 ms forces stable NONE.
- The state machine consumes only `stableGesture`, and reacts to **rising edges** for one-shot actions (PALM), not to raw per-frame labels.
- No numeric "confidence" is shown to users; gesture certainty comes from dwell + hysteresis.

**Why orientation matters:** fist, open palm, and two fingers are hand configurations; we do not add fragile palm-facing classification. The design remains robust with the back of the hand visible. (If desired later, the palm normal can modulate the vortex axis; it is not required for v1.)

### 8.5 Fallback input (first-class, not an afterthought)

Virtual input produces the exact same `stableGesture` + cursor stream as the tracker:

- Keyboard: hold `F` → FIST; press `P` → PALM (edge on keydown); hold `T` → TWO while cursor follows pointer movement over the stage; `R` → reset to REST; `Esc` pauses/leaves.
- Touch/pointer: large **Hold to charge** button (`pointerdown` FIST, `pointerup` NONE), **Release** tap (PALM edge), **Stir** press-and-drag over orb (TWO + cursor). Keyboard events are ignored while focus is in a text field or dialog.
- With no camera, the pre-flight secondary CTA enters play directly in fallback mode and shows the three controls plus a "Use camera instead" link.

---

## 9. Interaction state machine and energy model

### 9.1 State variables

- `stableGesture ∈ {NONE, FIST, PALM, TWO, DEVIL}`, `prevGesture`.
- `mode ∈ {REST, CHARGE, FLUID, CHAOS, BURST, SETTLE}`.
- `burstKind ∈ {BLAST, SPREAD}` while in BURST.
- `E ∈ [0,1]` energy, `latched: boolean` (true once `E` reaches 1 and until a blast consumes it).
- `burstTimer`, `cooldown`, `flowBlend ∈ [0,1]` (smoothed flow weight), `chaosBlend ∈ [0,1]` (smoothed chaos weight), `swordBlend ∈ [0,1]` (ball→blade morph during a blast), `zoom ∈ [0.72…1]` (camera zoom), `E_rel` stored blast energy.
- Walls, physics mode, color targets, and ball→blade morph are derived from these flags each fixed step.

### 9.2 Rules (evaluated in this order each step)

1. **Rising edges:** `palmEdge = stableGesture === PALM && prevGesture !== PALM`. Ignore edges while `burstTimer > 0`. Other edges (fist start, two-finger start) are not one-shot rules; they are level-triggered.
2. **Energy while FIST is held (and not latched):** `E ← min(1, E + 0.34·dt)`. Reaching `E = 1` sets `latched = true`. FIST duration 0→100% ≈ **2.94 s**; threshold 0.15 reached in ≈ **0.44 s**.
3. **Energy while not FIST and not latched:** after a 0.35 s grace, `E ← max(0, E − 0.15·dt)`. (The grace lets a slightly jittery fist lose tracking without instantly draining charge.)
4. **Latched:** `E = 1` is held indefinitely, including with no hand in view, until consumed by a blast. FIST or NONE keeps it latched and spinning. TWO is ignored while latched so there is no ambiguity about what the charged sphere is doing.
5. **Palm edge:**
   - If `E ≥ 0.15` → **BLAST**: set `mode = BURST`, `burstKind = BLAST`, `burstTimer = 0.60 s`, `swordTimer = 1.0 s` so every ball morphs into a flying sword for the blast then turns back into a ball; apply a radial impulse strong enough to carry the cloud across the screen, trigger the shockwave and bloom pulse, zoom the camera in then back out; set `E = 0`, `latched = false`. The charge spring is released at once so the swords keep flying instead of being pulled back into the shell.
   - Else (`E < 0.15`) → **SPREAD**; `mode = BURST`, `burstKind = SPREAD`, `burstTimer = 0.45 s`; radial scatter impulse, no flash/ring.
   - The palm must leave PALM (stable NONE/FIST/TWO/DEVIL) before it can fire again. Holding an open palm does nothing further.
6. **Chaos activation:** if `stableGesture === DEVIL` → `mode = CHAOS` (CHAOS outranks a latched charge while the horns are held). `chaosBlend` rises toward 1 with τ = 0.14 s. In CHAOS the home spring softens (`k = 1.0`), every ball chases its own wandering velocity target (260–800 mm/s) so the cloud scatters and roams screen-wide within the world-space bounds, and each ball flashes through vivid cyan → gold → ember colours on its own fast rhythm. Releasing the horns lets `chaosBlend` decay (τ = 0.26 s) and the cloud settles back to the blue shell; any latched charge is preserved and returns when chaos ends.
7. **Fluid activation:** if `stableGesture === TWO` and not latched and no active burst → `mode = FLUID`; `flowBlend` rises toward 1 with time constant 0.12 s. If TWO ends → flow target 0 (decays with τ = 0.35 s) and the engine enters SETTLE/REST as appropriate.
8. **Charging:** if `stableGesture === FIST` and no active burst and not latched → `mode = CHARGE`; if `E = 1`, latch. FIST while latched stays visually CHARGED.
8. **Burst end:** when `burstTimer` reaches 0, set `mode = SETTLE`; home springs ramp back; any held FIST may start charging only after a 0.25 s cooldown. `cooldown` also prevents an accidental palm edge from re-triggering during the same open-hand pose.
9. **Settling → REST:** when no FIST/TWO and maximum displacement from home `< 0.4 mm` and mean relative speed `< 4 mm/s`, set `mode = REST`. REST is also the safe fallback whenever tracking is lost or paused.

### 9.3 Transition table

| From | Input / condition | To | What happens |
|---|---|---|---|
| any except BURST | FIST stable | CHARGE | Charge rises, spin and contraction follow `E` |
| CHARGE | FIST released, no palm | CHARGE → SETTLE/REST | If not latched, `E` holds 0.35 s then drains; springs relax; blue returns |
| CHARGE / CHARGE-at-100% | `E` reaches 1 | CHARGED (latched) | Stays tight, fast and lit until palm; no hand required |
| CHARGE (latched or `E ≥ 0.15`) | PALM rising edge | BURST · BLAST | Full/scaled blast; every ball becomes a flying sword that roams screen-wide, then morphs back into a ball and cools to blue; `E` resets, latch cleared |
| REST / FLUID / SETTLE / CHARGE with `E < 0.15` | PALM rising edge | BURST · SPREAD | Quiet radial scatter, no flash, blue-cyan tint |
| any unlatched, no burst | TWO stable | FLUID | Curl-noise + vortex + drag around cursor; blue-cyan flow colours |
| any unlatched, no burst | DEVIL stable | CHAOS | Home spring softens; every ball chases its own wandering target and flashes through vivid colours while roaming screen-wide |
| FLUID | FIST stable | CHARGE | Flow fades in 0.25 s, charging begins; partial `E` decays as usual |
| FLUID | TWO released / hand lost | SETTLE → REST | Flow decays, home springs return, colours cool |
| CHAOS | DEVIL released | SETTLE → REST | `chaosBlend` decays; the cloud slows and settles back to the blue shell; a latched charge returns |
| BURST | timer ends | SETTLE | `swordBlend` decays to 0 (blades become balls); springs ramp back; ball cloud returns to shell |
| CHARGED | track lost / any non-PALM gesture | CHARGED | Sphere keeps revolving and glowing; only blast consumes it |
| any | Pause / camera off / exit | REST (paused) | Input ignored; flow decays; state safe to resume |

### 9.4 Energy → motion mapping

| Quantity | Formula | At E = 0 | At E = 1 |
|---|---|---|---|
| Orb revolution speed | `f_orb(E) = 0.10 + 2.40·E^1.25` rev/s | 0.10 rev/s (slow idle globe) | **2.50 rev/s** (fast) |
| Shell radius | `R_shell(E) = 54 · (1 − 0.12·E)` mm | 54.0 mm | **47.52 mm** |
| Global excitation tint | `tint = E^1.6` | 0 | 1 (warm white-gold) |
| Ball spin multiplier | `1 + 3.5·E` | 1× | 4.5× |
| HUD | `round(100·E)` % + ring; at latch: "Charged — open your palm" | 0% | 100% |

Orb orientation integrates as a quaternion around an axis tilted ~18° from screen-up so the revolution has depth (not a flat 2D wheel). At 60 fps, 2.5 rev/s is 15°/frame, well below strobing, and the irregular 1000-dot pattern prevents wagon-wheel aliasing.

---

## 10. Physics and fluid simulation

### 10.1 Integrator and loop

- Rendering and physics share one `requestAnimationFrame` callback. Frame `dt = clamp((now − last)/1000, 0, 1/20)`.
- Physics runs at a **fixed step `h = 1/120 s`** through an accumulator; at most 4 substeps per rendered frame; if more time accumulated, drop the remainder (avoids spiral-of-death after a stall).
- Integration: semi-implicit (symplectic) Euler per substep on each ball's local offset: `u += a·h`, then `d += u·h`, with local position recomputed as `x = a + d`. Stable for the stiffest spring (`k = 400 s⁻²`, `ωh = 20/120 = 0.167`).
- Speeds are clamped to `v_max = 900 mm/s`; all positions, velocities, and energies are checked for finiteness in dev builds.
- When the tab is hidden, cancel `rAF`; on return reset `last` time and continue without a giant `dt`.
- Determinism: a seeded PRNG (e.g. mulberry32) initialises random axes/phases so tests and screenshots are reproducible.

### 10.2 Anchor-relative coordinates (the key mathematical choice)

Simulate each ball as an **offset from its lattice anchor** in the orb's own slowly/quickly rotating frame, not as an independent particle chasing a world-space anchor with a spring.

```
orb frame          x_i = a_i + d_i,   a_i(t) = R(t) · s_i,   R(t) = R_shell(E)
world position     p_i = Q(t) · x_i
offset velocity    u_i = ḋ_i
world velocity     v_i = Q · (Ω × x_i + u_i + Ṙ · s_i)
relative velocity  w_i = Q · (u_i + Ω × d_i)       # ball velocity minus its home anchor's velocity
local acceleration of the offset:
d̈_i = −k_home · d_i − c_home · u_i
      + a_burst_i                                  # impulse applied once on a burst edge
      + a_flow_i                                   # curl-noise + vortex + drag (FLUID only)
      + a_rep_i                                    # soft separation (spatial hash)
      + a_bound_i                                  # soft spherical wall
```

- `Q(t)` is the orb orientation quaternion, integrated from angular velocity `Ω = 2π·f_orb(E)·u_orb` around an axis `u_orb` tilted ≈ 18° from screen-up. `R(t) = 54·(1 − 0.12·E)` mm.
- **Why this model:** the anchors' revolution and contraction are applied kinematically, so the shell tracks 2.5 rev/s exactly. A world-space spring would instead have to supply the centripetal acceleration `Ω²R ≈ 11,700 mm/s²` at full charge; with `k = 400 s⁻²` that forces ≈ 29 mm of steady-state lag and the "tight energy ball" would fly apart into a lagging cloud. With offsets, `d = 0` is the exact shell at any spin speed, and springs only handle deviations from home.
- `w_i` is the true velocity relative to the ball's moving home point: if the ball sits on its anchor (`d = u = 0`), `w_i = 0` even while the globe spins at full charge. That makes colour physics exact (see §11).
- Springs, damping, flow, and impulses act on the local offset `d_i`; separation and walls are evaluated on `x_i`; rendering receives `p_i = Q·x_i`. Boundaries are spheres around the orb centre, so they are rotation-invariant and equally simple in local or world space.
- `c_home = 2ζ√k_home`. Post-integration, a light **position-based separation pass** (2 iterations) pushes pairs closer than `d_min = 3.3 mm` apart equally (altering `d_i` by the correction); this guarantees visible gaps during dense flows and blasts even when forces are strong.

### 10.3 Mode constants

| Mode | `k_home` (s⁻²) | `ζ` | `c_home` (s⁻¹) | Notes |
|---|---|---|---|---|
| REST | 36 | 0.90 | 10.8 | Offsets settle in < 1 s; the 0.10 rev/s globe carries the lattice with zero lag |
| CHARGE / CHARGED | 400 | 0.90 | 36.0 | Tight offset spring holds the shell shape; spin and 12% contraction are kinematic (`Q(t)`, `R(E)`), so there is no tracking lag |
| FLUID | 3.0 | 0.60 | 2.08 | Offsets are nearly free and mostly follow the flow field; the globe slows to 0.05 rev/s |
| BURST · BLAST | 0 for 0.55 s, then ease to 36 over 0.35 s | 0.90 | 10.8 | Offsets fly free, soft wall absorbs, then spring gathers the cloud home |
| BURST · SPREAD | 8 for 0.45 s, then ease to 36 over 0.35 s | 0.90 | 10.8 | Modest scatter, quick recovery |

`k_home(t)` is interpolated with smoothstep between modes so there are no force jumps except the intentional burst impulse. During BURST and SETTLE the orb's angular speed eases to the slow idle 0.10 rev/s, keeping the return home calm.

### 10.4 Burst impulses

On a BURST edge, in the orb's local frame, with `ρ_i = normalize(x_i)` (world direction `Q·ρ_i`; fallback `s_i` if near zero) and `n_orb` the local spin-axis vector:

- **BLAST:** `u_i += ρ_i · (180 + 520 · E_rel^1.2) · (0.78 + 0.22·ξ_i)` mm/s, plus tangential `+ 70 · E_rel · (n_orb × ρ_i)` mm/s so the burst keeps some rotational swirl. At `E_rel = 1`, centre speed ≈ 700 mm/s; at threshold `E_rel = 0.15`, ≈ 233 mm/s. Store `E_rel` for colour/emission decay; reset `E = 0`.
- **SPREAD:** `u_i += ρ_i · (130 + 70·ξ_i)` mm/s. No shockwave, no flash; excitation rises only from the modest velocities (blue → cyan), then cools.
- `ξ_i ∈ [0,1)` is a deterministic low-discrepancy sequence (e.g. van der Corput / golden ratio) so the burst shell is almost even, never lumpy from random clustering.
- Blast energy is also a cheap visual bloom pulse (strength × (1 + 0.45·E_rel·(1 − progress)²) and a camera-facing shockwave ring generated in world space at the orb centre.
- Blast and spread do not depend on keyboard/cursor after the trigger: the flight is pure physics, and the spring returns the offsets `d_i → 0` so the shell reforms at the current (slowly rotating) orientation.

### 10.5 Fluid field (FLUID mode, `flowBlend → 1`)

The goal is the *look and coherence* of fluid, not a Navier–Stokes solve. With 1000 balls, swirl + drag + divergence-free noise is convincing and costs well under a millisecond. All quantities below are transformed into the orb's local frame so the field, offsets, and bounds share one coordinate system:

```
c_loc      = Q⁻¹ · (c_world − c_orb)                  # stir cursor in local frame
u_hand_loc = Q⁻¹ · u_hand_world − Ω × c_loc            # cursor velocity in local frame
n_loc      = Q⁻¹ · e_z                                 # camera forward axis in local frame
r          = x_i − c_loc
r_xy       = ‖ r − (r·n_loc)n_loc ‖                    # radial distance across the swirl axis
σ = 34 mm                                              # influence radius
g = exp(−( r_xy² + (r·n_loc)²/1.6² ) / (2σ²))

w_loc_i = u_i + Ω × d_i                                # ball velocity relative to home, local frame
t̂       = normalize(n_loc × r)                         # tangential direction around the swirl axis
v_swirl = 260 mm/s · t̂ · r_xy / (r_xy + 12 mm)        # FLOW_SWIRL, FLOW_LAMBDA
v_hand  = 0.90 · u_hand_loc                            # FLOW_HAND_GAIN
v_curl  = 95 mm/s · ( ∂n/∂y , −∂n/∂x )                 # FLOW_CURL, divergence-free stream-function noise in local XY
v_target = g · (v_swirl + v_hand + v_curl)

a_flow_i = flowBlend · 9.0 · g · (v_target − w_loc_i)  # FLOW_DRAG, added to d̈_i
```

- `n(x, y)` is smooth 2D value noise at local `(x_i.x/ℓ, x_i.y/ℓ)` with `ℓ = 42 mm` (`FLOW_NOISE_LEN`), fixed seed; derivatives are central differences with ε = 0.04 noise units (≈ 1.7 mm). It is windowed by `g` so distant balls are not stirred by nothing. Balls themselves move through the static local field, so filaments swirl and shear as the sphere turns.
- The globe rotates only `ORBIT_FLUID` (0.05 rev/s) during FLUID, so the local XY noise plane is effectively screen-facing while the field is active.
- Swirl gives the coherent vortex around the fingers (falling to zero at the axis via `r_xy/(r_xy+λ)`); `v_hand` literally carries balls with the moving hand; curl noise breaks symmetry into curling filaments. Because `curl(n)` is divergence-free, particles do not artificially clump or thin out; soft repulsion handles residual crowding. Per-ball speed is capped at `V_MAX = 900 mm/s` after integration.
- **Flow blend:** `flowBlend` eases in with τ = 0.12 s when FLUID starts and decays with τ = 0.35 s after release; the mode returns to SETTLE (`k_home = 36`) once the blend is below 0.02, so offsets return home in roughly 1 s.
- **Excitation dead-zone:** `w_loc` speed (relative home velocity in the local frame) feeds the colour excitation only above 8 mm/s, with `SPEED_FOR_FULL = 320 mm/s` and separate rise/fall constants (`TAU_RISE = 0.1 s`, `TAU_FALL = 0.45 s`). The dead-zone stops tiny settling drift from keeping balls tinted, so colour returns fully to blue once motion stops.
- **Cost:** inactive outside FLUID; while active only balls with `g > 0.02` need noise samples (often 200–500 balls). No fluid grid, no neighbour pressure solve.

### 10.6 Separation grid, bounds, sanity

- **Spatial hash:** built on local positions `x_i`; cell size 4.0 mm; rebuilt each substep using flat typed arrays (e.g. counting sort into cell buckets). Only check the 27 neighbouring cells. For pairs with centre distance `d_ij < 3.6 mm`: soft repulsion acceleration `a_rep = k_rep · (3.6 − d_ij) · (x_i − x_j)/d_ij`, `k_rep ≈ 60 s⁻²`; then the PBD pass enforces centre distance ≥ 3.3 mm for 2 iterations. At rest (minimum centre distance 5.28 mm) no pair triggers this work.
- **Soft wall:** with `r_i = x_i` and `r = ‖x_i‖ > R_bound`: `a_bound = −k_wall·(r − R_bound)·x̂_i − c_wall·(u_i·x̂_i)·x̂_i` with `k_wall = 80 s⁻²`, `c_wall = 14 s⁻¹`. Balls lose outward energy at the wall and return gently.
- **Invariants checked in tests:** finite offsets/positions; speed cap respected; ball radius constant; energy in `[0,1]`; latched only at `E = 1`; `‖x_i‖ ≤ R_bound + 2 mm` after settle; rest gaps match the lattice table; 1000 instances always.

---

## 11. Colour: movement changes it, stillness returns it to blue

### 11.1 What counts as "moving"

The globe always slowly revolves at rest, so using absolute speed would tint idle balls. Instead each ball's **excitation** comes from its velocity relative to its own moving home anchor. With the anchor-relative model of §10.2, that relative velocity is zero exactly when a ball sits on its anchor:

```
w_i = Q · (u_i + Ω × d_i)                     (world mm/s; zero when d = u = 0)
speedTerm_i = clamp(‖w_i‖ / 320, 0, 1)^0.55
chargeTerm_i = E^1.6 · (0.80 + 0.15 · sin(3·phase_i))
target_i = clamp(speedTerm_i + chargeTerm_i, 0, 1)
```

- During gentle idle orbit `d = u = 0`, so `w_i = 0`, `E = 0` → `target = 0` → **blue**.
- During flow and scatter, `w_i` is large → `target ≈ 0.4–0.8` → azure, cyan, aqua, occasionally gold at sharp fillets.
- During charge, `chargeTerm` pushes the whole orb toward gold and warm white independently of small tracking errors.
- During a blast, stored `E_rel` adds a warm tint (`0.55·E_rel` decaying with τ = 0.35 s) on top of high speeds, so the burst blooms gold-white before falling back through cyan to blue.

### 11.2 Temporal smoothing and return to blue

```
τ_rise = 0.10 s,  τ_fall = 0.45 s
k = 1 − exp(−dt / (target_i > e_i ? τ_rise : τ_fall))
e_i ← e_i + (target_i − e_i) · k
colour_i = LUT_OKLab[ e_i ]      (linear RGB)
```

Rising quickly (0.1 s) makes colour feel tied to motion; falling slowly (0.45 s) gives a liquid cool-down. When motion stops, `target = 0`, so `e_i(t) = e_i0 · exp(−t / 0.45)`. After 2.5 s every ball is below `e = 0.02`; the LUT's first stop is the exact idle blue, so the difference is visually and numerically negligible. No discrete hue switch, no per-frame random hue flicker. Neighbouring balls share similar flow velocity, so their colours form smooth regions that trail and blend naturally.

### 11.3 Palette lookup table

- Define the seven stops in sRGB: `#1F5BFF, #1487FF, #18C9FF, #5DF2E3, #FFD166, #FFB347, #FFF6E0` at `e = 0.00, 0.20, 0.40, 0.58, 0.75, 0.90, 1.00`.
- At startup, convert each stop sRGB → linear sRGB → OKLab, interpolate piecewise-linearly in OKLab across 256 samples, convert back to linear sRGB (clamp to `[0,1]`), store in `Float32Array(768)`.
- Per ball per frame: `x = e_i · 255`, linear interpolation between LUT entries → 3 floats written to `aColor`. 1000 lookups is trivial.
- `aEnergy = e_i` also drives emissive strength, rim light, trail opacity, and halo intensity so colour, light, and motion stay one coherent system.
- **Accessibility:** colour is never the only signal — energy has a numeric percent and ring fill, state changes have text prompts, and blast/spread are visually distinct by motion as well as hue. No strobing: max one flash per blast, no rapid full-screen luminance swings; reduced-motion mode lowers bloom and caps rotation.

---

## 12. Performance budgets

These are engineering budgets to verify on real devices, not measured claims.

| Area | Budget / target |
|---|---|
| Landing first paint | Text + CSS render before WebGL JS finishes; orb host shows a styled fallback until the engine fades in; LCP element is the H1 |
| Landing JS (gzip) | ≤ 350 KB excluding lazy tracker chunk; Three.js split into its own cacheable chunk; tracker code/WASM/model never requested on landing |
| Tracker assets | Loaded only on **Turn on camera**: model ≈ 7.8 MB, WASM ≈ 15 MB uncompressed (host with gzip/brotli + immutable cache); show progress; model + worker init overlapped with permission prompt |
| Frame rate | Target 60 fps desktop; ≥ 30 fps on mid-range phones; adaptive quality kicks in above 22 ms / 30 ms rolling averages |
| Main-thread frame cost | Engine JS (physics + colour + matrices) ≤ 3 ms average; inference off-thread; no long tasks > 50 ms during play |
| GPU work | One instanced draw for 1000 balls (~0.2–0.4 M triangles), 1 trails draw, 1 ring draw, 1 halo draw, bloom at ≤ 1× resolution (preferably half-res on mobile); single main WebGL context (+1 tracker worker context) |
| Gesture latency | Camera frame → stable gesture → visual response < 150 ms typical at 30 fps (≈33 ms frame + ≈133 ms dwell + ≤2 frames rendering); measured with a timestamped debug overlay |
| Camera processing | Inference ≤ 30 fps, latest-frame-wins; drop stale frames; CPU tracking only as fallback |
| HUD updates | Telemetry ≤ 10 Hz; zero React renders per animation frame; energy ring animates with CSS transitions |
| Memory / lifecycle | No growth after 10 enter/leave cycles; all GPU resources, workers, streams, listeners disposed |
| Layout stability | No CLS from canvas or fonts; fixed-size canvas host; `font-display: swap` with metric-compatible fallbacks or preloaded subset |

---

## 13. Accessibility, privacy, and QA

### 13.1 Accessibility & inclusive design

- **Camera is optional.** All three gestures and modes are reachable with mouse, touch, and keyboard. The pre-flight gate always offers "Play without camera".
- **Keyboard:** skip link, visible focus rings, logical tab order, no keyboard traps, `Esc` closes dialogs/exits play; keyboard fallback (`F`, `P`, `T`, `R`) documented in a help dialog and surfaced in the controls.
- **Touch targets:** ≥ 44×44 CSS px with ≥ 8 px spacing; controls never overlap the orb or sit under the mobile browser bar.
- **Screen readers:** one H1, sequential headings, buttons named by verb + object, canvas has `role="img"` with a concise description updated only on stable state; `aria-live="polite"` announces discrete state changes and energy milestones (25/50/75/100%) at most a few times per action, never every frame.
- **Not colour-only:** numeric energy percent, ring fill, text prompts, and distinct burst motion. Text contrast ≥ 4.5:1 on black; large serif display text ≥ 3:1.
- **Reduced motion:** `prefers-reduced-motion: reduce` removes the hero entrance, idles the orb with a very slow drift (or static frame), disables bloom/trails/halo pulsing and the blast zoom, and caps charge spin at 0.5 rev/s with a clear prompt instead. A persistent `Pause motion` button exists on both landing and play.
- **Photosensitivity:** no strobing, no repeated full-screen flashes; blast has one modest bloom pulse and ring.
- **Copy:** plain language, no jargon on landing; errors say what happened and what to do next.
- **Mobile:** safe-area insets, `100svh` for hero and play shell, responsive anchor measurement.

### 13.2 Privacy & security

- Camera requested only after clicking **Turn on camera**; browser permission prompt is never bypassed. No audio stream requested.
- All inference happens in the visitor's browser. Video frames are transferred as `ImageBitmap` to the app's own worker, never drawn to a visible canvas by default, never stored, never sent over the network. There is no analytics or error-reporting payload containing landmarks or images.
- Privacy wording appears on the pre-flight gate and in the footer. Optional camera preview is off by default and clearly labelled.
- HTTPS-only deployment; CSP restricting scripts/workers/WASM to self; `Permissions-Policy: camera=(self)`; `Referrer-Policy: strict-origin-when-cross-origin`; no third-party embeds or fonts.
- Self-hosted model/WASM/fonts with pinned versions and checksums; third-party notices for MediaPipe (Apache-2.0), Three.js (MIT), React (MIT), fonts (OFL), and the model bundle's own license.

### 13.3 Test plan

**Unit / property tests (Vitest)**

- `fibonacci.test.ts`: 1000 unique sites on unit sphere, norm ≈ 1, nearest-neighbour stats match reference table; `R0=54` minimum centre distance ≥ 5.27 mm and min gap ≥ 2.27 mm; contracted radius `E=1` leaves min gap ≥ 1.6 mm.
- `color.test.ts`: LUT start equals idle blue; monotonic `e` path; return-to-blue after 2.5 s idle within ΔE_OK < 2; LUT stays in gamut; deterministic values.
- `classifier.test.ts`: table-driven per-frame cases for fist, palm, two fingers, open-hand-with-thumb-tucked, two fingers pressed together (must be NONE), mixed finger states (NONE); dwell logic (4/5), hand-loss timeout, hysteresis retains previous flag in ambiguous zone; synthetic edge cases (zero palm length, mirrored image does not alter labels because frame stays unmirrored).
- `stateMachine.test.ts`: energy rate/time (0→1 in 2.94 s); latch at 1; palm edge only once while held; `E=0.149` palm → SPREAD; `E=0.151` → BLAST; latched + TWO ignored; track loss at 100% stays CHARGED; burst cooldown; reset.
- `physics.test.ts`: seeded simulation runs 60 s under random scripted inputs; finite values; speed cap; bound respected; radius constant; settled gaps; 1000 count invariant; no NaN through FIST→PALM→TWO→PALM sequences.

**Real-hand fixtures (local, consented, never uploaded)**

- A debug page (`?debug=record`) records landmark snapshots with consent to a local JSON download: fist, open palm, two fingers, transitions, hand loss, and jitter for several people/lighting conditions. Fixtures run through the classifier in CI. Release target: after dwell, ≥ 95% stable-label accuracy on the curated set, zero false blast edges from non-palm gestures, p95 time-to-stable ≤ 5 camera frames. If targets are missed, tune thresholds on the fixture set rather than guessing.

**End-to-end (Playwright)**

- Landing loads at 1440×900, 1024×768, 768×1024, 390×844, 320×568: no horizontal overflow, H1 + creator + recipient visible, canvas non-empty, CTA reachable, pause works.
- Play via landmark-injection hook (test build only): drive scripted landmark frames through the same message protocol as the worker; assert HUD percentages, prompt text, state classes, that the engine receives the right modes, and take screenshots of rest, charging, charged, fluid, blast, spread, settling.
- Fallback mode: keyboard and touch buttons drive all states; camera permission-denied route shows error copy and fallback CTA; insecure-context/unsupported tracker path handled.
- Pause: engine loop stops, camera forwarding stops, resume continues; `Escape` and leave return to landing; camera tracks stopped (mock stream tracks verify `stop()` called).
- Reduced motion: `emulateMedia({ reducedMotion: 'reduce' })` — no entrance animations, low motion, pause available.
- WebGL unavailable: landing still renders complete content with fallback visual and no errors.

**Manual device matrix / QA**

- Chrome desktop (Windows/macOS/Linux), Edge, Firefox desktop, Safari macOS, Safari iOS, Chrome Android. At minimum one real iPhone and one mid-range Android.
- Webcam at 40–90 cm, dim room, backlight, bright window, darker and lighter skin tones, sleeves/bracelets, left and right hands, back of hand visible. Record issues by gesture.
- Performance traces on desktop and a mid-range phone; verify adaptive quality switches; check thermals/battery over a 5-minute session.
- Final human playtest: Anna and Francis (or someone unfamiliar) can complete charge → blast and stir without instruction beyond the on-screen prompts.

### 13.4 Definition of done (release gate)

The build is ready to gift only when every line below is true on the production HTTPS URL:

- [ ] Landing at `/` shows **Wanguu's Ball**, **Created by Anna Paulo Massawe**, and **A Christmas present for Francis Masanja Manane** without scrolling; spelling matches the brief exactly.
- [ ] The landing hero contains the live orb on desktop and mobile, enters cleanly, has a working `Pause motion` control, and still looks complete while the 3D chunk is loading or if WebGL is unavailable.
- [ ] `/play` asks for the camera only after **Turn on camera**; denial, missing camera, busy camera, tracker failure, and insecure-context cases each show useful copy and a working fallback path.
- [ ] Always exactly 1000 balls; radius never exceeds 1.5 mm model units (5.669 CSS px at full scale); idle minimum gap ≥ 2.28 mm; full-charge minimum gap ≥ 1.6 mm.
- [ ] Idle: all balls are cobalt blue, the globe slowly revolves, and each ball's own-axis spin is visible.
- [ ] FIST: stable recognition, charge 0→100% in ≈ 2.9 s, speed reaches 2.5 rev/s, shell contracts 12%, HUD reads 100%, and the charge latches at 100%.
- [ ] PALM edge with charge: one blast, strength scales with energy, shockwave and zoom-out play, energy resets, the cloud returns to the shell within 2.5 s. PALM edge without charge: quiet scatter with no flash, returning within ~1.5–2 s. Holding a palm never repeats either action.
- [ ] TWO: balls follow the fingertip midpoint in a coherent swirl/drag flow, colour flows blue → cyan/aqua, and 2.5 s after release every ball is back at idle blue.
- [ ] Keyboard, pointer, and touch fallback controls drive every gesture and state without a camera.
- [ ] One main WebGL context + worker tracker; 60 fps target on desktop, ≥ 30 fps on a mid-range phone; no React re-render per frame; no memory growth after repeated enter/leave.
- [ ] Camera tracks stop on leave/pause/pagehide; no recording/upload path exists; privacy copy and third-party notices are present; CSP/security headers configured.
- [ ] Accessibility pass: keyboard reachable, visible focus, ≥ 44 px touch targets, reduced-motion mode, no colour-only information, screen-reader announcements for stable state changes.
- [ ] Unit, property, classifier-fixture, E2E, and visual checks pass; real webcam test on laptop + phone completed; OG image/title/description verified in a link preview.

---

## 14. Build sequence

Estimates are focused engineer-days. Do the risky spikes first; do not polish the landing page before the hand pipeline is proven.

| Phase | Work | Exit criteria | Est. |
|---|---|---|---|
| **0 · Spikes** | (a) Tracker in Worker + self-hosted WASM/model, GPU/CPU fallback, frame forwarding; (b) 1000-instance shader sphere with ortho camera and bloom. | On two browsers, a real webcam drives landmarks at ≥ 24 fps without dropping render below 50 fps; 1000 spheres render at target with idle blue + visibility of self-spin | 1.5–2 d |
| **1 · Foundations** | Vite + React + TS strict, tokens/fonts, view routing (`/`, `/play`), single canvas host, anchor measurement, landing static layout, engine skeleton. | Landing pixel layout at all breakpoints, one context, no console errors, clean dispose | 2 d |
| **2 · Orb engine** | Fibonacci layout, physics integrator, home springs, bounds, instanced shader, OKLab LUT, own-spin pattern, idle orbit, halo, bloom, quality controller, fallback visual. | Idle scene matches visual spec; unit invariants pass; 60 fps on desktop test machine; resize works | 2.5–3 d |
| **3 · Hand input** | Camera lifecycle + pre-flight + errors, worker tracker, 1€ filter, classifier, dwell/hysteresis, cursor mapping, debug recorder + fixtures, virtual input. | Single-hand gestures classify reliably across fixtures; camera denial falls back cleanly; no worker/stream leaks | 3–4 d |
| **4 · Interaction** | Energy model + latch, state machine, charge spin/contraction/glow, blast/spread impulses, shockwave, zoom, trails, fluid field, color excitation and return-to-blue, HUD/prompt wiring. | All transitions in §9.3 verified in E2E + real hand; blast/spread/fluid feel right; blue returns < 2.5 s; HUD matches | 3–4 d |
| **5 · Landing & gift polish** | Hero copy/layout, live-orb anchor integration, gesture guide diagrams, dedication, footer, reveal/pause/reduced motion, OG image, favicon, metadata, notices. | Landing passes content/visual checks; name/creator/recipient exact; accessible & responsive at 320–1440 | 1.5–2 d |
| **6 · Hardening & ship** | Device matrix, perf traces/tuning, a11y audit, privacy/CSP headers, deploy on HTTPS, real-user test, final fixes. | All Definition-of-Done items pass; production URL tested on phone + laptop; rollback preview saved | 3–4 d |
| **Total** | | | **~14–19 focused days** |

### If the gift must be ready for Christmas 2026 (8 calendar days from this plan)

Use the same order but cut scope to a **Christmas MVP** in ~5 build days + 1 buffer day:

- **Day 1:** Phase 0 spikes + project scaffold + landing layout.
- **Day 2:** Orb engine idle scene + landing hero polish.
- **Day 3:** Camera gate + tracker + classifier + state machine with virtual-input parity.
- **Day 4:** Charge / blast / spread / fluid + colour return + HUD.
- **Day 5:** Mobile fit, fallback controls, reduced motion, error states, OG image, deploy.
- **Day 6 (Dec 24):** real-device test with the recipients, final fixes, freeze.
- **Deferred if needed:** trails / shockwave extras, full fixture suite, debug recorder, CPU main-thread fallback if Worker CPU fallback already works, extra browser matrix. Do **not** defer: camera privacy gate, fallback controls, blue-return, reduced motion, exact names, HTTPS.

---

## 15. Risks and mitigations

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| Worker + MediaPipe + Vite WASM path breaks on some browser | Medium / High | Spike first; self-host files; fallback ladder (Worker GPU → Worker CPU → main thread); log backend; test iOS Safari specifically |
| Gesture misclassification or flicker in real rooms | Medium / High | Dwell + hysteresis + edge latching; fixture-driven tuning; never fire blast on an ambiguous frame; camera framing hints; fallback controls always visible |
| Tracking feels laggy | Medium / Medium | 30 fps inference, latest-frame-wins, 1€ filter, cursor extrapolation, target < 150 ms gesture latency, telemetry instrumentation |
| Phone GPU can't hold 30 fps with bloom | Medium / Medium | DPR cap, adaptive quality, half-res/no bloom fallback, simple 200–400 tri spheres, no shadows |
| Blast throws balls off screen or they clump through each other | Medium / Medium | Burst zoom-out + soft bounds; speed cap; separation grid + PBD pass; deterministic tests |
| Charge spin looks like a blur or strobes | Low / Medium | Irregular dot pattern, max 2.5 rev/s (15°/frame at 60 fps), cap spin in reduced motion; no extra flashes |
| 15 MB WASM + 7.8 MB model slow on mobile data | Medium / Medium | Only load on camera click; compress + immutable cache; overlap with permission prompt; progress UI; fallback mode works without downloads |
| iOS Safari camera/memory quirks | Medium / High | User-gesture request, muted/playsinline hidden video, stop tracks on pagehide, lazy tracker load, test real device early |
| WebGL context lost / unsupported | Low / Medium | Context-loss handlers + rebuild; static CSS fallback orb; landing still complete without WebGL |
| Camera permission denied | Medium / Low | Clear copy + one-click fallback play; no dead ends |
| Physical "1.5 mm" mismatch on different monitors | Certain / Low | Model radius is strictly 1.5 units; CSS-mm px cap documented; never enlarge on screen; optional scale note in docs |
| Copy or names wrong (creator / recipient) | Low / High emotional impact | Copy deck check + E2E assertion for "Anna Paulo Massawe", "Francis Masanja Manane", "Wanguu's Ball"; ask recipients to read it once before sharing link |
| Privacy concern from visitors | Medium / Medium | Prominent local-only copy, preview off by default, no analytics/recording, stop tracks on exit, CSP; no camera needed to enjoy |
| Scope creep (sound, multiplayer, more gestures) | Medium / Medium | Non-goals list in §2; ship Christmas MVP first; extras only after core is stable |

---

## 16. Decisions to confirm before coding

The plan proceeds with the following defaults; flag any you want changed and the plan will be adjusted before implementation:

1. **Shape interpretation:** a hollow 108 mm globe of 1000 1.5 mm balls (a volumetric packed ball of 1.5 mm balls would be only ~35 mm across and have no visible gaps). Fibonacci shell gives guaranteed gaps of 2.28 mm at rest.
2. **"Two fingers":** index + middle raised and slightly spread (V / peace sign), ring and little finger folded. Thumb is ignored.
3. **"Fist bump":** holding a fist is the charge action. At 100% the charge **latches** — you can lower your hand and the golden sphere keeps revolving until you open your palm to blast. If you open your palm before 100% but after 15%, it blasts at partial power; below 15% it only scatters.
4. **Scope:** single hand, no sound, no accounts; landing page at `/`, experience at `/play` with camera optional and keyboard/touch fallback always available.
5. **Year in copy:** the draft says "A Christmas present" without a year, so it never looks out of date; add "Christmas 2026" if you want it printed.
6. **Palette:** no violet/lavender anywhere; blue → cyan → aqua → gold → warm white. Say if you want a different motion palette.

---

## 17. Sources consulted

1. Google AI Edge — Hand Landmarker, Web guide (API, outputs, options, model details, Pixel 6 benchmark): https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js
2. `@mediapipe/tasks-vision@1.4.0` — package type definitions inspected from npm (`HandLandmarkerResult`, `HandLandmarkerOptions`, `ImageSource`).
3. Litert Community — MediaPipe HandLandmarker Full model card (bundle ≈ 7.8 MB, FP16): https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full
4. Three.js — InstancedMesh documentation: https://threejs.org/docs/pages/InstancedMesh.html
5. web.dev — "WebGPU is now supported in major browsers" (25 Nov 2025): https://web.dev/blog/webgpu-supported-major-browsers
6. MDN — `MediaDevices.getUserMedia()` (secure context, permissions, errors): https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia
7. Robert Bridson, Jim Hourihan, Marcus Nordenstam — *Curl-noise for procedural fluid flow*, ACM TOG 26(3), SIGGRAPH 2007: https://cs.ubc.ca/~rbridson/docs/bridson-siggraph2007-curlnoise.pdf
8. Géry Casiez, Nicolas Roussel, Daniel Vogel — *1€ Filter: A Simple Speed-based Low-pass Filter for Noisy Input in Interactive Systems*, CHI 2012: https://gery.casiez.net/1euro
9. Björn Ottosson — *A perceptual color space for image processing* (OKLab): https://bottosson.github.io/posts/oklab/
10. MDN — `<color-interpolation-method>` / OKLab interpolation: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/color-interpolation-method
11. W3C CSS Values and Units Level 4 — absolute lengths (1 in = 96 px = 25.4 mm): https://www.w3.org/TR/css-values-4/#absolute-lengths
12. npm registry version checks performed 17 Dec 2026 for React, Three.js, Vite, TypeScript, `@mediapipe/tasks-vision`, Zustand, Vitest, and Playwright.

---

*End of plan. No application code has been written yet; next step after confirmation is Phase 0 spikes and scaffold.*

