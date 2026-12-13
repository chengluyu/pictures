# Pictures — Drawing Dynamic Visualizations

> *“What if there was a fourth option? What if there was a way of creating pictures through direct manipulation, but pictures that were dynamic?”*  
> — **Bret Victor**, [*Drawing Dynamic Visualizations*](https://vimeo.com/66085662) (Stanford HCI Seminar, February 1, 2013)

An interactive, 100% client-side **web recreation and retro tribute** to Bret Victor's legendary **Pictures** prototype from his 2013 talk [*Drawing Dynamic Visualizations*](https://vimeo.com/66085662).

Built with React, TypeScript, and HTML5 Canvas — combining a **declarative spreadsheet** with a **direct-manipulation vector drawing tool**, semantic snapping, live loops and conditionals, composable pictures, a **60 FPS Demonstrator Cursor Replay**, and **10 full Vega-Lite Gallery examples** drawn entirely from dynamic geometric primitives.

![Pictures — Sine Wave of Parametric Stars](docs/screenshots/hero-sine-wave.png)

---

## Why This Exists

The first time many of us watched Bret Victor silently draw a parametric pink star and stamp it along a rotating sine wave in the opening two minutes of *Drawing Dynamic Visualizations*, it permanently changed how we thought about tools for thought.

In the talk, Bret argued that scientists and creators shouldn't have to choose between:
1. **Chart templates** (rigid Mad Libs),
2. **Static drawing tools** (expressive, but thrown away when data changes), or
3. **Coding** (*"blindly manipulating symbols"*).

He promised a fourth option: **draw directly on the canvas, parameterize your steps with data, and let snapping capture geometric intent**. This repository brings that 2013 demo back to life directly in the browser — so anyone can scrub the numbers, inspect every step, watch the cursor replay every gesture, and invent their own dynamic pictures from scratch.

---

## Key Features

### 1. Declarative Data Spreadsheet (`Data`)
- **Scalars & Formulas**: Define constants, colors, or live formulas with natural multi-word names (`panels`, `kW / panel`, `power in kW = panels * kW / panel`), evaluated automatically in topological dependency order.
- **Arrays & Reductions**: Enter or paste CSV/TSV datasets, create element-wise formula rows (`fx`), and drag built-in reductions (`min`, `avg`, `max`, `sum of`, `# of`, `all`) from the `▾` popover straight into any step or property.
- **Direct Number Scrubbing**: Drag horizontally on any numeric parameter, array cell, or step value to scrub smoothly in real time (`Shift` for coarse, `Alt` for fine).

### 2. Procedural Direct-Manipulation Drawing (`Steps` + Canvas)
- **Every Action Records a Step**: Draw `line`, `path` (lines & circular arcs), `rect`, `circle`, `text`, `magnet`, or embed another `picture`; adjust with `move`, `scale`, `rotate`, and `duplicate`.
- **Semantic Snapping**: Yellow snap dots lock onto anchors (`canvas's center`, `rect's bottom-right`, `40.9% along line`, axis projections, and **`previous`-iteration anchors** inside loops). When the data changes, every snapped relationship updates automatically.
- **Loops, Conditionals, Guides & Clips**: Wrap selected steps in `Repeat from 1 to ...` (`l`) or `If ...` (`i`), mark construction scaffolding as cyan `guide`s (`g`) hidden in the final picture, or apply `clip` masks (`k`).
- **Live Execution Trace Navigation**: Step backward and forward through the dynamic execution trace with `↑` / `↓`, or jump across loop iterations with `←` / `→` while staying on the same step.
- **Composable Pictures & Overrides**: Embed any Picture inside another Picture (`p`), then double-click it to open the floating **Data & Measurements** inspector (with an HSV+Alpha color picker) and override any scalar, color, or array parameter on that instance.

### 3. Demonstrator Cursor & Gesture Replay (`▶ Replay`)
Click **`▶ Replay`** on **any** picture — built-in or drawn by you — to watch how it was constructed as a live choreographed demo:
- **Full-Workspace Replay Overlay**: Shields everything below the top navigation bar while hosting a frosted playback dock (**Play/Pause** `Space`, **Restart**, marker timeline scrubber, **`0.5× / 1× / 2× / 4×`** speed, **Exit** `Esc`).
- **Human Minimum-Jerk Cursor Motion**: Smoothly glides across panels using quintic minimum-jerk Bézier arcs to click tools on the right palette (`line`, `scale`, `rotate`, `loop`), drag live rubber-band geometry and transforms on the canvas, rapidly cascade loop iterations `2 → N`, and physically scrub parameters left and right (`↔`) in the left **Data** panel.

![Demonstrator Cursor Replay in action](docs/screenshots/replay-demo.png)

---

## Built-in Workspaces (Talk Demos + 10 Vega-Lite Examples)

Switch workspaces anytime from the top-right titlebar (`1` `2` `3` `4` `5` `VL 1–5` `VL 6–10`):

| Tab | Workspace | Pictures Included |
| :--- | :--- | :--- |
| **`1`** | **The Opening Interlude** | `star` (parametric `points` & `cut`) · `sine wave` (50 embedded `star` instances driven by `rate`) |
| **`2`** | **Solar Power Bar Charts** | `bar chart` (San Francisco solar kWh/MWh formulas) · `comparison` (paired embedded `bar chart` instances with overridden color & data) |
| **`3`** | **Custom Scientific Viz** | `experiment` (scatter + previous-iteration links + horizontal spreads + translucent coverage bands + marginals) |
| **`4`** | **Talk Charts Gallery** | `line chart` · `pie chart` (dynamic `hsla` wedges) · `donut chart` (`hole` parameter) · `grid` |
| **`5`** | **Blank Canvas** | Clean sandbox ready to draw from scratch |
| **`VL 1–5`** | **Vega-Lite Gallery (1–5)** | `negative bars` · `threshold bars` · `stacked bar` · `bubble plot` · `connected scatter` |
| **`VL 6–10`** | **Vega-Lite Gallery (6–10)** | `slope graph` · `candlestick` · `ranged dot plot` · `radial plot` · `waterfall` |

![Vega-Lite Gallery — Waterfall Chart built purely with dynamic geometry](docs/screenshots/vega-lite-waterfall.png)

### Highlights from the 10 Vega-Lite Gallery Showcases
Every single chart in `VL 1–5` and `VL 6–10` is constructed **100% natively inside Pictures** (no bespoke chart code):
- **`threshold bars`**: Scrub `threshold` to slide the crimson reference line and flip bars between steel blue and alert crimson live.
- **`stacked bar`**: Uses declarative cumulative formulas (`sun and fog = sun + fog`, `total = sun + fog + rain`) over Seattle weather days.
- **`radial plot`**: Polar rotation + square-root area-proportional circular arc petals around a scrubbable `inner hole`.
- **`waterfall`**: Replaces Vega-Lite's `window` transforms with **pure geometric accumulation** — a persistent `level` guide shifts vertically by `-delta` each iteration while bridging adjacent bars with live connectors.

---

## Keyboard Shortcuts

| Group | Shortcuts |
| :--- | :--- |
| **Draw** | `x` Line · `a` Path · `r` Rect · `c` Circle · `t` Text · `u` Magnet · `p` Picture |
| **Adjust** | `v` Move · `s` Scale · `e` Rotate · `d` Duplicate |
| **Flow** | `l` Wrap in Loop · `i` Wrap in If |
| **Modifiers** | `g` Toggle Guide · `k` Toggle Clip · Hold `Shift` Axis/Constrain · Hold `Alt` Center mode |
| **Navigation** | `↑` / `↓` Step execution trace · `←` / `→` Jump loop iteration · `Cmd/Ctrl + Z` Undo · `Space` Replay Play/Pause · `Esc` Exit tool/Replay |

---

## Getting Started

```bash
# 1. Install dependencies
npm install

# 2. Start the development server
npm run dev

# 3. Run unit tests (expression engine, geometry, evaluator, replay & all 10 Vega-Lite charts)
npm test

# 4. Build for production
npm run build
```

Then open [http://localhost:5173/](http://localhost:5173/) in your browser. Workspaces persist automatically in `localStorage`, and you can **Export** / **Import** any workspace as JSON or **Reset** back to the built-in presets from the top titlebar.

---

## Architecture

```text
src/
├── engine/                  # Pure, zero-DOM TypeScript core
│   ├── types.ts             # Project, Picture, Step, PointRef, Shape & StepGesture types
│   ├── colors.ts            # rgba(0..1) / hsla / hex / HSVA conversion utilities
│   ├── expr.ts              # Pill-aware tokenizer & evaluator (multi-word vars, reductions, if/choose)
│   ├── data.ts              # Topological declarative spreadsheet evaluator (scalars + formula arrays)
│   ├── geometry.ts          # Shape transforms, anchors, hit-testing & geometric measurements
│   ├── snapping.ts          # Semantic anchor, along-line, projected & previous-iteration snapping
│   ├── evaluator.ts         # Procedural step runner with execution trace & gesture capture
│   ├── describe.ts          # Plain-English step describer & inline formula slot updater
│   ├── render.ts            # High-DPI Canvas 2D renderer (guides, clips, recursive embedded pictures)
│   ├── replay.ts            # 60fps minimum-jerk Bézier demonstrator Replay compiler & sampler
│   ├── presets.ts           # Talk demo workspaces (Workspaces 1–5)
│   ├── vegaLitePresets.ts   # 10 Vega-Lite Gallery examples (VL 1–5 & VL 6–10)
│   └── engine.test.ts       # Vitest test suite
└── components/              # Faithful macOS-inspired React UI
    ├── TopBar.tsx           # Titlebar, workspace tabs, Export/Import/Reset & Pictures strip
    ├── DataPanel.tsx        # Declarative scalars, array table, reductions popover & CSV import
    ├── StepsPanel.tsx       # Live step thumbnails, loop/if nesting & Measurements drawer
    ├── CanvasStage.tsx      # 640×480 interactive drawing stage, snap overlays & formula bar
    ├── ObjectInspector.tsx  # Floating Data & Measurements popover + embedded picture overrides
    ├── ColorPicker.tsx      # HSV + Alpha picker
    ├── ToolPalette.tsx      # Right-side tool & shortcut cheat sheet
    ├── ReplayOverlay.tsx    # Canvas-space rubber-band previews & keystroke HUD
    ├── ReplayDock.tsx       # Timeline scrubber, speed controls & playback buttons
    └── WorkspaceReplayOverlay.tsx # Full-workspace interaction shield & cross-panel animated cursor
```

---

## Credits & Inspiration

- **Bret Victor** — [*Drawing Dynamic Visualizations*](https://vimeo.com/66085662) (2013) and [worrydream.com](https://worrydream.com/). All credit for the original vision, interaction design, and aesthetic belongs to Bret Victor.
- **Vega-Lite** — [Vega-Lite Example Gallery](https://vega.github.io/vega-lite/examples/) for inspiring the 10 benchmark visualization examples in tabs `VL 1–5` and `VL 6–10`.

## License

MIT
