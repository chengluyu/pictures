import { describeStep } from './describe';
import { evaluatePicture } from './evaluator';
import {
  cloneShape,
  dist,
  moveShapeInPlace,
  rotateShapeInPlace,
  scaleShapeInPlace,
} from './geometry';
import { findStepById } from './stepTree';
import type {
  EvalResult,
  Picture,
  Point,
  Shape,
  StepGesture,
  ToolMode,
  TraceEntry,
} from './types';

export type ReplayPreview =
  | { kind: 'line'; from: Point; to: Point; isGuide?: boolean }
  | { kind: 'rect'; x: number; y: number; width: number; height: number; isGuide?: boolean }
  | { kind: 'circle'; cx: number; cy: number; r: number; isGuide?: boolean }
  | { kind: 'arc'; from: Point; to: Point; center: Point; r: number; startAngle: number; endAngle: number; ccw: boolean }
  | { kind: 'text'; from: Point; to: Point; text: string }
  | { kind: 'move'; from: Point; to: Point }
  | { kind: 'scale'; pivot: Point; current: Point; pct: number }
  | { kind: 'rotate'; pivot: Point; radius: number; startAngle: number; currentAngle: number; turns: number };

export type CursorTarget =
  | { space: 'canvas'; x: number; y: number }
  | {
      space: 'ui';
      targetType: 'tool' | 'scalar' | 'step';
      id: string;
      offsetX?: number;
      offsetY?: number;
    };

export interface ReplayCursor {
  from: CursorTarget;
  to: CursorTarget;
  /** 0..1 interpolation between from and to (resolved in screen space by overlay) */
  t: number;
  curved: boolean;
  /** Direction & intensity of natural wrist Bézier arc (-1..1) */
  curveBias?: number;
  visible: boolean;
  pressed: boolean;
  clickRipple: number | null; // 0..1 animation progress while click ripple expands
  kind: 'arrow' | 'crosshair' | 'ew-resize';
  /** Optional canvas-space coordinates when cursor is positioned on the canvas */
  canvasPoint?: Point;
}

export interface ReplayFrame {
  timeMs: number;
  totalMs: number;
  shapes: Shape[];
  showGuides: boolean;
  cursor: ReplayCursor;
  snapIndicator: { x: number; y: number; label: string } | null;
  preview: ReplayPreview | null;
  activeStepId: string | null;
  activeTool: ToolMode | 'loop' | null;
  keyBadge: { key: string; label: string } | null;
  activeColumnIndex: number | null;
  loopProgress: { iteration: number; total: number } | null;
  scrubOverlay: { name: string; value: number; display: string; deltaPx: number } | null;
  caption: string;
  phase: 'ui-click' | 'drawing' | 'looping' | 'reveal' | 'scrubbing' | 'done';
}

type ReplaySegment =
  | {
      kind: 'ui-click';
      startMs: number;
      endMs: number;
      target: CursorTarget;
      cursorFrom: CursorTarget;
      shapes: Shape[];
      tool: ToolMode | 'loop';
      shortcut: string;
      stepId: string | null;
      caption: string;
      loopFrame: { iteration: number; total: number } | null;
    }
  | {
      kind: 'gesture';
      startMs: number;
      endMs: number;
      stepId: string;
      caption: string;
      beforeShapes: Shape[];
      afterShapes: Shape[];
      cursorFrom: CursorTarget;
      gesture: StepGesture;
      loopFrame: { iteration: number; total: number } | null;
    }
  | {
      kind: 'loop-cascade';
      startMs: number;
      endMs: number;
      loopStepId: string;
      total: number;
      entries: { iteration: number; stepId: string; shapes: Shape[]; caption: string }[];
      cursorAt: CursorTarget;
    }
  | {
      kind: 'reveal';
      startMs: number;
      endMs: number;
      shapes: Shape[];
      cursorAt: CursorTarget;
      caption: string;
    }
  | {
      kind: 'param-scrub';
      startMs: number;
      endMs: number;
      paramName: string;
      cursorFrom: CursorTarget;
      keyframes: { value: number; display: string; deltaPx: number; shapes: Shape[] }[];
    };

export interface ReplayTimeline {
  pictureId: string;
  totalMs: number;
  segments: ReplaySegment[];
  markers: { timeMs: number; label: string; kind: 'step' | 'loop' | 'scrub' }[];
}

function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/**
 * Minimum-jerk quintic trajectory (Flash & Hogan human reaching model):
 * zero velocity AND zero acceleration at t=0 and t=1 for velvety organic motion.
 */
export function easeMinJerk(t: number): number {
  const x = clamp01(t);
  const x3 = x * x * x;
  return x3 * (10 + x * (-15 + 6 * x));
}

/**
 * Evaluates a cubic Bézier curve driven by minimum-jerk timing, creating a
 * subtle organic human wrist arc between `from` and `to`.
 */
export function humanMovePoint(from: Point, to: Point, t: number, curveBias = 0.65): Point {
  const u = easeMinJerk(t);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  if (d < 4 || Math.abs(curveBias) < 0.01) {
    return { x: from.x + dx * u, y: from.y + dy * u };
  }
  const nx = -dy / d;
  const ny = dx / d;
  // Subtle natural wrist arc (peaks gently off-center like a real mouse sweep)
  const arc = Math.min(34, d * 0.12) * curveBias;
  const p1 = { x: from.x + dx * 0.28 + nx * arc * 0.85, y: from.y + dy * 0.28 + ny * arc * 0.85 };
  const p2 = { x: from.x + dx * 0.72 + nx * arc * 0.45, y: from.y + dy * 0.72 + ny * arc * 0.45 };
  const inv = 1 - u;
  const inv2 = inv * inv;
  const u2 = u * u;
  return {
    x: inv2 * inv * from.x + 3 * inv2 * u * p1.x + 3 * inv * u2 * p2.x + u2 * u * to.x,
    y: inv2 * inv * from.y + 3 * inv2 * u * p1.y + 3 * inv * u2 * p2.y + u2 * u * to.y,
  };
}

function easeOutQuad(t: number): number {
  const x = clamp01(t);
  return 1 - (1 - x) * (1 - x);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function canvasTarget(pt: Point): CursorTarget {
  return { space: 'canvas', x: pt.x, y: pt.y };
}

function toolTarget(tool: ToolMode | 'loop'): CursorTarget {
  return { space: 'ui', targetType: 'tool', id: tool };
}

function scalarTarget(name: string, offsetX = 0): CursorTarget {
  return { space: 'ui', targetType: 'scalar', id: name, offsetX };
}

function getGestureStartPoint(g: StepGesture): Point {
  switch (g.kind) {
    case 'drag-line':
    case 'drag-rect':
    case 'drag-text':
    case 'drag-picture':
    case 'drag-move':
      return g.from;
    case 'drag-circle':
      return g.center;
    case 'path-start':
    case 'path-close':
    case 'click-point':
      return g.at;
    case 'path-extend':
      return g.to;
    case 'drag-scale':
      return g.handleStart;
    case 'drag-rotate':
      return {
        x: g.pivot.x + Math.cos(g.startAngle) * g.radius,
        y: g.pivot.y + Math.sin(g.startAngle) * g.radius,
      };
  }
}

function getGestureEndPoint(g: StepGesture): Point {
  switch (g.kind) {
    case 'drag-line':
    case 'drag-rect':
    case 'drag-text':
    case 'drag-picture':
    case 'drag-move':
      return g.to;
    case 'drag-circle':
      return g.edge;
    case 'path-start':
      return g.to ?? g.at;
    case 'path-extend':
      return g.to;
    case 'path-close':
    case 'click-point':
      return g.at;
    case 'drag-scale':
      return g.handleEnd;
    case 'drag-rotate': {
      const endA = g.startAngle + g.deltaRad;
      return {
        x: g.pivot.x + Math.cos(endA) * g.radius,
        y: g.pivot.y + Math.sin(endA) * g.radius,
      };
    }
  }
}

function gestureDurationMs(g: StepGesture): number {
  switch (g.kind) {
    case 'click-point':
    case 'path-close':
      return 640;
    case 'path-extend':
      return 740;
    case 'drag-rotate':
    case 'drag-scale':
      return 980;
    default:
      return 940;
  }
}

interface ScrubSpec {
  name: string;
  min: number;
  max: number;
  decimals: number;
}

function pickParameterShowcase(picture: Picture): ScrubSpec[] {
  if (picture.id === 'pic-star') {
    return [
      { name: 'points', min: 5, max: 16, decimals: 0 },
      { name: 'cut', min: 0.16, max: 0.72, decimals: 2 },
    ];
  }
  if (picture.id === 'pic-sine') {
    return [{ name: 'rate', min: -0.012, max: -0.055, decimals: 3 }];
  }
  if (picture.id === 'pic-bar') {
    return [{ name: 'top MWh', min: 15, max: 32, decimals: 0 }];
  }
  if (picture.id === 'pic-paired') {
    return [{ name: 'bar gap', min: 4, max: 32, decimals: 0 }];
  }
  if (picture.id === 'pic-donut') {
    return [{ name: 'hole', min: 0.15, max: 0.75, decimals: 2 }];
  }
  if (picture.id === 'pic-pie') {
    return [{ name: 'radius', min: 0.45, max: 0.92, decimals: 2 }];
  }
  if (picture.id === 'pic-grid') {
    return [{ name: 'columns', min: 5, max: 18, decimals: 0 }];
  }
  // Vega-Lite Gallery 10-Example Showcases
  if (picture.id === 'vl-negative-bars') {
    return [
      { name: 'scale max', min: 60, max: 115, decimals: 0 },
      { name: 'bar width', min: 0.35, max: 0.92, decimals: 2 },
    ];
  }
  if (picture.id === 'vl-threshold-bars') {
    return [{ name: 'threshold', min: 32, max: 84, decimals: 0 }];
  }
  if (picture.id === 'vl-stacked-bar') {
    return [{ name: 'bar width', min: 0.35, max: 0.94, decimals: 2 }];
  }
  if (picture.id === 'vl-bubble-plot') {
    return [{ name: 'bubble scale', min: 2.0, max: 5.6, decimals: 1 }];
  }
  if (picture.id === 'vl-connected-scatter') {
    return [{ name: 'dot radius', min: 3, max: 9.5, decimals: 1 }];
  }
  if (picture.id === 'vl-slope-graph') {
    return [{ name: 'line width', min: 1.2, max: 5.2, decimals: 1 }];
  }
  if (picture.id === 'vl-candlestick') {
    return [{ name: 'body width', min: 0.25, max: 0.9, decimals: 2 }];
  }
  if (picture.id === 'vl-ranged-dot') {
    return [{ name: 'dot size', min: 3.5, max: 10.5, decimals: 1 }];
  }
  if (picture.id === 'vl-radial-plot') {
    return [{ name: 'inner hole', min: 0.05, max: 0.52, decimals: 2 }];
  }
  if (picture.id === 'vl-waterfall') {
    return [
      { name: 'scale max', min: 4400, max: 8200, decimals: 0 },
      { name: 'bar width', min: 0.35, max: 0.92, decimals: 2 },
    ];
  }

  for (const sc of picture.scalars) {
    if (/^-?\d+(\.\d+)?$/.test(sc.expr.trim())) {
      const base = parseFloat(sc.expr.trim());
      if (Math.abs(base) > 1e-6) {
        const isInt = Number.isInteger(base);
        return [
          {
            name: sc.name,
            min: base * 0.6,
            max: base * 1.5,
            decimals: isInt ? 0 : 2,
          },
        ];
      }
    }
  }
  return [];
}

export function compileReplayTimeline(
  picture: Picture,
  allPictures: Record<string, Picture>,
  pictureNames: Record<string, string>,
  evalResult: EvalResult,
  options?: { includeParamShowcase?: boolean }
): ReplayTimeline {
  const segments: ReplaySegment[] = [];
  const markers: ReplayTimeline['markers'] = [];
  const trace = evalResult.trace;

  let cursor: CursorTarget = canvasTarget({ x: picture.width * 0.5, y: picture.height * 0.5 });
  let currentTool: ToolMode | 'loop' | null = null;
  let timeMs = 0;

  let i = 0;
  let prevShapes: Shape[] = [];

  const pushToolClickIfNeeded = (
    tool: ToolMode,
    shortcut: string,
    stepId: string,
    loopFrame: { iteration: number; total: number } | null
  ) => {
    if (currentTool === tool) return;
    const target = toolTarget(tool);
    const dur = 560;
    segments.push({
      kind: 'ui-click',
      startMs: timeMs,
      endMs: timeMs + dur,
      target,
      cursorFrom: cursor,
      shapes: prevShapes,
      tool,
      shortcut,
      stepId,
      caption: `Select ${tool} tool (${shortcut.toUpperCase()})`,
      loopFrame,
    });
    timeMs += dur;
    cursor = target;
    currentTool = tool;
  };

  while (i < trace.length) {
    const entry = trace[i];
    const topLoop = entry.loopStack.length > 0 ? entry.loopStack[0] : null;

    if (!topLoop) {
      const step = findStepById(picture.steps, entry.stepId);
      const caption = step ? describeStep(step, pictureNames).text : '';
      if (entry.gesture) {
        markers.push({ timeMs, label: caption, kind: 'step' });
        pushToolClickIfNeeded(entry.gesture.tool, entry.gesture.shortcut, entry.stepId, null);
        const dur = gestureDurationMs(entry.gesture);
        segments.push({
          kind: 'gesture',
          startMs: timeMs,
          endMs: timeMs + dur,
          stepId: entry.stepId,
          caption,
          beforeShapes: prevShapes,
          afterShapes: entry.shapes,
          cursorFrom: cursor,
          gesture: entry.gesture,
          loopFrame: null,
        });
        timeMs += dur;
        cursor = canvasTarget(getGestureEndPoint(entry.gesture));
      }
      prevShapes = entry.shapes;
      i++;
      continue;
    }

    // Collect contiguous entries belonging to this loop
    const loopId = topLoop.stepId;
    const loopTotal = topLoop.total;
    const loopEntries: TraceEntry[] = [];
    while (i < trace.length && trace[i].loopStack.length > 0 && trace[i].loopStack[0].stepId === loopId) {
      loopEntries.push(trace[i]);
      i++;
    }

    const iter1Entries = loopEntries.filter((e) => e.loopStack[0].iteration === 1);
    const restEntries = loopEntries.filter((e) => e.loopStack[0].iteration > 1);

    // 1. Demonstrate iteration 1 with full UI tool clicks + canvas gestures
    for (const e of iter1Entries) {
      const step = findStepById(picture.steps, e.stepId);
      const caption = step ? describeStep(step, pictureNames).text : '';
      if (e.gesture) {
        const lf = { iteration: 1, total: loopTotal };
        markers.push({ timeMs, label: caption, kind: 'step' });
        pushToolClickIfNeeded(e.gesture.tool, e.gesture.shortcut, e.stepId, lf);
        const dur = gestureDurationMs(e.gesture);
        segments.push({
          kind: 'gesture',
          startMs: timeMs,
          endMs: timeMs + dur,
          stepId: e.stepId,
          caption,
          beforeShapes: prevShapes,
          afterShapes: e.shapes,
          cursorFrom: cursor,
          gesture: e.gesture,
          loopFrame: lf,
        });
        timeMs += dur;
        cursor = canvasTarget(getGestureEndPoint(e.gesture));
      }
      prevShapes = e.shapes;
    }

    // 2. Glide cursor to the right ToolPalette and click "loop l", then cascade iterations 2..N!
    if (restEntries.length > 0) {
      const loopStep = findStepById(picture.steps, loopId);
      const loopCaption = loopStep ? describeStep(loopStep, pictureNames).text : `Repeat from 1 to ${loopTotal}`;
      markers.push({ timeMs, label: loopCaption, kind: 'loop' });

      const loopBtnTarget = toolTarget('loop');
      const activateDur = 620;
      segments.push({
        kind: 'ui-click',
        startMs: timeMs,
        endMs: timeMs + activateDur,
        target: loopBtnTarget,
        cursorFrom: cursor,
        shapes: prevShapes,
        tool: 'loop',
        shortcut: 'l',
        stepId: loopId,
        caption: `Click loop (L) — ${loopCaption}`,
        loopFrame: { iteration: 1, total: loopTotal },
      });
      timeMs += activateDur;
      cursor = loopBtnTarget;
      currentTool = 'loop';

      const perIter = new Map<number, { iteration: number; stepId: string; shapes: Shape[]; caption: string }>();
      for (const e of restEntries) {
        const iter = e.loopStack[0].iteration;
        perIter.set(iter, {
          iteration: iter,
          stepId: e.stepId,
          shapes: e.shapes,
          caption: `${loopCaption} (iteration ${iter} of ${loopTotal})`,
        });
      }
      const cascadeList = Array.from(perIter.values()).sort((a, b) => a.iteration - b.iteration);
      const cascadeDur = Math.max(950, Math.min(2400, cascadeList.length * 70));

      segments.push({
        kind: 'loop-cascade',
        startMs: timeMs,
        endMs: timeMs + cascadeDur,
        loopStepId: loopId,
        total: loopTotal,
        entries: cascadeList,
        cursorAt: loopBtnTarget,
      });
      timeMs += cascadeDur;
      prevShapes = cascadeList[cascadeList.length - 1]?.shapes ?? prevShapes;
    }
  }

  // Final clean reveal (guides fade away)
  if (segments.length > 0) {
    const revealDur = 500;
    segments.push({
      kind: 'reveal',
      startMs: timeMs,
      endMs: timeMs + revealDur,
      shapes: evalResult.finalShapes,
      cursorAt: cursor,
      caption: `Finished "${picture.name}"`,
    });
    timeMs += revealDur;
  }

  // Live Parameter Showcase: cursor physically glides to Data panel, grabs scalar, scrubs left/right!
  if (options?.includeParamShowcase !== false && picture.steps.length > 0) {
    const specs = pickParameterShowcase(picture);
    for (const spec of specs) {
      const origScalar = picture.scalars.find((s) => s.name === spec.name);
      if (!origScalar) continue;
      const origVal = parseFloat(origScalar.expr);
      if (!Number.isFinite(origVal)) continue;

      const sampleCount = 48;
      const keyframes: { value: number; display: string; deltaPx: number; shapes: Shape[] }[] = [];
      for (let k = 0; k <= sampleCount; k++) {
        const u = k / sampleCount;
        let rawVal: number;
        let deltaPx: number;
        if (u < 0.35) {
          const e = easeMinJerk(u / 0.35);
          rawVal = lerp(origVal, spec.max, e);
          deltaPx = lerp(0, 44, e);
        } else if (u < 0.72) {
          const e = easeMinJerk((u - 0.35) / 0.37);
          rawVal = lerp(spec.max, spec.min, e);
          deltaPx = lerp(44, -34, e);
        } else {
          const e = easeMinJerk((u - 0.72) / 0.28);
          rawVal = lerp(spec.min, origVal, e);
          deltaPx = lerp(-34, 0, e);
        }
        const val = Number(rawVal.toFixed(spec.decimals));
        const res = evaluatePicture(picture, allPictures, {
          overrides: { [spec.name]: String(val) },
          recordTrace: false,
        });
        keyframes.push({
          value: val,
          display: spec.decimals === 0 ? String(Math.round(val)) : val.toFixed(spec.decimals),
          deltaPx,
          shapes: res.finalShapes,
        });
      }

      const scrubDur = 2800;
      markers.push({ timeMs, label: `Scrub ${spec.name}`, kind: 'scrub' });
      segments.push({
        kind: 'param-scrub',
        startMs: timeMs,
        endMs: timeMs + scrubDur,
        paramName: spec.name,
        cursorFrom: cursor,
        keyframes,
      });
      timeMs += scrubDur;
      cursor = scalarTarget(spec.name, 0);
    }
  }

  return {
    pictureId: picture.id,
    totalMs: Math.max(1, timeMs),
    segments,
    markers,
  };
}

function continuousScrubDeltaPx(u: number): number {
  const x = clamp01(u);
  if (x < 0.35) return lerp(0, 44, easeMinJerk(x / 0.35));
  if (x < 0.72) return lerp(44, -34, easeMinJerk((x - 0.35) / 0.37));
  return lerp(-34, 0, easeMinJerk((x - 0.72) / 0.28));
}

function interpolateDraggedShapes(beforeShapes: Shape[], g: StepGesture, dragT: number, curPt: Point): Shape[] {
  if (g.kind !== 'drag-move' && g.kind !== 'drag-scale' && g.kind !== 'drag-rotate') {
    return beforeShapes;
  }
  // Find latest instance matching g.targetName and animate it live under the cursor!
  let targetIdx = -1;
  for (let i = beforeShapes.length - 1; i >= 0; i--) {
    if (beforeShapes[i].name === g.targetName) {
      targetIdx = i;
      break;
    }
  }
  if (targetIdx === -1) return beforeShapes;

  const e = easeMinJerk(dragT);
  const next = beforeShapes.slice();
  const cloned = cloneShape(beforeShapes[targetIdx]);

  if (g.kind === 'drag-move') {
    moveShapeInPlace(cloned, curPt.x - g.from.x, curPt.y - g.from.y);
  } else if (g.kind === 'drag-scale') {
    scaleShapeInPlace(cloned, g.pivot, g.axis, lerp(1, g.factor, e));
  } else if (g.kind === 'drag-rotate') {
    rotateShapeInPlace(cloned, g.pivot, (g.deltaRad * e) / (Math.PI * 2));
  }

  next[targetIdx] = cloned;
  return next;
}

function buildGesturePreview(g: StepGesture, dragT: number): {
  cursor: Point;
  preview: ReplayPreview | null;
  snap: { x: number; y: number; label: string } | null;
} {
  const e = easeMinJerk(dragT);

  switch (g.kind) {
    case 'drag-line': {
      // Very gentle wrist arc on angled lines, straight on axis-aligned lines
      const isAxis = Math.abs(g.to.x - g.from.x) < 2 || Math.abs(g.to.y - g.from.y) < 2;
      const cur = humanMovePoint(g.from, g.to, dragT, isAxis ? 0.08 : 0.28);
      return {
        cursor: cur,
        preview: { kind: 'line', from: g.from, to: cur, isGuide: g.isGuide },
        snap: dragT > 0.8 ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
      };
    }

    case 'drag-rect': {
      const cur = humanMovePoint(g.from, g.to, dragT, 0.38);
      const x = g.aroundCenter ? g.from.x - Math.abs(cur.x - g.from.x) : Math.min(g.from.x, cur.x);
      const y = g.aroundCenter ? g.from.y - Math.abs(cur.y - g.from.y) : Math.min(g.from.y, cur.y);
      const width = g.aroundCenter ? Math.abs(cur.x - g.from.x) * 2 : Math.abs(cur.x - g.from.x);
      const height = g.aroundCenter ? Math.abs(cur.y - g.from.y) * 2 : Math.abs(cur.y - g.from.y);
      return {
        cursor: cur,
        preview: { kind: 'rect', x, y, width, height, isGuide: g.isGuide },
        snap: dragT > 0.8 ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
      };
    }

    case 'drag-circle': {
      const cur = humanMovePoint(g.center, g.edge, dragT, 0.25);
      const r = dist(g.center, cur);
      return {
        cursor: cur,
        preview: { kind: 'circle', cx: g.center.x, cy: g.center.y, r, isGuide: g.isGuide },
        snap: dragT > 0.8 ? { x: g.edge.x, y: g.edge.y, label: g.edgeLabel } : null,
      };
    }

    case 'path-start': {
      if (!g.to) {
        return {
          cursor: g.at,
          preview: null,
          snap: { x: g.at.x, y: g.at.y, label: g.atLabel },
        };
      }
      const cur = humanMovePoint(g.at, g.to, dragT, 0.22);
      return {
        cursor: cur,
        preview: { kind: 'line', from: g.at, to: cur },
        snap: dragT > 0.8 && g.toLabel ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
      };
    }

    case 'path-extend': {
      if (g.mode === 'arc' && g.arcCenter) {
        const c = g.arcCenter;
        const r = dist(c, g.prev);
        const a1 = Math.atan2(g.prev.y - c.y, g.prev.x - c.x);
        const a2 = Math.atan2(g.to.y - c.y, g.to.x - c.x);
        let delta = a2 - a1;
        if (g.counterclockwise) {
          if (delta > 0) delta -= Math.PI * 2;
        } else {
          if (delta < 0) delta += Math.PI * 2;
        }
        const curAngle = a1 + delta * e;
        const cur = { x: c.x + Math.cos(curAngle) * r, y: c.y + Math.sin(curAngle) * r };
        return {
          cursor: cur,
          preview: {
            kind: 'arc',
            from: g.prev,
            to: cur,
            center: c,
            r,
            startAngle: a1,
            endAngle: curAngle,
            ccw: !!g.counterclockwise,
          },
          snap: dragT > 0.8 ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
        };
      }
      const cur = humanMovePoint(g.prev, g.to, dragT, 0.22);
      return {
        cursor: cur,
        preview: { kind: 'line', from: g.prev, to: cur },
        snap: dragT > 0.8 ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
      };
    }

    case 'path-close':
    case 'click-point':
      return {
        cursor: g.at,
        preview: null,
        snap: { x: g.at.x, y: g.at.y, label: g.label },
      };

    case 'drag-text': {
      const cur = humanMovePoint(g.from, g.to, dragT, 0.14);
      return {
        cursor: cur,
        preview: { kind: 'text', from: g.from, to: cur, text: g.text },
        snap: dragT > 0.8 ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
      };
    }

    case 'drag-picture': {
      const cur = humanMovePoint(g.from, g.to, dragT, 0.35);
      const w = g.width * e;
      const h = g.height * e;
      const x = g.placement === 'around' ? g.cx - w / 2 : Math.min(g.from.x, cur.x);
      const y = g.placement === 'around' ? g.cy - h / 2 : Math.min(g.from.y, cur.y);
      const rw = g.placement === 'around' ? w : Math.abs(cur.x - g.from.x);
      const rh = g.placement === 'around' ? h : Math.abs(cur.y - g.from.y);
      return {
        cursor: cur,
        preview: { kind: 'rect', x, y, width: rw, height: rh },
        snap: dragT > 0.8 ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
      };
    }

    case 'drag-move': {
      const cur = humanMovePoint(g.from, g.to, dragT, 0.42);
      return {
        cursor: cur,
        preview: { kind: 'move', from: g.from, to: cur },
        snap: dragT > 0.8 ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
      };
    }

    case 'drag-scale': {
      const cur = humanMovePoint(g.handleStart, g.handleEnd, dragT, 0.12);
      const pct = lerp(1, g.factor, e) * 100;
      return {
        cursor: cur,
        preview: { kind: 'scale', pivot: g.pivot, current: cur, pct },
        snap: null,
      };
    }

    case 'drag-rotate': {
      const curAngle = g.startAngle + g.deltaRad * e;
      const cur = {
        x: g.pivot.x + Math.cos(curAngle) * g.radius,
        y: g.pivot.y + Math.sin(curAngle) * g.radius,
      };
      return {
        cursor: cur,
        preview: {
          kind: 'rotate',
          pivot: g.pivot,
          radius: g.radius,
          startAngle: g.startAngle,
          currentAngle: curAngle,
          turns: (g.deltaRad * e) / (Math.PI * 2),
        },
        snap: null,
      };
    }
  }
}

export function sampleReplayFrame(timeline: ReplayTimeline, rawTimeMs: number): ReplayFrame {
  const timeMs = Math.max(0, Math.min(timeline.totalMs, rawTimeMs));

  if (timeline.segments.length === 0) {
    const idleTarget = canvasTarget({ x: 320, y: 240 });
    return {
      timeMs: 0,
      totalMs: 1,
      shapes: [],
      showGuides: true,
      cursor: {
        from: idleTarget,
        to: idleTarget,
        t: 1,
        curved: false,
        visible: false,
        pressed: false,
        clickRipple: null,
        kind: 'arrow',
      },
      snapIndicator: null,
      preview: null,
      activeStepId: null,
      activeTool: null,
      keyBadge: null,
      activeColumnIndex: null,
      loopProgress: null,
      scrubOverlay: null,
      caption: 'Draw some steps first to replay them!',
      phase: 'done',
    };
  }

  let seg = timeline.segments[timeline.segments.length - 1];
  for (const s of timeline.segments) {
    if (timeMs >= s.startMs && timeMs <= s.endMs) {
      seg = s;
      break;
    }
  }

  const localT = clamp01((timeMs - seg.startMs) / Math.max(1, seg.endMs - seg.startMs));

  // UI Button Click (ToolPalette button or Loop button)
  if (seg.kind === 'ui-click') {
    const colIdx = seg.loopFrame ? seg.loopFrame.iteration - 1 : null;
    const isLoop = seg.tool === 'loop';
    if (localT < 0.62) {
      return {
        timeMs,
        totalMs: timeline.totalMs,
        shapes: seg.shapes,
        showGuides: true,
        cursor: {
          from: seg.cursorFrom,
          to: seg.target,
          t: localT / 0.62,
          curved: true,
          visible: true,
          pressed: false,
          clickRipple: null,
          kind: 'arrow',
        },
        snapIndicator: null,
        preview: null,
        activeStepId: seg.stepId,
        activeTool: localT > 0.55 ? seg.tool : null,
        keyBadge: { key: seg.shortcut.toUpperCase(), label: isLoop ? `loop` : seg.tool },
        activeColumnIndex: colIdx,
        loopProgress: seg.loopFrame,
        scrubOverlay: null,
        caption: seg.caption,
        phase: isLoop ? 'looping' : 'ui-click',
      };
    }

    const clickT = clamp01((localT - 0.62) / 0.34);
    return {
      timeMs,
      totalMs: timeline.totalMs,
      shapes: seg.shapes,
      showGuides: true,
      cursor: {
        from: seg.target,
        to: seg.target,
        t: 1,
        curved: false,
        visible: true,
        pressed: localT < 0.8,
        clickRipple: clickT < 1 ? clickT : null,
        kind: 'arrow',
      },
      snapIndicator: null,
      preview: null,
      activeStepId: seg.stepId,
      activeTool: seg.tool,
      keyBadge: { key: seg.shortcut.toUpperCase(), label: seg.tool },
      activeColumnIndex: colIdx,
      loopProgress: seg.loopFrame,
      scrubOverlay: null,
      caption: seg.caption,
      phase: isLoop ? 'looping' : 'ui-click',
    };
  }

  if (seg.kind === 'gesture') {
    const g = seg.gesture;
    const isClickOnly = g.kind === 'click-point' || g.kind === 'path-close' || (g.kind === 'path-start' && !g.to);
    const startPt = getGestureStartPoint(g);
    const startTarget = canvasTarget(startPt);
    const keyBadge = { key: g.shortcut.toUpperCase(), label: g.tool };
    const cursorKind = g.tool === 'move' || g.tool === 'scale' || g.tool === 'rotate' ? 'arrow' : 'crosshair';
    const colIdx = seg.loopFrame ? seg.loopFrame.iteration - 1 : null;

    if (isClickOnly) {
      if (localT < 0.62) {
        const startLabel = 'label' in g ? g.label : 'atLabel' in g ? g.atLabel : '';
        return {
          timeMs,
          totalMs: timeline.totalMs,
          shapes: seg.beforeShapes,
          showGuides: true,
          cursor: {
            from: seg.cursorFrom,
            to: startTarget,
            t: localT / 0.62,
            curved: true,
            visible: true,
            pressed: false,
            clickRipple: null,
            kind: cursorKind,
          },
          snapIndicator: localT > 0.45 && startLabel ? { x: startPt.x, y: startPt.y, label: startLabel } : null,
          preview: null,
          activeStepId: seg.stepId,
          activeTool: g.tool,
          keyBadge,
          activeColumnIndex: colIdx,
          loopProgress: seg.loopFrame,
          scrubOverlay: null,
          caption: seg.caption,
          phase: 'drawing',
        };
      }
      const clickT = clamp01((localT - 0.62) / 0.28);
      return {
        timeMs,
        totalMs: timeline.totalMs,
        shapes: localT >= 0.72 ? seg.afterShapes : seg.beforeShapes,
        showGuides: true,
        cursor: {
          from: startTarget,
          to: startTarget,
          t: 1,
          curved: false,
          visible: true,
          pressed: localT < 0.78,
          clickRipple: clickT < 1 ? clickT : null,
          kind: cursorKind,
          canvasPoint: startPt,
        },
        snapIndicator: null,
        preview: null,
        activeStepId: seg.stepId,
        activeTool: g.tool,
        keyBadge,
        activeColumnIndex: colIdx,
        loopProgress: seg.loopFrame,
        scrubOverlay: null,
        caption: seg.caption,
        phase: 'drawing',
      };
    }

    // Drag gesture: 0..0.34 glide -> 0.34..0.88 press+drag -> 0.88..1.0 commit
    if (localT < 0.34) {
      const startLabel =
        'fromLabel' in g ? g.fromLabel : 'centerLabel' in g ? g.centerLabel : 'targetName' in g ? g.targetName : '';
      return {
        timeMs,
        totalMs: timeline.totalMs,
        shapes: seg.beforeShapes,
        showGuides: true,
        cursor: {
          from: seg.cursorFrom,
          to: startTarget,
          t: localT / 0.34,
          curved: true,
          visible: true,
          pressed: false,
          clickRipple: null,
          kind: cursorKind,
        },
        snapIndicator: localT > 0.24 && startLabel ? { x: startPt.x, y: startPt.y, label: startLabel } : null,
        preview: null,
        activeStepId: seg.stepId,
        activeTool: g.tool,
        keyBadge,
        activeColumnIndex: colIdx,
        loopProgress: seg.loopFrame,
        scrubOverlay: null,
        caption: seg.caption,
        phase: 'drawing',
      };
    }

    if (localT < 0.88) {
      const dragT = clamp01((localT - 0.38) / 0.5);
      const rippleT = localT < 0.56 ? clamp01((localT - 0.34) / 0.22) : null;
      const { cursor: curPt, preview, snap } = buildGesturePreview(g, dragT);
      const liveShapes = interpolateDraggedShapes(seg.beforeShapes, g, dragT, curPt);
      const curTarget = canvasTarget(curPt);
      return {
        timeMs,
        totalMs: timeline.totalMs,
        shapes: liveShapes,
        showGuides: true,
        cursor: {
          from: curTarget,
          to: curTarget,
          t: 1,
          curved: false,
          visible: true,
          pressed: true,
          clickRipple: rippleT,
          kind: cursorKind,
          canvasPoint: curPt,
        },
        snapIndicator: snap,
        preview,
        activeStepId: seg.stepId,
        activeTool: g.tool,
        keyBadge,
        activeColumnIndex: colIdx,
        loopProgress: seg.loopFrame,
        scrubOverlay: null,
        caption: seg.caption,
        phase: 'drawing',
      };
    }

    const endPt = getGestureEndPoint(g);
    const endTarget = canvasTarget(endPt);
    return {
      timeMs,
      totalMs: timeline.totalMs,
      shapes: seg.afterShapes,
      showGuides: true,
      cursor: {
        from: endTarget,
        to: endTarget,
        t: 1,
        curved: false,
        visible: true,
        pressed: false,
        clickRipple: null,
        kind: cursorKind,
        canvasPoint: endPt,
      },
      snapIndicator: null,
      preview: null,
      activeStepId: seg.stepId,
      activeTool: g.tool,
      keyBadge,
      activeColumnIndex: colIdx,
      loopProgress: seg.loopFrame,
      scrubOverlay: null,
      caption: seg.caption,
      phase: 'drawing',
    };
  }

  if (seg.kind === 'loop-cascade') {
    const idx = Math.min(
      seg.entries.length - 1,
      Math.floor(easeOutQuad(localT) * seg.entries.length)
    );
    const item = seg.entries[idx];
    return {
      timeMs,
      totalMs: timeline.totalMs,
      shapes: item.shapes,
      showGuides: true,
      cursor: {
        from: seg.cursorAt,
        to: seg.cursorAt,
        t: 1,
        curved: false,
        visible: true,
        pressed: false,
        clickRipple: null,
        kind: 'arrow',
      },
      snapIndicator: null,
      preview: null,
      activeStepId: item.stepId,
      activeTool: 'loop',
      keyBadge: { key: 'L', label: `iter ${item.iteration} / ${seg.total}` },
      activeColumnIndex: item.iteration - 1,
      loopProgress: { iteration: item.iteration, total: seg.total },
      scrubOverlay: null,
      caption: item.caption,
      phase: 'looping',
    };
  }

  if (seg.kind === 'reveal') {
    return {
      timeMs,
      totalMs: timeline.totalMs,
      shapes: seg.shapes,
      showGuides: false,
      cursor: {
        from: seg.cursorAt,
        to: seg.cursorAt,
        t: 1,
        curved: false,
        visible: true,
        pressed: false,
        clickRipple: null,
        kind: 'arrow',
      },
      snapIndicator: null,
      preview: null,
      activeStepId: null,
      activeTool: null,
      keyBadge: null,
      activeColumnIndex: null,
      loopProgress: null,
      scrubOverlay: null,
      caption: seg.caption,
      phase: 'reveal',
    };
  }

  // param-scrub: 0..0.22 glide to Data panel scalar -> 0.22..0.94 press & scrub horizontally -> 0.94..1.0 release
  const baseTarget = scalarTarget(seg.paramName, 0);
  if (localT < 0.22) {
    const kf0 = seg.keyframes[0];
    return {
      timeMs,
      totalMs: timeline.totalMs,
      shapes: kf0.shapes,
      showGuides: false,
      cursor: {
        from: seg.cursorFrom,
        to: baseTarget,
        t: localT / 0.22,
        curved: true,
        visible: true,
        pressed: false,
        clickRipple: null,
        kind: localT > 0.16 ? 'ew-resize' : 'arrow',
      },
      snapIndicator: null,
      preview: null,
      activeStepId: null,
      activeTool: null,
      keyBadge: { key: '↔', label: `Scrub ${seg.paramName}` },
      activeColumnIndex: null,
      loopProgress: null,
      scrubOverlay: { name: seg.paramName, value: kf0.value, display: kf0.display, deltaPx: 0 },
      caption: `Hover ${seg.paramName} in Data panel`,
      phase: 'scrubbing',
    };
  }

  const scrubT = clamp01((localT - 0.22) / 0.72);
  const kfIdx = Math.min(seg.keyframes.length - 1, Math.round(scrubT * (seg.keyframes.length - 1)));
  const kf = seg.keyframes[kfIdx];
  const smoothDeltaPx = continuousScrubDeltaPx(scrubT);
  const scrubbingTarget = scalarTarget(seg.paramName, smoothDeltaPx);
  const rippleT = localT < 0.34 ? clamp01((localT - 0.22) / 0.12) : null;
  const pressed = localT < 0.94;

  return {
    timeMs,
    totalMs: timeline.totalMs,
    shapes: kf.shapes,
    showGuides: false,
    cursor: {
      from: scrubbingTarget,
      to: scrubbingTarget,
      t: 1,
      curved: false,
      visible: true,
      pressed,
      clickRipple: rippleT,
      kind: 'ew-resize',
    },
    snapIndicator: null,
    preview: null,
    activeStepId: null,
    activeTool: null,
    keyBadge: { key: '↔', label: `${seg.paramName} = ${kf.display}` },
    activeColumnIndex: null,
    loopProgress: null,
    scrubOverlay: { name: seg.paramName, value: kf.value, display: kf.display, deltaPx: smoothDeltaPx },
    caption: `Scrubbing ${seg.paramName} → ${kf.display}`,
    phase: timeMs >= timeline.totalMs ? 'done' : 'scrubbing',
  };
}
