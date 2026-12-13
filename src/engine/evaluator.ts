import { evaluateData } from './data';
import { describePointRef } from './describe';
import { buildKnownIdentifiers, evalColor, evalExpr, evalNum, evalString, type ExprScope } from './expr';
import {
  cloneShape,
  dist,
  getCanvasAnchor,
  getPointAlongShape,
  getShapeAnchor,
  getShapeAnchors,
  getShapeMeasurements,
  makeRectFromCorners,
  moveShapeInPlace,
  rotateShapeInPlace,
  scaleShapeInPlace,
} from './geometry';
import type {
  CircleShape,
  EvalResult,
  LineShape,
  LoopFrame,
  MagnetShape,
  PathShape,
  Picture,
  PictureInstanceShape,
  Point,
  PointRef,
  ResolvedStyle,
  Shape,
  ShapeStyle,
  Step,
  StepGesture,
  TextShape,
  TraceEntry,
} from './types';

const DEFAULT_FILL = 'rgba(0, 0, 0, 0.22)';
const DEFAULT_STROKE = 'rgba(0, 0, 0, 0.72)';
const MAX_LOOP_ITERATIONS = 500;
const MAX_NESTING_DEPTH = 4;

interface EvalContext {
  picture: Picture;
  allPictures: Record<string, Picture>;
  data: ReturnType<typeof evaluateData>;
  shapes: Shape[];
  /** Current live reference to each named shape (latest instance) */
  namedShapes: Map<string, Shape>;
  /** Previous iteration's instance of shapes created inside the current loop */
  previousShapes: Map<string, Shape>;
  /** Measurements of all named shapes so far */
  measurements: Record<string, number>;
  /** Cached known identifiers (rebuilt when measurements grow) */
  knownIdents: string[];
  trace: TraceEntry[];
  stepSnapshots: Record<string, Shape[]>;
  recordTrace: boolean;
  depth: number;
  instanceCounter: number;
}

function refreshMeasurements(ctx: EvalContext, shape: Shape) {
  const m = getShapeMeasurements(shape);
  let addedKey = false;
  for (const [k, v] of Object.entries(m)) {
    if (!(k in ctx.measurements)) addedKey = true;
    ctx.measurements[k] = v;
  }
  if (addedKey) {
    ctx.knownIdents = buildKnownIdentifiers({
      scalarNames: Object.keys(ctx.data.scalars),
      arrayNames: Object.keys(ctx.data.arrays),
      measurementNames: Object.keys(ctx.measurements),
    });
  }
}

function makeScope(ctx: EvalContext, loopStack: LoopFrame[]): ExprScope {
  const activeIter = loopStack.length > 0 ? loopStack[loopStack.length - 1].iteration - 1 : 0;
  return {
    values: ctx.data.scalars,
    arrays: ctx.data.arrays,
    columnCount: ctx.data.columnCount,
    index: activeIter,
    measurements: ctx.measurements,
  };
}

function resolvePointRef(ctx: EvalContext, ref: PointRef, scope: ExprScope): Point | null {
  switch (ref.kind) {
    case 'absolute':
      return {
        x: evalNum(ref.x, scope, ctx.knownIdents),
        y: evalNum(ref.y, scope, ctx.knownIdents),
      };
    case 'anchor': {
      if (ref.target === 'canvas') {
        return getCanvasAnchor(ref.anchor, ctx.picture.width, ctx.picture.height);
      }
      const shape = ref.previous ? ctx.previousShapes.get(ref.target) : ctx.namedShapes.get(ref.target);
      if (!shape) return null;
      return getShapeAnchor(shape, ref.anchor);
    }
    case 'along': {
      const shape = ref.previous ? ctx.previousShapes.get(ref.target) : ctx.namedShapes.get(ref.target);
      if (!shape) return null;
      const t = evalNum(ref.t, scope, ctx.knownIdents);
      return getPointAlongShape(shape, t);
    }
    case 'offset': {
      const base = resolvePointRef(ctx, ref.base, scope);
      if (!base) return null;
      return {
        x: base.x + evalNum(ref.dx, scope, ctx.knownIdents),
        y: base.y + evalNum(ref.dy, scope, ctx.knownIdents),
      };
    }
    case 'projected': {
      const fromPt = resolvePointRef(ctx, ref.from, scope);
      const toPt = resolvePointRef(ctx, ref.to, scope);
      if (!fromPt || !toPt) return null;
      if (ref.axis === 'vertical') {
        return { x: fromPt.x, y: toPt.y };
      }
      return { x: toPt.x, y: fromPt.y };
    }
  }
}

function resolveStyle(raw: ShapeStyle | undefined, kind: Shape['kind'], scope: ExprScope, knownIdents: string[]): ResolvedStyle {
  const defaultFill = kind === 'line' ? 'rgba(0, 0, 0, 0)' : kind === 'text' ? 'rgba(0, 0, 0, 0.9)' : DEFAULT_FILL;
  const defaultStroke = kind === 'text' ? 'rgba(0, 0, 0, 0)' : DEFAULT_STROKE;
  return {
    fillColor: evalColor(raw?.fillColor, defaultFill, scope, knownIdents),
    strokeColor: evalColor(raw?.strokeColor, defaultStroke, scope, knownIdents),
    lineWidth: raw?.lineWidth !== undefined ? Math.max(0, evalNum(raw.lineWidth, scope, knownIdents)) : 1,
    text: raw?.text !== undefined ? evalString(raw.text, scope, knownIdents) : kind === 'text' ? 'Hi!' : undefined,
    font: raw?.font !== undefined ? evalString(raw.font, scope, knownIdents) : kind === 'text' ? 'normal 28px Helvetica' : undefined,
    align: raw?.align ?? 'center',
  };
}

function recordStepTrace(
  ctx: EvalContext,
  stepId: string,
  loopStack: LoopFrame[],
  activeObjectName: string | null,
  gesture?: StepGesture
) {
  if (!ctx.recordTrace) return;
  const snap = ctx.shapes.map(cloneShape);
  ctx.stepSnapshots[stepId] = snap;
  ctx.trace.push({
    index: ctx.trace.length,
    stepId,
    loopStack: loopStack.map((f) => ({ ...f })),
    activeObjectName,
    shapes: snap,
    gesture,
  });
}

function pickFarthestAnchorPoint(shape: Shape, pivot: Point, axis: 'both' | 'x' | 'y'): Point {
  const anchors = getShapeAnchors(shape);
  let best = anchors[0]?.point ?? { x: pivot.x + 60, y: pivot.y };
  let bestScore = -1;
  for (const a of anchors) {
    const score =
      axis === 'x'
        ? Math.abs(a.point.x - pivot.x)
        : axis === 'y'
          ? Math.abs(a.point.y - pivot.y)
          : dist(pivot, a.point);
    if (score > bestScore) {
      bestScore = score;
      best = a.point;
    }
  }
  if (bestScore < 6) {
    return { x: pivot.x + (axis === 'y' ? 0 : 60), y: pivot.y + (axis === 'x' ? 0 : -60) };
  }
  return best;
}

function executeSteps(ctx: EvalContext, steps: Step[], loopStack: LoopFrame[], createdInCurrentLoop?: Set<string>) {
  for (const step of steps) {
    const scope = makeScope(ctx, loopStack);

    switch (step.type) {
      case 'draw-line': {
        const p1 = resolvePointRef(ctx, step.from, scope);
        const p2 = resolvePointRef(ctx, step.to, scope);
        if (!p1 || !p2) {
          recordStepTrace(ctx, step.id, loopStack, null);
          break;
        }
        const shape: LineShape = {
          kind: 'line',
          instanceId: `inst-${++ctx.instanceCounter}`,
          stepId: step.id,
          name: step.name,
          isGuide: !!step.isGuide,
          isClip: false,
          x1: p1.x,
          y1: p1.y,
          x2: p2.x,
          y2: p2.y,
          style: resolveStyle(step.style, 'line', scope, ctx.knownIdents),
          rawStyle: step.style,
        };
        ctx.shapes.push(shape);
        ctx.namedShapes.set(shape.name, shape);
        createdInCurrentLoop?.add(shape.name);
        refreshMeasurements(ctx, shape);
        recordStepTrace(
          ctx,
          step.id,
          loopStack,
          shape.name,
          ctx.recordTrace
            ? {
                kind: 'drag-line',
                tool: 'line',
                shortcut: 'x',
                from: p1,
                to: p2,
                fromLabel: describePointRef(step.from),
                toLabel: describePointRef(step.to),
                isGuide: !!step.isGuide,
              }
            : undefined
        );
        break;
      }

      case 'draw-rect': {
        const p1 = resolvePointRef(ctx, step.from, scope);
        const p2 = resolvePointRef(ctx, step.to, scope);
        if (!p1 || !p2) {
          recordStepTrace(ctx, step.id, loopStack, null);
          break;
        }
        const shape = makeRectFromCorners(
          {
            instanceId: `inst-${++ctx.instanceCounter}`,
            stepId: step.id,
            name: step.name,
            isGuide: !!step.isGuide,
            isClip: !!step.isClip,
            style: resolveStyle(step.style, 'rect', scope, ctx.knownIdents),
            rawStyle: step.style,
          },
          p1,
          p2,
          !!step.aroundCenter
        );
        ctx.shapes.push(shape);
        ctx.namedShapes.set(shape.name, shape);
        createdInCurrentLoop?.add(shape.name);
        refreshMeasurements(ctx, shape);
        recordStepTrace(
          ctx,
          step.id,
          loopStack,
          shape.name,
          ctx.recordTrace
            ? {
                kind: 'drag-rect',
                tool: 'rect',
                shortcut: 'r',
                from: p1,
                to: p2,
                aroundCenter: !!step.aroundCenter,
                fromLabel: describePointRef(step.from),
                toLabel: describePointRef(step.to),
                isGuide: !!step.isGuide,
              }
            : undefined
        );
        break;
      }

      case 'draw-circle': {
        const center = resolvePointRef(ctx, step.center, scope);
        if (!center) {
          recordStepTrace(ctx, step.id, loopStack, null);
          break;
        }
        let radius = 40;
        let rotation = 0;
        if (step.radiusExpr) {
          radius = Math.abs(evalNum(step.radiusExpr, scope, ctx.knownIdents));
        } else if (step.radiusRef) {
          const rp = resolvePointRef(ctx, step.radiusRef, scope);
          if (rp) {
            radius = dist(center, rp);
            rotation = Math.atan2(rp.y - center.y, rp.x - center.x);
          }
        }
        const shape: CircleShape = {
          kind: 'circle',
          instanceId: `inst-${++ctx.instanceCounter}`,
          stepId: step.id,
          name: step.name,
          isGuide: !!step.isGuide,
          isClip: !!step.isClip,
          cx: center.x,
          cy: center.y,
          radius,
          rotation,
          style: resolveStyle(step.style, 'circle', scope, ctx.knownIdents),
          rawStyle: step.style,
        };
        ctx.shapes.push(shape);
        ctx.namedShapes.set(shape.name, shape);
        createdInCurrentLoop?.add(shape.name);
        refreshMeasurements(ctx, shape);
        recordStepTrace(
          ctx,
          step.id,
          loopStack,
          shape.name,
          ctx.recordTrace
            ? {
                kind: 'drag-circle',
                tool: 'circle',
                shortcut: 'c',
                center,
                edge: { x: center.x + Math.cos(rotation) * radius, y: center.y + Math.sin(rotation) * radius },
                radius,
                centerLabel: describePointRef(step.center),
                edgeLabel: step.radiusRef ? describePointRef(step.radiusRef) : `${Math.round(radius)} px`,
                isGuide: !!step.isGuide,
              }
            : undefined
        );
        break;
      }

      case 'start-path': {
        const at = resolvePointRef(ctx, step.at, scope);
        if (!at) {
          recordStepTrace(ctx, step.id, loopStack, null);
          break;
        }
        const segments: PathShape['segments'] = [];
        if (step.to) {
          const to = resolvePointRef(ctx, step.to, scope);
          if (to) segments.push({ mode: 'line', to });
        }
        const shape: PathShape = {
          kind: 'path',
          instanceId: `inst-${++ctx.instanceCounter}`,
          stepId: step.id,
          name: step.name,
          isGuide: !!step.isGuide,
          isClip: !!step.isClip,
          start: at,
          segments,
          closed: false,
          style: resolveStyle(step.style, 'path', scope, ctx.knownIdents),
          rawStyle: step.style,
        };
        ctx.shapes.push(shape);
        ctx.namedShapes.set(shape.name, shape);
        createdInCurrentLoop?.add(shape.name);
        refreshMeasurements(ctx, shape);
        recordStepTrace(
          ctx,
          step.id,
          loopStack,
          shape.name,
          ctx.recordTrace
            ? {
                kind: 'path-start',
                tool: 'path',
                shortcut: 'a',
                at,
                to: segments[0]?.to,
                atLabel: describePointRef(step.at),
                toLabel: step.to ? describePointRef(step.to) : undefined,
              }
            : undefined
        );
        break;
      }

      case 'extend-path': {
        const target = ctx.namedShapes.get(step.target);
        const to = resolvePointRef(ctx, step.to, scope);
        if (target && target.kind === 'path' && to) {
          const prevPt = target.segments.length > 0 ? target.segments[target.segments.length - 1].to : target.start;
          const arcCenter = step.arcCenter ? resolvePointRef(ctx, step.arcCenter, scope) ?? undefined : undefined;
          target.segments.push({
            mode: step.mode,
            to,
            arcCenter,
            counterclockwise: step.counterclockwise,
          });
          refreshMeasurements(ctx, target);
          recordStepTrace(
            ctx,
            step.id,
            loopStack,
            target.name,
            ctx.recordTrace
              ? {
                  kind: 'path-extend',
                  tool: 'path',
                  shortcut: 'a',
                  mode: step.mode,
                  prev: { ...prevPt },
                  to: { ...to },
                  arcCenter: arcCenter ? { ...arcCenter } : undefined,
                  counterclockwise: step.counterclockwise,
                  toLabel: describePointRef(step.to),
                }
              : undefined
          );
        } else {
          recordStepTrace(ctx, step.id, loopStack, null);
        }
        break;
      }

      case 'close-path': {
        const target = ctx.namedShapes.get(step.target);
        if (target && target.kind === 'path') {
          target.closed = true;
          refreshMeasurements(ctx, target);
          recordStepTrace(
            ctx,
            step.id,
            loopStack,
            target.name,
            ctx.recordTrace
              ? {
                  kind: 'path-close',
                  tool: 'path',
                  shortcut: 'a',
                  at: { ...target.start },
                  label: `${target.name}'s start`,
                }
              : undefined
          );
        } else {
          recordStepTrace(ctx, step.id, loopStack, null);
        }
        break;
      }

      case 'move-control-point': {
        const target = ctx.namedShapes.get(step.target);
        const to = resolvePointRef(ctx, step.to, scope);
        if (target && target.kind === 'path' && to) {
          const seg = target.segments[step.segmentIndex];
          if (seg) {
            seg.mode = 'arc';
            seg.arcCenter = to;
            refreshMeasurements(ctx, target);
          }
          recordStepTrace(ctx, step.id, loopStack, target.name);
        } else {
          recordStepTrace(ctx, step.id, loopStack, null);
        }
        break;
      }

      case 'draw-text': {
        const p1 = resolvePointRef(ctx, step.from, scope);
        const p2 = resolvePointRef(ctx, step.to, scope);
        if (!p1 || !p2) {
          recordStepTrace(ctx, step.id, loopStack, null);
          break;
        }
        const shape: TextShape = {
          kind: 'text',
          instanceId: `inst-${++ctx.instanceCounter}`,
          stepId: step.id,
          name: step.name,
          isGuide: !!step.isGuide,
          isClip: false,
          x1: p1.x,
          y1: p1.y,
          x2: p2.x,
          y2: p2.y,
          style: resolveStyle(step.style, 'text', scope, ctx.knownIdents),
          rawStyle: step.style,
        };
        ctx.shapes.push(shape);
        ctx.namedShapes.set(shape.name, shape);
        createdInCurrentLoop?.add(shape.name);
        refreshMeasurements(ctx, shape);
        recordStepTrace(
          ctx,
          step.id,
          loopStack,
          shape.name,
          ctx.recordTrace
            ? {
                kind: 'drag-text',
                tool: 'text',
                shortcut: 't',
                from: p1,
                to: p2,
                text: shape.style.text ?? 'Hi!',
                fromLabel: describePointRef(step.from),
                toLabel: describePointRef(step.to),
              }
            : undefined
        );
        break;
      }

      case 'draw-magnet': {
        const at = resolvePointRef(ctx, step.at, scope);
        if (!at) {
          recordStepTrace(ctx, step.id, loopStack, null);
          break;
        }
        const shape: MagnetShape = {
          kind: 'magnet',
          instanceId: `inst-${++ctx.instanceCounter}`,
          stepId: step.id,
          name: step.name,
          isGuide: true,
          isClip: false,
          x: at.x,
          y: at.y,
          style: resolveStyle(undefined, 'magnet', scope, ctx.knownIdents),
        };
        ctx.shapes.push(shape);
        ctx.namedShapes.set(shape.name, shape);
        createdInCurrentLoop?.add(shape.name);
        refreshMeasurements(ctx, shape);
        recordStepTrace(
          ctx,
          step.id,
          loopStack,
          shape.name,
          ctx.recordTrace
            ? {
                kind: 'click-point',
                tool: 'magnet',
                shortcut: 'u',
                at,
                label: describePointRef(step.at),
              }
            : undefined
        );
        break;
      }

      case 'draw-picture': {
        const childPic = ctx.allPictures[step.pictureId];
        const p1 = resolvePointRef(ctx, step.from, scope);
        if (!childPic || !p1 || ctx.depth >= MAX_NESTING_DEPTH) {
          recordStepTrace(ctx, step.id, loopStack, null);
          break;
        }

        // Resolve expression overrides against outer picture's scope!
        const resolvedOverrides: Record<string, string> = {};
        if (step.overrides) {
          for (const [k, exprStr] of Object.entries(step.overrides)) {
            const val = evalExpr(exprStr, scope, ctx.knownIdents);
            if (Array.isArray(val)) {
              // Handled via arrayOverrides
            } else {
              resolvedOverrides[k] = typeof val === 'string' ? val : String(val);
            }
          }
        }
        const resolvedArrayOverrides: Record<string, number[]> = { ...(step.arrayOverrides ?? {}) };
        if (step.overrides) {
          for (const [k, exprStr] of Object.entries(step.overrides)) {
            const val = evalExpr(exprStr, scope, ctx.knownIdents);
            if (Array.isArray(val)) {
              resolvedArrayOverrides[k] = val;
            }
          }
        }

        const childEval = evaluatePicture(childPic, ctx.allPictures, {
          overrides: resolvedOverrides,
          arrayOverrides: resolvedArrayOverrides,
          recordTrace: false,
          depth: ctx.depth + 1,
        });

        let cx = p1.x;
        let cy = p1.y;
        let width = childPic.width;
        let height = childPic.height;

        if (step.placement === 'around') {
          const scale = step.scaleExpr ? Math.abs(evalNum(step.scaleExpr, scope, ctx.knownIdents)) : 0.15;
          width = childPic.width * scale;
          height = childPic.height * scale;
          cx = p1.x;
          cy = p1.y;
        } else if (step.to) {
          const p2 = resolvePointRef(ctx, step.to, scope);
          if (p2) {
            cx = (p1.x + p2.x) / 2;
            cy = (p1.y + p2.y) / 2;
            width = Math.abs(p2.x - p1.x);
            height = Math.abs(p2.y - p1.y);
          }
        }

        const shape: PictureInstanceShape = {
          kind: 'picture',
          instanceId: `inst-${++ctx.instanceCounter}`,
          stepId: step.id,
          name: step.name,
          pictureId: step.pictureId,
          isGuide: !!step.isGuide,
          isClip: false,
          cx,
          cy,
          width,
          height,
          rotation: 0,
          overrides: { ...(step.overrides ?? {}) },
          arrayOverrides: { ...(step.arrayOverrides ?? {}) },
          childShapes: childEval.finalShapes,
          childData: childEval.data,
          childWidth: childPic.width,
          childHeight: childPic.height,
          style: resolveStyle(undefined, 'picture', scope, ctx.knownIdents),
        };
        ctx.shapes.push(shape);
        ctx.namedShapes.set(shape.name, shape);
        createdInCurrentLoop?.add(shape.name);
        refreshMeasurements(ctx, shape);
        recordStepTrace(
          ctx,
          step.id,
          loopStack,
          shape.name,
          ctx.recordTrace
            ? {
                kind: 'drag-picture',
                tool: 'picture',
                shortcut: 'p',
                placement: step.placement,
                from: p1,
                to:
                  step.placement === 'box' && step.to
                    ? resolvePointRef(ctx, step.to, scope) ?? { x: cx + width / 2, y: cy + height / 2 }
                    : { x: cx + width / 2, y: cy + height / 2 },
                cx,
                cy,
                width,
                height,
                fromLabel: describePointRef(step.from),
                toLabel: step.to ? describePointRef(step.to) : `${Math.round((width / Math.max(1, childPic.width)) * 100)}%`,
              }
            : undefined
        );
        break;
      }

      case 'move': {
        const target = ctx.namedShapes.get(step.target);
        if (!target) {
          recordStepTrace(ctx, step.id, loopStack, null);
          break;
        }
        let gesture: StepGesture | undefined;
        if (step.mode === 'meet' && step.to) {
          const fromPt = getShapeAnchor(target, step.fromAnchor ?? 'center');
          const toPt = resolvePointRef(ctx, step.to, scope);
          if (toPt) {
            if (ctx.recordTrace) {
              gesture = {
                kind: 'drag-move',
                tool: 'move',
                shortcut: 'v',
                from: { ...fromPt },
                to: { ...toPt },
                targetName: target.name,
                toLabel: describePointRef(step.to),
              };
            }
            moveShapeInPlace(target, toPt.x - fromPt.x, toPt.y - fromPt.y);
            refreshMeasurements(ctx, target);
          }
        } else {
          const dx = step.dx ? evalNum(step.dx, scope, ctx.knownIdents) : 0;
          const dy = step.dy ? evalNum(step.dy, scope, ctx.knownIdents) : 0;
          const fromPt = getShapeAnchor(target, 'center');
          if (ctx.recordTrace) {
            gesture = {
              kind: 'drag-move',
              tool: 'move',
              shortcut: 'v',
              from: { ...fromPt },
              to: { x: fromPt.x + dx, y: fromPt.y + dy },
              targetName: target.name,
              toLabel: `${Math.round(dx)}px, ${Math.round(dy)}px`,
            };
          }
          moveShapeInPlace(target, dx, dy);
          refreshMeasurements(ctx, target);
        }
        recordStepTrace(ctx, step.id, loopStack, target.name, gesture);
        break;
      }

      case 'scale': {
        const target = ctx.namedShapes.get(step.target);
        const pivot = resolvePointRef(ctx, step.around, scope);
        if (target && pivot) {
          const factor = evalNum(step.factor, scope, ctx.knownIdents);
          const handleStart = ctx.recordTrace ? pickFarthestAnchorPoint(target, pivot, step.axis) : pivot;
          scaleShapeInPlace(target, pivot, step.axis, factor);
          refreshMeasurements(ctx, target);
          const handleEnd = ctx.recordTrace
            ? {
                x: pivot.x + (handleStart.x - pivot.x) * (step.axis === 'y' ? 1 : factor),
                y: pivot.y + (handleStart.y - pivot.y) * (step.axis === 'x' ? 1 : factor),
              }
            : pivot;
          recordStepTrace(
            ctx,
            step.id,
            loopStack,
            target.name,
            ctx.recordTrace
              ? {
                  kind: 'drag-scale',
                  tool: 'scale',
                  shortcut: 's',
                  pivot: { ...pivot },
                  handleStart: { ...handleStart },
                  handleEnd,
                  axis: step.axis,
                  factor,
                  targetName: target.name,
                }
              : undefined
          );
        } else {
          recordStepTrace(ctx, step.id, loopStack, null);
        }
        break;
      }

      case 'rotate': {
        const target = ctx.namedShapes.get(step.target);
        const pivot = resolvePointRef(ctx, step.around, scope);
        if (target && pivot) {
          const angleTurns = evalNum(step.angle, scope, ctx.knownIdents);
          const handleStart = ctx.recordTrace ? pickFarthestAnchorPoint(target, pivot, 'both') : pivot;
          const radius = ctx.recordTrace ? Math.max(24, dist(pivot, handleStart)) : 40;
          const startAngle = ctx.recordTrace ? Math.atan2(handleStart.y - pivot.y, handleStart.x - pivot.x) : 0;
          rotateShapeInPlace(target, pivot, angleTurns);
          refreshMeasurements(ctx, target);
          recordStepTrace(
            ctx,
            step.id,
            loopStack,
            target.name,
            ctx.recordTrace
              ? {
                  kind: 'drag-rotate',
                  tool: 'rotate',
                  shortcut: 'e',
                  pivot: { ...pivot },
                  radius,
                  startAngle,
                  deltaRad: angleTurns * Math.PI * 2,
                  targetName: target.name,
                }
              : undefined
          );
        } else {
          recordStepTrace(ctx, step.id, loopStack, null);
        }
        break;
      }

      case 'duplicate': {
        const source = ctx.namedShapes.get(step.source);
        if (source) {
          const dup = cloneShape(source);
          dup.instanceId = `inst-${++ctx.instanceCounter}`;
          dup.stepId = step.id;
          dup.name = step.name;
          ctx.shapes.push(dup);
          ctx.namedShapes.set(dup.name, dup);
          createdInCurrentLoop?.add(dup.name);
          refreshMeasurements(ctx, dup);
          recordStepTrace(
            ctx,
            step.id,
            loopStack,
            dup.name,
            ctx.recordTrace
              ? {
                  kind: 'click-point',
                  tool: 'move',
                  shortcut: 'd',
                  at: getShapeAnchor(dup, 'center'),
                  label: `duplicate ${source.name}`,
                }
              : undefined
          );
        } else {
          recordStepTrace(ctx, step.id, loopStack, null);
        }
        break;
      }

      case 'loop': {
        const fromVal = Math.round(evalNum(step.fromExpr, scope, ctx.knownIdents));
        const toVal = Math.round(evalNum(step.toExpr, scope, ctx.knownIdents));
        const start = Math.max(1, fromVal);
        const total = Math.max(0, Math.min(MAX_LOOP_ITERATIONS, toVal));
        const savedPrevious = new Map(ctx.previousShapes);
        ctx.previousShapes.clear();

        for (let iter = start; iter <= total; iter++) {
          const createdThisIter = new Set<string>();
          const nextStack = [...loopStack, { stepId: step.id, iteration: iter, total }];
          executeSteps(ctx, step.steps, nextStack, createdThisIter);

          // Store shapes created in this iteration as `previous <name>` for next iteration
          for (const name of createdThisIter) {
            const s = ctx.namedShapes.get(name);
            if (s) ctx.previousShapes.set(name, s);
          }
        }

        ctx.previousShapes = savedPrevious;
        if (ctx.recordTrace) {
          ctx.stepSnapshots[step.id] = ctx.shapes.map(cloneShape);
        }
        break;
      }

      case 'if': {
        const cond = evalNum(step.conditionExpr, scope, ctx.knownIdents);
        if (cond !== 0) {
          executeSteps(ctx, step.steps, loopStack, createdInCurrentLoop);
        }
        if (ctx.recordTrace) {
          ctx.stepSnapshots[step.id] = ctx.shapes.map(cloneShape);
        }
        break;
      }
    }
  }
}

export function evaluatePicture(
  picture: Picture,
  allPictures: Record<string, Picture>,
  options?: {
    overrides?: Record<string, string>;
    arrayOverrides?: Record<string, number[]>;
    recordTrace?: boolean;
    depth?: number;
  }
): EvalResult {
  const data = evaluateData(picture.scalars, picture.arrays, options?.overrides, options?.arrayOverrides);
  const knownIdents = buildKnownIdentifiers({
    scalarNames: Object.keys(data.scalars),
    arrayNames: Object.keys(data.arrays),
  });

  const ctx: EvalContext = {
    picture,
    allPictures,
    data,
    shapes: [],
    namedShapes: new Map(),
    previousShapes: new Map(),
    measurements: {},
    knownIdents,
    trace: [],
    stepSnapshots: {},
    recordTrace: options?.recordTrace ?? true,
    depth: options?.depth ?? 0,
    instanceCounter: 0,
  };

  executeSteps(ctx, picture.steps, []);

  return {
    data,
    finalShapes: ctx.shapes,
    trace: ctx.trace,
    stepSnapshots: ctx.stepSnapshots,
    measurements: ctx.measurements,
  };
}
