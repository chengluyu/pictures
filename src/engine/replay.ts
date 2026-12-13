import { describeStep } from './describe';
import { evaluatePicture } from './evaluator';
import { dist } from './geometry';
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

export interface ReplayCursor {
  x: number;
  y: number;
  visible: boolean;
  pressed: boolean;
  clickRipple: number | null; // 0..1 animation progress while click ripple expands
  kind: 'arrow' | 'crosshair' | 'ew-resize';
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
  scrubOverlay: { name: string; value: number; display: string } | null;
  caption: string;
  phase: 'drawing' | 'looping' | 'reveal' | 'scrubbing' | 'done';
}

type ReplaySegment =
  | {
      kind: 'gesture';
      startMs: number;
      endMs: number;
      stepId: string;
      caption: string;
      beforeShapes: Shape[];
      afterShapes: Shape[];
      cursorFrom: Point;
      gesture: StepGesture;
      loopFrame: { iteration: number; total: number } | null;
    }
  | {
      kind: 'loop-activate';
      startMs: number;
      endMs: number;
      loopStepId: string;
      total: number;
      shapes: Shape[];
      cursorAt: Point;
      caption: string;
    }
  | {
      kind: 'loop-cascade';
      startMs: number;
      endMs: number;
      loopStepId: string;
      total: number;
      entries: { iteration: number; stepId: string; shapes: Shape[]; caption: string }[];
      cursorAt: Point;
    }
  | {
      kind: 'reveal';
      startMs: number;
      endMs: number;
      shapes: Shape[];
      cursorAt: Point;
      caption: string;
    }
  | {
      kind: 'param-scrub';
      startMs: number;
      endMs: number;
      paramName: string;
      keyframes: { value: number; display: string; shapes: Shape[] }[];
      cursorAt: Point;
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

function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutQuad(t: number): number {
  const x = clamp01(t);
  return 1 - (1 - x) * (1 - x);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth organic cursor path with subtle arc curvature */
function glideCursor(from: Point, to: Point, t: number): Point {
  const e = easeInOutCubic(t);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  if (d < 4) return { x: lerp(from.x, to.x, e), y: lerp(from.y, to.y, e) };
  // Slight perpendicular lift peaking at midpoint for organic feel
  const lift = Math.min(22, d * 0.08) * Math.sin(e * Math.PI);
  const nx = -dy / d;
  const ny = dx / d;
  return {
    x: lerp(from.x, to.x, e) + nx * lift,
    y: lerp(from.y, to.y, e) + ny * lift,
  };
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

function gestureDurationMs(g: StepGesture, travelDist: number): number {
  const travelBonus = Math.min(240, travelDist * 0.45);
  switch (g.kind) {
    case 'click-point':
    case 'path-close':
      return Math.round(480 + travelBonus);
    case 'path-extend':
      return Math.round(560 + travelBonus);
    case 'drag-rotate':
    case 'drag-scale':
      return Math.round(760 + travelBonus);
    default:
      return Math.round(720 + travelBonus);
  }
}

interface ScrubSpec {
  name: string;
  min: number;
  max: number;
  decimals: number;
}

function pickParameterShowcase(picture: Picture): ScrubSpec[] {
  // Hand-tuned signature showcases matching the talk for built-in presets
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

  // For any user-created picture: if a plain numeric scalar exists and is referenced in steps, showcase it!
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

  let cursor: Point = { x: picture.width * 0.5, y: picture.height * 0.5 };
  let timeMs = 0;

  // Group trace entries so that:
  // - Non-loop entries & iteration 1 of loops are played as full demonstrator gestures
  // - Iterations 2..N of each loop are bundled into a loop-activate + loop-cascade!
  let i = 0;
  let prevShapes: Shape[] = [];

  while (i < trace.length) {
    const entry = trace[i];
    const topLoop = entry.loopStack.length > 0 ? entry.loopStack[0] : null;

    if (!topLoop) {
      // Regular top-level step
      const step = findStepById(picture.steps, entry.stepId);
      const caption = step ? describeStep(step, pictureNames).text : '';
      if (entry.gesture) {
        const startPt = getGestureStartPoint(entry.gesture);
        const dur = gestureDurationMs(entry.gesture, dist(cursor, startPt));
        markers.push({ timeMs, label: caption, kind: 'step' });
        segments.push({
          kind: 'gesture',
          startMs: timeMs,
          endMs: timeMs + dur,
          stepId: entry.stepId,
          caption,
          beforeShapes: prevShapes,
          afterShapes: entry.shapes,
          cursorFrom: { ...cursor },
          gesture: entry.gesture,
          loopFrame: null,
        });
        timeMs += dur;
        cursor = getGestureEndPoint(entry.gesture);
      }
      prevShapes = entry.shapes;
      i++;
      continue;
    }

    // We entered a loop (`topLoop.stepId`)! Collect all contiguous entries belonging to this loop.
    const loopId = topLoop.stepId;
    const loopTotal = topLoop.total;
    const loopEntries: TraceEntry[] = [];
    while (i < trace.length && trace[i].loopStack.length > 0 && trace[i].loopStack[0].stepId === loopId) {
      loopEntries.push(trace[i]);
      i++;
    }

    const iter1Entries = loopEntries.filter((e) => e.loopStack[0].iteration === 1);
    const restEntries = loopEntries.filter((e) => e.loopStack[0].iteration > 1);

    // 1. Demonstrate iteration 1 step-by-step with full cursor gestures
    for (const e of iter1Entries) {
      const step = findStepById(picture.steps, e.stepId);
      const caption = step ? describeStep(step, pictureNames).text : '';
      if (e.gesture) {
        const startPt = getGestureStartPoint(e.gesture);
        const dur = gestureDurationMs(e.gesture, dist(cursor, startPt));
        markers.push({ timeMs, label: caption, kind: 'step' });
        segments.push({
          kind: 'gesture',
          startMs: timeMs,
          endMs: timeMs + dur,
          stepId: e.stepId,
          caption,
          beforeShapes: prevShapes,
          afterShapes: e.shapes,
          cursorFrom: { ...cursor },
          gesture: e.gesture,
          loopFrame: { iteration: 1, total: loopTotal },
        });
        timeMs += dur;
        cursor = getGestureEndPoint(e.gesture);
      }
      prevShapes = e.shapes;
    }

    // 2. Wrap in Loop (L) & rapidly cascade iterations 2..N!
    if (restEntries.length > 0) {
      const loopStep = findStepById(picture.steps, loopId);
      const loopCaption = loopStep ? describeStep(loopStep, pictureNames).text : `Repeat from 1 to ${loopTotal}`;
      markers.push({ timeMs, label: loopCaption, kind: 'loop' });

      const activateDur = 520;
      segments.push({
        kind: 'loop-activate',
        startMs: timeMs,
        endMs: timeMs + activateDur,
        loopStepId: loopId,
        total: loopTotal,
        shapes: prevShapes,
        cursorAt: { ...cursor },
        caption: loopCaption,
      });
      timeMs += activateDur;

      // Collapse restEntries to one final snapshot per iteration for silky cascade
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
      const cascadeDur = Math.max(900, Math.min(2400, cascadeList.length * 70));

      segments.push({
        kind: 'loop-cascade',
        startMs: timeMs,
        endMs: timeMs + cascadeDur,
        loopStepId: loopId,
        total: loopTotal,
        entries: cascadeList,
        cursorAt: { ...cursor },
      });
      timeMs += cascadeDur;
      prevShapes = cascadeList[cascadeList.length - 1]?.shapes ?? prevShapes;
    }
  }

  // Final clean reveal (guides fade away)
  if (segments.length > 0) {
    const revealDur = 550;
    segments.push({
      kind: 'reveal',
      startMs: timeMs,
      endMs: timeMs + revealDur,
      shapes: evalResult.finalShapes,
      cursorAt: { ...cursor },
      caption: `Finished "${picture.name}"`,
    });
    timeMs += revealDur;
  }

  // Optional live parameter showcase at end of replay!
  if (options?.includeParamShowcase !== false && picture.steps.length > 0) {
    const specs = pickParameterShowcase(picture);
    for (const spec of specs) {
      const origScalar = picture.scalars.find((s) => s.name === spec.name);
      if (!origScalar) continue;
      const origVal = parseFloat(origScalar.expr);
      if (!Number.isFinite(origVal)) continue;

      const sampleCount = 24;
      const keyframes: { value: number; display: string; shapes: Shape[] }[] = [];
      for (let k = 0; k <= sampleCount; k++) {
        const u = k / sampleCount;
        // Smooth wave: orig -> max -> min -> orig
        let rawVal: number;
        if (u < 0.35) {
          rawVal = lerp(origVal, spec.max, easeInOutCubic(u / 0.35));
        } else if (u < 0.72) {
          rawVal = lerp(spec.max, spec.min, easeInOutCubic((u - 0.35) / 0.37));
        } else {
          rawVal = lerp(spec.min, origVal, easeInOutCubic((u - 0.72) / 0.28));
        }
        const val = Number(rawVal.toFixed(spec.decimals));
        const res = evaluatePicture(picture, allPictures, {
          overrides: { [spec.name]: String(val) },
          recordTrace: false,
        });
        keyframes.push({
          value: val,
          display: spec.decimals === 0 ? String(Math.round(val)) : val.toFixed(spec.decimals),
          shapes: res.finalShapes,
        });
      }

      const scrubDur = 2100;
      markers.push({ timeMs, label: `Scrub ${spec.name}`, kind: 'scrub' });
      segments.push({
        kind: 'param-scrub',
        startMs: timeMs,
        endMs: timeMs + scrubDur,
        paramName: spec.name,
        keyframes,
        cursorAt: { x: 40, y: 40 },
      });
      timeMs += scrubDur;
    }
  }

  return {
    pictureId: picture.id,
    totalMs: Math.max(1, timeMs),
    segments,
    markers,
  };
}

function buildGesturePreview(g: StepGesture, dragT: number): {
  cursor: Point;
  preview: ReplayPreview | null;
  snap: { x: number; y: number; label: string } | null;
} {
  const e = easeInOutCubic(dragT);

  switch (g.kind) {
    case 'drag-line': {
      const cur = { x: lerp(g.from.x, g.to.x, e), y: lerp(g.from.y, g.to.y, e) };
      return {
        cursor: cur,
        preview: { kind: 'line', from: g.from, to: cur, isGuide: g.isGuide },
        snap: dragT > 0.78 ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
      };
    }

    case 'drag-rect': {
      const cur = { x: lerp(g.from.x, g.to.x, e), y: lerp(g.from.y, g.to.y, e) };
      const x = g.aroundCenter ? g.from.x - Math.abs(cur.x - g.from.x) : Math.min(g.from.x, cur.x);
      const y = g.aroundCenter ? g.from.y - Math.abs(cur.y - g.from.y) : Math.min(g.from.y, cur.y);
      const width = g.aroundCenter ? Math.abs(cur.x - g.from.x) * 2 : Math.abs(cur.x - g.from.x);
      const height = g.aroundCenter ? Math.abs(cur.y - g.from.y) * 2 : Math.abs(cur.y - g.from.y);
      return {
        cursor: cur,
        preview: { kind: 'rect', x, y, width, height, isGuide: g.isGuide },
        snap: dragT > 0.78 ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
      };
    }

    case 'drag-circle': {
      const cur = { x: lerp(g.center.x, g.edge.x, e), y: lerp(g.center.y, g.edge.y, e) };
      const r = dist(g.center, cur);
      return {
        cursor: cur,
        preview: { kind: 'circle', cx: g.center.x, cy: g.center.y, r, isGuide: g.isGuide },
        snap: dragT > 0.78 ? { x: g.edge.x, y: g.edge.y, label: g.edgeLabel } : null,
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
      const cur = { x: lerp(g.at.x, g.to.x, e), y: lerp(g.at.y, g.to.y, e) };
      return {
        cursor: cur,
        preview: { kind: 'line', from: g.at, to: cur },
        snap: dragT > 0.78 && g.toLabel ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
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
          snap: dragT > 0.78 ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
        };
      }
      const cur = { x: lerp(g.prev.x, g.to.x, e), y: lerp(g.prev.y, g.to.y, e) };
      return {
        cursor: cur,
        preview: { kind: 'line', from: g.prev, to: cur },
        snap: dragT > 0.78 ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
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
      const cur = { x: lerp(g.from.x, g.to.x, e), y: lerp(g.from.y, g.to.y, e) };
      return {
        cursor: cur,
        preview: { kind: 'text', from: g.from, to: cur, text: g.text },
        snap: dragT > 0.78 ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
      };
    }

    case 'drag-picture': {
      const cur = { x: lerp(g.from.x, g.to.x, e), y: lerp(g.from.y, g.to.y, e) };
      const w = g.width * e;
      const h = g.height * e;
      const x = g.placement === 'around' ? g.cx - w / 2 : Math.min(g.from.x, cur.x);
      const y = g.placement === 'around' ? g.cy - h / 2 : Math.min(g.from.y, cur.y);
      const rw = g.placement === 'around' ? w : Math.abs(cur.x - g.from.x);
      const rh = g.placement === 'around' ? h : Math.abs(cur.y - g.from.y);
      return {
        cursor: cur,
        preview: { kind: 'rect', x, y, width: rw, height: rh },
        snap: dragT > 0.78 ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
      };
    }

    case 'drag-move': {
      const cur = { x: lerp(g.from.x, g.to.x, e), y: lerp(g.from.y, g.to.y, e) };
      return {
        cursor: cur,
        preview: { kind: 'move', from: g.from, to: cur },
        snap: dragT > 0.78 ? { x: g.to.x, y: g.to.y, label: g.toLabel } : null,
      };
    }

    case 'drag-scale': {
      const cur = { x: lerp(g.handleStart.x, g.handleEnd.x, e), y: lerp(g.handleStart.y, g.handleEnd.y, e) };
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
    return {
      timeMs: 0,
      totalMs: 1,
      shapes: [],
      showGuides: true,
      cursor: { x: 320, y: 240, visible: false, pressed: false, clickRipple: null, kind: 'arrow' },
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

  if (seg.kind === 'gesture') {
    const g = seg.gesture;
    const isClickOnly = g.kind === 'click-point' || g.kind === 'path-close' || (g.kind === 'path-start' && !g.to);
    const startPt = getGestureStartPoint(g);
    const keyBadge = { key: g.shortcut.toUpperCase(), label: g.tool };
    const cursorKind = g.tool === 'move' || g.tool === 'scale' || g.tool === 'rotate' ? 'arrow' : 'crosshair';
    const colIdx = seg.loopFrame ? seg.loopFrame.iteration - 1 : null;

    if (isClickOnly) {
      // 0..0.62 glide -> 0.62..0.82 click ripple -> 0.82..1.0 committed
      if (localT < 0.62) {
        const pt = glideCursor(seg.cursorFrom, startPt, localT / 0.62);
        const startLabel = 'label' in g ? g.label : 'atLabel' in g ? g.atLabel : '';
        return {
          timeMs,
          totalMs: timeline.totalMs,
          shapes: seg.beforeShapes,
          showGuides: true,
          cursor: { x: pt.x, y: pt.y, visible: true, pressed: false, clickRipple: null, kind: cursorKind },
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
      const clickT = clamp01((localT - 0.62) / 0.25);
      return {
        timeMs,
        totalMs: timeline.totalMs,
        shapes: localT >= 0.72 ? seg.afterShapes : seg.beforeShapes,
        showGuides: true,
        cursor: {
          x: startPt.x,
          y: startPt.y,
          visible: true,
          pressed: localT < 0.78,
          clickRipple: clickT < 1 ? clickT : null,
          kind: cursorKind,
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

    // Drag gesture: 0..0.32 glide -> 0.32..0.42 press -> 0.42..0.88 drag -> 0.88..1.0 commit
    if (localT < 0.32) {
      const pt = glideCursor(seg.cursorFrom, startPt, localT / 0.32);
      const startLabel =
        'fromLabel' in g ? g.fromLabel : 'centerLabel' in g ? g.centerLabel : 'targetName' in g ? g.targetName : '';
      return {
        timeMs,
        totalMs: timeline.totalMs,
        shapes: seg.beforeShapes,
        showGuides: true,
        cursor: { x: pt.x, y: pt.y, visible: true, pressed: false, clickRipple: null, kind: cursorKind },
        snapIndicator: localT > 0.22 && startLabel ? { x: startPt.x, y: startPt.y, label: startLabel } : null,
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
      const dragT = clamp01((localT - 0.36) / 0.52);
      const rippleT = localT < 0.55 ? clamp01((localT - 0.32) / 0.23) : null;
      const { cursor: curPt, preview, snap } = buildGesturePreview(g, dragT);
      return {
        timeMs,
        totalMs: timeline.totalMs,
        shapes: seg.beforeShapes,
        showGuides: true,
        cursor: { x: curPt.x, y: curPt.y, visible: true, pressed: true, clickRipple: rippleT, kind: cursorKind },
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
    return {
      timeMs,
      totalMs: timeline.totalMs,
      shapes: seg.afterShapes,
      showGuides: true,
      cursor: { x: endPt.x, y: endPt.y, visible: true, pressed: false, clickRipple: null, kind: cursorKind },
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

  if (seg.kind === 'loop-activate') {
    return {
      timeMs,
      totalMs: timeline.totalMs,
      shapes: seg.shapes,
      showGuides: true,
      cursor: {
        x: seg.cursorAt.x,
        y: seg.cursorAt.y,
        visible: true,
        pressed: false,
        clickRipple: localT < 0.5 ? localT / 0.5 : null,
        kind: 'arrow',
      },
      snapIndicator: null,
      preview: null,
      activeStepId: seg.loopStepId,
      activeTool: 'loop',
      keyBadge: { key: 'L', label: `loop 1..${seg.total}` },
      activeColumnIndex: 0,
      loopProgress: { iteration: 1, total: seg.total },
      scrubOverlay: null,
      caption: seg.caption,
      phase: 'looping',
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
      cursor: { x: seg.cursorAt.x, y: seg.cursorAt.y, visible: true, pressed: false, clickRipple: null, kind: 'arrow' },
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
      cursor: { x: seg.cursorAt.x, y: seg.cursorAt.y, visible: false, pressed: false, clickRipple: null, kind: 'arrow' },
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

  // param-scrub showcase
  const kfIdx = Math.min(seg.keyframes.length - 1, Math.floor(localT * seg.keyframes.length));
  const kf = seg.keyframes[kfIdx];
  return {
    timeMs,
    totalMs: timeline.totalMs,
    shapes: kf.shapes,
    showGuides: false,
    cursor: { x: seg.cursorAt.x, y: seg.cursorAt.y, visible: false, pressed: false, clickRipple: null, kind: 'ew-resize' },
    snapIndicator: null,
    preview: null,
    activeStepId: null,
    activeTool: null,
    keyBadge: { key: '↔', label: `${seg.paramName} = ${kf.display}` },
    activeColumnIndex: null,
    loopProgress: null,
    scrubOverlay: { name: seg.paramName, value: kf.value, display: kf.display },
    caption: `Scrubbing ${seg.paramName} → ${kf.display}`,
    phase: timeMs >= timeline.totalMs ? 'done' : 'scrubbing',
  };
}
