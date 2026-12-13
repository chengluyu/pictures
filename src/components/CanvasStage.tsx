import React, { useEffect, useMemo, useRef, useState } from 'react';
import { describeStep } from '../engine/describe';
import { buildKnownIdentifiers } from '../engine/expr';
import {
  dist,
  getShapeAnchor,
  getShapeAnchors,
  getShapeControlHandles,
  hitTestShape,
} from '../engine/geometry';
import { renderCanvas } from '../engine/render';
import { collectAllAnchors, findSnap, type SnapResult } from '../engine/snapping';
import { genId, nextUniqueName } from '../engine/stepTree';
import type {
  AnchorName,
  EvalResult,
  Picture,
  Point,
  PointRef,
  Shape,
  ShapeStyle,
  Step,
  ToolMode,
  TraceEntry,
} from '../engine/types';
import { ExprPillInput } from './ExprPillInput';
import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon, PlayIcon, SlidersIcon } from './Icons';
import { ObjectInspector } from './ObjectInspector';
import { ReplayDock } from './ReplayDock';
import { ReplayHudBadge, ReplaySvgLayer } from './ReplayOverlay';
import type { ReplayFrame, ReplayTimeline } from '../engine/replay';

interface CanvasStageProps {
  picture: Picture;
  allPictures: Record<string, Picture>;
  pictureNames: Record<string, string>;
  evalResult: EvalResult;
  displayedShapes: Shape[];
  showGuides: boolean;
  activeStep: Step | null;
  activeTraceEntry: TraceEntry | null;
  tool: ToolMode;
  selectedShapeName: string | null;
  onSelectShapeName: (name: string | null) => void;
  pathMode: 'line' | 'arc';
  activePathName: string | null;
  onSetActivePathName: (name: string | null) => void;
  stampPictureId: string | null;
  stampPlacement: 'around' | 'box';
  onAddStep: (step: Step) => void;
  onUpdateStepSlot: (stepId: string, slotKey: string, nextExpr: string) => void;
  onUpdateStyle: (stepId: string, patch: Partial<ShapeStyle>) => void;
  onUpdatePictureOverrides: (
    stepId: string,
    overrides: Record<string, string>,
    arrayOverrides: Record<string, number[]>
  ) => void;
  onToggleGuide: (stepId: string) => void;
  onToggleClip: (stepId: string) => void;
  onStepTrace: (delta: number) => void;
  onStepIteration: (delta: number) => void;
  replayTimeline: ReplayTimeline | null;
  replayFrame: ReplayFrame | null;
  replayPlaying: boolean;
  replaySpeed: number;
  onStartReplay: () => void;
  onToggleReplayPlay: () => void;
  onRestartReplay: () => void;
  onSeekReplay: (ms: number) => void;
  onChangeReplaySpeed: (speed: number) => void;
  onExitReplay: () => void;
}

interface DragState {
  tool: ToolMode;
  startPoint: Point;
  startSnap: SnapResult;
  currentPoint: Point;
  currentSnap: SnapResult;
  shiftKey: boolean;
  altKey: boolean;
  // For move / scale / rotate
  targetShape?: Shape;
  pivotPoint?: Point;
  pivotRef?: PointRef;
  grabAnchor?: AnchorName;
  initialDist?: number;
  initialAngle?: number;
}

export const CanvasStage: React.FC<CanvasStageProps> = ({
  picture,
  allPictures,
  pictureNames,
  evalResult,
  displayedShapes,
  showGuides,
  activeStep,
  activeTraceEntry,
  tool,
  selectedShapeName,
  onSelectShapeName,
  pathMode,
  activePathName,
  onSetActivePathName,
  stampPictureId,
  stampPlacement,
  onAddStep,
  onUpdateStepSlot,
  onUpdateStyle,
  onUpdatePictureOverrides,
  onToggleGuide,
  onToggleClip,
  onStepTrace,
  onStepIteration,
  replayTimeline,
  replayFrame,
  replayPlaying,
  replaySpeed,
  onStartReplay,
  onToggleReplayPlay,
  onRestartReplay,
  onSeekReplay,
  onChangeReplaySpeed,
  onExitReplay,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverSnap, setHoverSnap] = useState<SnapResult | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const knownIdents = useMemo(
    () =>
      buildKnownIdentifiers({
        scalarNames: picture.scalars.map((s) => s.name),
        arrayNames: picture.arrays.map((a) => a.name),
        measurementNames: Object.keys(evalResult.measurements),
      }),
    [picture.scalars, picture.arrays, evalResult.measurements]
  );

  // Latest instance of the selected shape
  const selectedShape = useMemo(() => {
    if (!selectedShapeName) return null;
    for (let i = displayedShapes.length - 1; i >= 0; i--) {
      if (displayedShapes[i].name === selectedShapeName) return displayedShapes[i];
    }
    return null;
  }, [displayedShapes, selectedShapeName]);

  // Close inspector when selected shape disappears
  useEffect(() => {
    if (!selectedShape) setInspectorOpen(false);
  }, [selectedShape]);

  const isReplaying = replayFrame !== null;
  const effectiveShapes = replayFrame ? replayFrame.shapes : displayedShapes;
  const effectiveShowGuides = replayFrame ? replayFrame.showGuides : showGuides;

  // Render high-DPI 2D canvas whenever displayedShapes or showGuides changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = picture.width * dpr;
    canvas.height = picture.height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    renderCanvas(ctx, effectiveShapes, {
      showGuides: effectiveShowGuides,
      width: picture.width,
      height: picture.height,
    });
    ctx.restore();
  }, [effectiveShapes, effectiveShowGuides, picture.width, picture.height]);

  const isDrawingTool = !isReplaying && tool !== 'move' && tool !== 'scale' && tool !== 'rotate';

  const snapCandidates = useMemo(() => {
    if (!isDrawingTool && !drag) return [];
    return collectAllAnchors(
      displayedShapes,
      picture.width,
      picture.height,
      drag?.targetShape?.name
    );
  }, [isDrawingTool, drag, displayedShapes, picture.width, picture.height]);

  const toCanvasPoint = (e: React.PointerEvent | React.MouseEvent): Point => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * picture.width,
      y: ((e.clientY - rect.top) / rect.height) * picture.height,
    };
  };

  const findTopShapeAt = (p: Point): Shape | null => {
    // Check non-guide shapes first, then guides
    for (let pass = 0; pass < 2; pass++) {
      for (let i = displayedShapes.length - 1; i >= 0; i--) {
        const s = displayedShapes[i];
        if (s.isGuide && !showGuides) continue;
        if (pass === 0 && s.isGuide) continue;
        if (pass === 1 && !s.isGuide) continue;
        if (hitTestShape(s, p, 9)) return s;
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (isReplaying) return;
    if (e.button !== 0) return;
    setInspectorOpen(false);
    const p = toCanvasPoint(e);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);

    // Path tool clicks immediately add/extend path without needing a drag
    if (tool === 'path') {
      const snap = findSnap(p, displayedShapes, picture.width, picture.height, { disableSnap: e.metaKey });
      if (!activePathName) {
        const name = nextUniqueName(picture.steps, 'path');
        onAddStep({
          id: genId('step'),
          type: 'start-path',
          name,
          at: snap.ref,
          style: {
            fillColor: 'rgba(0.25, 0.52, 0.92, 0.25)',
            strokeColor: 'rgba(0.1, 0.1, 0.1, 0.85)',
            lineWidth: '1.5',
          },
        });
        onSetActivePathName(name);
        onSelectShapeName(name);
      } else {
        // Find a natural arc center (canvas center or last circle center) when in arc mode
        let arcCenter: PointRef | undefined;
        if (pathMode === 'arc') {
          const lastCircle = [...displayedShapes].reverse().find((s) => s.kind === 'circle');
          arcCenter = lastCircle
            ? { kind: 'anchor', target: lastCircle.name, anchor: 'center' }
            : { kind: 'anchor', target: 'canvas', anchor: 'center' };
        }
        onAddStep({
          id: genId('step'),
          type: 'extend-path',
          target: activePathName,
          mode: pathMode,
          to: snap.ref,
          arcCenter,
        });
      }
      return;
    }

    // Magnet tool places a point on click
    if (tool === 'magnet') {
      const snap = findSnap(p, displayedShapes, picture.width, picture.height, { disableSnap: e.metaKey });
      const name = nextUniqueName(picture.steps, 'magnet');
      onAddStep({
        id: genId('step'),
        type: 'draw-magnet',
        name,
        at: snap.ref,
      });
      onSelectShapeName(name);
      return;
    }

    // Adjust tools (move, scale, rotate)
    if (tool === 'move' || tool === 'scale' || tool === 'rotate') {
      const hit = findTopShapeAt(p) ?? selectedShape;
      if (!hit) {
        onSelectShapeName(null);
        return;
      }
      onSelectShapeName(hit.name);

      // Find nearest anchor on the target shape to use as grabAnchor (move) or opposite pivot (scale/rotate)
      const shapeAnchors = getShapeAnchors(hit);
      let nearestAnchor = shapeAnchors[0];
      let nearestD = Infinity;
      for (const a of shapeAnchors) {
        const d = dist(p, a.point);
        if (d < nearestD) {
          nearestD = d;
          nearestAnchor = a;
        }
      }

      // Default pivot for scale & rotate
      let pivotAnchor: AnchorName = 'center';
      if (hit.kind === 'line') {
        pivotAnchor = 'start';
      } else if (tool === 'scale' && nearestAnchor && nearestD < 28) {
        const oppositeMap: Partial<Record<AnchorName, AnchorName>> = {
          'top-left': 'bottom-right',
          'bottom-right': 'top-left',
          'top-right': 'bottom-left',
          'bottom-left': 'top-right',
          top: 'bottom',
          bottom: 'top',
          left: 'right',
          right: 'left',
          end: 'start',
          start: 'end',
        };
        pivotAnchor = oppositeMap[nearestAnchor.anchor] ?? 'center';
      }

      const pivotPoint = getShapeAnchor(hit, pivotAnchor);
      const pivotRef: PointRef = { kind: 'anchor', target: hit.name, anchor: pivotAnchor };
      const startSnap: SnapResult = {
        point: p,
        ref: { kind: 'anchor', target: hit.name, anchor: nearestAnchor?.anchor ?? 'center' },
        label: `${hit.name}'s ${nearestAnchor?.anchor ?? 'center'}`,
        snapped: nearestD < 18,
      };

      setDrag({
        tool,
        startPoint: p,
        startSnap,
        currentPoint: p,
        currentSnap: startSnap,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        targetShape: hit,
        pivotPoint,
        pivotRef,
        grabAnchor: nearestD < 20 ? nearestAnchor.anchor : 'center',
        initialDist: Math.max(8, dist(pivotPoint, p)),
        initialAngle: Math.atan2(p.y - pivotPoint.y, p.x - pivotPoint.x),
      });
      return;
    }

    // Draw tools (line, rect, circle, text, picture)
    const startSnap = findSnap(p, displayedShapes, picture.width, picture.height, { disableSnap: e.metaKey });
    setDrag({
      tool,
      startPoint: startSnap.point,
      startSnap,
      currentPoint: startSnap.point,
      currentSnap: startSnap,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
    });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (isReplaying) return;
    const p = toCanvasPoint(e);

    if (!drag) {
      if (isDrawingTool) {
        const snap = findSnap(p, displayedShapes, picture.width, picture.height, { disableSnap: e.metaKey });
        setHoverSnap(snap);
      } else {
        setHoverSnap(null);
      }
      return;
    }

    let currentSnap: SnapResult;
    if (drag.tool === 'move' && drag.targetShape) {
      const dx = p.x - drag.startPoint.x;
      const dy = p.y - drag.startPoint.y;
      const grabPt = getShapeAnchor(drag.targetShape, drag.grabAnchor ?? 'center');
      const movedGrab = { x: grabPt.x + dx, y: grabPt.y + dy };
      currentSnap = findSnap(movedGrab, displayedShapes, picture.width, picture.height, {
        excludeName: drag.targetShape.name,
        disableSnap: e.metaKey,
      });
    } else if (drag.tool === 'scale' || drag.tool === 'rotate') {
      currentSnap = {
        point: p,
        ref: { kind: 'absolute', x: String(Math.round(p.x)), y: String(Math.round(p.y)) },
        label: '',
        snapped: false,
      };
    } else {
      currentSnap = findSnap(p, displayedShapes, picture.width, picture.height, {
        constrainFrom: { point: drag.startPoint, ref: drag.startSnap.ref },
        shiftKey: e.shiftKey,
        disableSnap: e.metaKey,
      });
    }

    setDrag((prev) =>
      prev
        ? {
            ...prev,
            currentPoint: p,
            currentSnap,
            shiftKey: e.shiftKey,
            altKey: e.altKey,
          }
        : null
    );
  };

  const handlePointerUp = () => {
    if (!drag) return;
    const d = drag;
    setDrag(null);

    const movedDist = dist(d.startPoint, d.currentPoint);

    // Drawing tools commit on release
    if (d.tool === 'line') {
      if (movedDist < 4) return;
      const name = nextUniqueName(picture.steps, 'line');
      onAddStep({
        id: genId('step'),
        type: 'draw-line',
        name,
        from: d.startSnap.ref,
        to: d.currentSnap.ref,
        style: { strokeColor: 'rgba(0, 0, 0, 0.78)', lineWidth: '1.5' },
      });
      onSelectShapeName(name);
      return;
    }

    if (d.tool === 'rect') {
      if (movedDist < 4) return;
      const name = nextUniqueName(picture.steps, 'rect');
      onAddStep({
        id: genId('step'),
        type: 'draw-rect',
        name,
        from: d.startSnap.ref,
        to: d.currentSnap.ref,
        aroundCenter: d.altKey || undefined,
        style: {
          fillColor: 'rgba(0, 0, 0, 0.22)',
          strokeColor: 'rgba(0, 0, 0, 0.72)',
          lineWidth: '1',
        },
      });
      onSelectShapeName(name);
      return;
    }

    if (d.tool === 'circle') {
      if (movedDist < 4) return;
      const name = nextUniqueName(picture.steps, 'circle');
      const r = dist(d.startPoint, d.currentSnap.point);
      onAddStep({
        id: genId('step'),
        type: 'draw-circle',
        name,
        center: d.startSnap.ref,
        radiusRef: d.currentSnap.snapped ? d.currentSnap.ref : undefined,
        radiusExpr: d.currentSnap.snapped ? undefined : String(Math.round(r)),
        style: {
          fillColor: 'rgba(0, 0, 0, 0.22)',
          strokeColor: 'rgba(0, 0, 0, 0.72)',
          lineWidth: '1',
        },
      });
      onSelectShapeName(name);
      return;
    }

    if (d.tool === 'text') {
      if (movedDist < 4) return;
      const name = nextUniqueName(picture.steps, 'text');
      onAddStep({
        id: genId('step'),
        type: 'draw-text',
        name,
        from: d.startSnap.ref,
        to: d.currentSnap.ref,
        style: {
          text: '"Hi!"',
          fillColor: 'rgba(0, 0, 0, 0.88)',
          font: '"normal 24px Helvetica"',
          align: 'center',
        },
      });
      onSelectShapeName(name);
      return;
    }

    if (d.tool === 'picture') {
      if (!stampPictureId) return;
      const baseName = pictureNames[stampPictureId] ?? 'picture';
      const name = nextUniqueName(picture.steps, baseName);
      if (stampPlacement === 'around') {
        const scale = movedDist < 6 ? 0.15 : Math.max(0.03, Number(((movedDist * 2) / picture.width).toFixed(3)));
        onAddStep({
          id: genId('step'),
          type: 'draw-picture',
          name,
          pictureId: stampPictureId,
          placement: 'around',
          from: d.startSnap.ref,
          scaleExpr: String(scale),
        });
      } else {
        if (movedDist < 6) return;
        onAddStep({
          id: genId('step'),
          type: 'draw-picture',
          name,
          pictureId: stampPictureId,
          placement: 'box',
          from: d.startSnap.ref,
          to: d.currentSnap.ref,
        });
      }
      onSelectShapeName(name);
      return;
    }

    // Adjust tools
    if (d.tool === 'move' && d.targetShape) {
      if (movedDist < 3) return;
      if (d.currentSnap.snapped) {
        onAddStep({
          id: genId('step'),
          type: 'move',
          target: d.targetShape.name,
          mode: 'meet',
          fromAnchor: d.grabAnchor ?? 'center',
          to: d.currentSnap.ref,
        });
      } else {
        let dx = Math.round(d.currentPoint.x - d.startPoint.x);
        let dy = Math.round(d.currentPoint.y - d.startPoint.y);
        if (d.shiftKey) {
          if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        onAddStep({
          id: genId('step'),
          type: 'move',
          target: d.targetShape.name,
          mode: 'delta',
          dx: String(dx),
          dy: String(dy),
        });
      }
      return;
    }

    if (d.tool === 'scale' && d.targetShape && d.pivotPoint && d.pivotRef) {
      if (movedDist < 3) return;
      let axis: 'both' | 'x' | 'y' = 'both';
      if (d.grabAnchor === 'left' || d.grabAnchor === 'right') axis = 'x';
      else if (d.grabAnchor === 'top' || d.grabAnchor === 'bottom') axis = 'y';
      else if (d.shiftKey) {
        axis = Math.abs(d.currentPoint.x - d.startPoint.x) >= Math.abs(d.currentPoint.y - d.startPoint.y) ? 'x' : 'y';
      }

      let factor: number;
      if (axis === 'x') {
        const initX = Math.max(8, Math.abs(d.startPoint.x - d.pivotPoint.x));
        factor = Math.abs(d.currentPoint.x - d.pivotPoint.x) / initX;
      } else if (axis === 'y') {
        const initY = Math.max(8, Math.abs(d.startPoint.y - d.pivotPoint.y));
        factor = Math.abs(d.currentPoint.y - d.pivotPoint.y) / initY;
      } else {
        factor = dist(d.pivotPoint, d.currentPoint) / Math.max(8, d.initialDist ?? 20);
      }

      onAddStep({
        id: genId('step'),
        type: 'scale',
        target: d.targetShape.name,
        around: d.pivotRef,
        axis,
        factor: String(Number(Math.max(0.02, factor).toFixed(3))),
      });
      return;
    }

    if (d.tool === 'rotate' && d.targetShape && d.pivotPoint && d.pivotRef) {
      if (movedDist < 3) return;
      const curAngle = Math.atan2(d.currentPoint.y - d.pivotPoint.y, d.currentPoint.x - d.pivotPoint.x);
      let deltaRad = curAngle - (d.initialAngle ?? 0);
      while (deltaRad > Math.PI) deltaRad -= Math.PI * 2;
      while (deltaRad < -Math.PI) deltaRad += Math.PI * 2;
      let turns = deltaRad / (Math.PI * 2);
      if (d.shiftKey) {
        // Snap to 1/24th of a turn (15 deg)
        turns = Math.round(turns * 24) / 24;
      }
      onAddStep({
        id: genId('step'),
        type: 'rotate',
        target: d.targetShape.name,
        around: d.pivotRef,
        angle: String(Number(turns.toFixed(3))),
      });
    }
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    if (isReplaying) return;
    const p = toCanvasPoint(e);
    const hit = findTopShapeAt(p);
    if (hit) {
      onSelectShapeName(hit.name);
      setInspectorOpen(true);
    }
  };

  // Compute live rubber-band preview text & graphics
  const livePreview = useMemo(() => {
    if (!drag) return null;
    if (drag.tool === 'line') {
      return {
        label: `Draw line from ${drag.startSnap.label} to ${drag.currentSnap.label}`,
        svg: (
          <line
            x1={drag.startPoint.x}
            y1={drag.startPoint.y}
            x2={drag.currentSnap.point.x}
            y2={drag.currentSnap.point.y}
            stroke="#f59e0b"
            strokeWidth={2}
            strokeDasharray="4 3"
          />
        ),
      };
    }
    if (drag.tool === 'rect' || (drag.tool === 'picture' && stampPlacement === 'box')) {
      const p1 = drag.startPoint;
      const p2 = drag.currentSnap.point;
      const x = drag.altKey ? p1.x - Math.abs(p2.x - p1.x) : Math.min(p1.x, p2.x);
      const y = drag.altKey ? p1.y - Math.abs(p2.y - p1.y) : Math.min(p1.y, p2.y);
      const w = drag.altKey ? Math.abs(p2.x - p1.x) * 2 : Math.abs(p2.x - p1.x);
      const h = drag.altKey ? Math.abs(p2.y - p1.y) * 2 : Math.abs(p2.y - p1.y);
      return {
        label: `Draw ${drag.tool} from ${drag.startSnap.label} to ${drag.currentSnap.label}`,
        svg: (
          <rect
            x={x}
            y={y}
            width={w}
            height={h}
            fill="rgba(245, 158, 11, 0.1)"
            stroke="#f59e0b"
            strokeWidth={1.8}
            strokeDasharray="4 3"
          />
        ),
      };
    }
    if (drag.tool === 'circle') {
      const r = dist(drag.startPoint, drag.currentSnap.point);
      return {
        label: `Draw circle around ${drag.startSnap.label}, ${Math.round(r)} px radius`,
        svg: (
          <circle
            cx={drag.startPoint.x}
            cy={drag.startPoint.y}
            r={r}
            fill="rgba(245, 158, 11, 0.08)"
            stroke="#f59e0b"
            strokeWidth={1.8}
            strokeDasharray="4 3"
          />
        ),
      };
    }
    if (drag.tool === 'text') {
      return {
        label: `Draw text from ${drag.startSnap.label} to ${drag.currentSnap.label}`,
        svg: (
          <g>
            <line
              x1={drag.startPoint.x}
              y1={drag.startPoint.y}
              x2={drag.currentSnap.point.x}
              y2={drag.currentSnap.point.y}
              stroke="#3b82f6"
              strokeWidth={1.5}
              strokeDasharray="3 2"
            />
            <text
              x={(drag.startPoint.x + drag.currentSnap.point.x) / 2}
              y={(drag.startPoint.y + drag.currentSnap.point.y) / 2 - 4}
              textAnchor="middle"
              fontSize={20}
              fill="rgba(0,0,0,0.45)"
            >
              Hi!
            </text>
          </g>
        ),
      };
    }
    if (drag.tool === 'move' && drag.targetShape) {
      const dx = Math.round(drag.currentPoint.x - drag.startPoint.x);
      const dy = Math.round(drag.currentPoint.y - drag.startPoint.y);
      return {
        label: drag.currentSnap.snapped
          ? `Move ${drag.targetShape.name} so ${drag.targetShape.name}'s ${drag.grabAnchor} meets ${drag.currentSnap.label}`
          : `Move ${drag.targetShape.name}, ${dx} px horizontally, ${dy} px vertically`,
        svg: (
          <line
            x1={drag.startPoint.x}
            y1={drag.startPoint.y}
            x2={drag.currentSnap.snapped ? drag.currentSnap.point.x : drag.currentPoint.x}
            y2={drag.currentSnap.snapped ? drag.currentSnap.point.y : drag.currentPoint.y}
            stroke="#3b82f6"
            strokeWidth={1.8}
            strokeDasharray="4 3"
          />
        ),
      };
    }
    if (drag.tool === 'scale' && drag.targetShape && drag.pivotPoint) {
      const ratio = dist(drag.pivotPoint, drag.currentPoint) / Math.max(8, drag.initialDist ?? 20);
      return {
        label: `Scale ${drag.targetShape.name} around pivot by ${(ratio * 100).toFixed(1)}%`,
        svg: (
          <g>
            <circle cx={drag.pivotPoint.x} cy={drag.pivotPoint.y} r={5} fill="#ef4444" />
            <line
              x1={drag.pivotPoint.x}
              y1={drag.pivotPoint.y}
              x2={drag.currentPoint.x}
              y2={drag.currentPoint.y}
              stroke="#ef4444"
              strokeWidth={1.5}
              strokeDasharray="4 3"
            />
          </g>
        ),
      };
    }
    if (drag.tool === 'rotate' && drag.targetShape && drag.pivotPoint) {
      const curAngle = Math.atan2(drag.currentPoint.y - drag.pivotPoint.y, drag.currentPoint.x - drag.pivotPoint.x);
      let deltaRad = curAngle - (drag.initialAngle ?? 0);
      while (deltaRad > Math.PI) deltaRad -= Math.PI * 2;
      while (deltaRad < -Math.PI) deltaRad += Math.PI * 2;
      const turns = deltaRad / (Math.PI * 2);
      return {
        label: `Rotate ${drag.targetShape.name} around pivot by ${(turns * 100).toFixed(1)}% (${(turns * 360).toFixed(0)}°)`,
        svg: (
          <g>
            <circle cx={drag.pivotPoint.x} cy={drag.pivotPoint.y} r={5} fill="#8b5cf6" />
            <line
              x1={drag.pivotPoint.x}
              y1={drag.pivotPoint.y}
              x2={drag.currentPoint.x}
              y2={drag.currentPoint.y}
              stroke="#8b5cf6"
              strokeWidth={1.8}
            />
          </g>
        ),
      };
    }
    return null;
  }, [drag, stampPlacement]);

  const activeDesc = useMemo(
    () => (activeStep ? describeStep(activeStep, pictureNames) : null),
    [activeStep, pictureNames]
  );

  const selectedHandles = selectedShape && showGuides ? getShapeControlHandles(selectedShape) : [];
  const inspectorAnchor = selectedShape ? getShapeAnchor(selectedShape, 'center') : { x: 320, y: 240 };

  const activeLoopFrame =
    activeTraceEntry && activeTraceEntry.loopStack.length > 0
      ? activeTraceEntry.loopStack[activeTraceEntry.loopStack.length - 1]
      : null;

  return (
    <main className="canvas-stage">
      {/* Top natural-language step formula bar */}
      <div className="step-formula-bar">
        {replayFrame ? (
          <div className="formula-sentence replay-caption">{replayFrame.caption}</div>
        ) : livePreview ? (
          <div className="formula-sentence live">{livePreview.label}</div>
        ) : activeDesc && activeStep ? (
          <div className="formula-sentence">
            {activeDesc.parts.map((part, idx) => {
              if (part.kind === 'text') return <span key={idx}>{part.text}</span>;
              if (part.kind === 'object') {
                return (
                  <span
                    key={idx}
                    className="formula-object-highlight"
                    onClick={() => onSelectShapeName(part.name)}
                    title="Select shape"
                  >
                    {part.name}
                  </span>
                );
              }
              return (
                <ExprPillInput
                  key={idx}
                  expr={part.slot.expr}
                  knownIdents={knownIdents}
                  isPercent={part.slot.isPercent}
                  unit={part.slot.unit}
                  onChange={(next) => onUpdateStepSlot(activeStep.id, part.slot.key, next)}
                />
              );
            })}
          </div>
        ) : (
          <div className="formula-sentence muted">
            {picture.steps.length === 0
              ? 'Select a drawing tool on the right (or press X, R, C, A, T, P) to start drawing.'
              : 'Viewing final picture (guides hidden). Click Replay, select a step, or double-click a shape.'}
          </div>
        )}

        {/* Trace stepping & Replay controls */}
        <div className="trace-controls">
          {replayFrame ? (
            replayFrame.loopProgress && (
              <span className="loop-badge">
                Iter {replayFrame.loopProgress.iteration} / {replayFrame.loopProgress.total}
              </span>
            )
          ) : (
            <>
              {activeLoopFrame && (
                <span className="loop-badge">
                  Iter {activeLoopFrame.iteration} / {activeLoopFrame.total}
                </span>
              )}
              {picture.steps.length > 0 && (
                <button
                  className="trace-btn replay-trigger-btn"
                  onClick={onStartReplay}
                  title="Watch animated demonstrator cursor & click replay of this picture"
                >
                  <PlayIcon size={10} />
                  <span>Replay</span>
                </button>
              )}
              {selectedShape && (
                <button
                  className={`trace-btn inspect-btn ${inspectorOpen ? 'active' : ''}`}
                  onClick={() => setInspectorOpen((o) => !o)}
                  title="Inspect shape properties & measurements (or double-click shape)"
                >
                  <SlidersIcon size={11} />
                  <span>{selectedShape.name}</span>
                </button>
              )}
              <div className="trace-nav-group" title="Step execution trace (↑/↓) or loop iteration (←/→)">
                <button className="trace-btn icon-only" onClick={() => onStepTrace(-1)} aria-label="Previous step">
                  <ArrowUpIcon size={12} />
                </button>
                <button className="trace-btn icon-only" onClick={() => onStepTrace(1)} aria-label="Next step">
                  <ArrowDownIcon size={12} />
                </button>
                {activeLoopFrame && (
                  <>
                    <button className="trace-btn icon-only" onClick={() => onStepIteration(-1)} aria-label="Previous iteration">
                      <ArrowLeftIcon size={12} />
                    </button>
                    <button className="trace-btn icon-only" onClick={() => onStepIteration(1)} aria-label="Next iteration">
                      <ArrowRightIcon size={12} />
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* 640x480 Canvas card */}
      <div className="canvas-outer">
        <div
          className={`canvas-card ${isReplaying ? 'replaying' : `tool-${tool}`}`}
          style={{ aspectRatio: `${picture.width} / ${picture.height}`, maxWidth: picture.width }}
        >
          <canvas
            ref={canvasRef}
            style={{ width: '100%', height: '100%', display: 'block' }}
          />

          <svg
            ref={svgRef}
            className="canvas-overlay"
            viewBox={`0 0 ${picture.width} ${picture.height}`}
            width="100%"
            height="100%"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => setHoverSnap(null)}
            onDoubleClick={handleDoubleClick}
          >
            {replayFrame ? (
              <ReplaySvgLayer
                frame={replayFrame}
                canvasWidth={picture.width}
                canvasHeight={picture.height}
              />
            ) : (
              <>
                {/* Yellow snap dots when drawing or dragging */}
                {snapCandidates.map((a, i) => (
                  <circle
                    key={`${a.target}-${a.anchor}-${a.previous ? 'p' : 'c'}-${i}`}
                    cx={a.point.x}
                    cy={a.point.y}
                    r={3.5}
                    className="snap-dot"
                  />
                ))}

                {/* Highlighted active snap target */}
                {(drag?.currentSnap.snapped ? drag.currentSnap : hoverSnap?.snapped ? hoverSnap : null) && (() => {
                  const s = drag?.currentSnap.snapped ? drag.currentSnap : hoverSnap!;
                  return (
                    <g className="snap-active-group">
                      <circle cx={s.point.x} cy={s.point.y} r={6.5} className="snap-ring" />
                      <circle cx={s.point.x} cy={s.point.y} r={3.5} className="snap-dot-active" />
                      <g transform={`translate(${Math.min(picture.width - 150, s.point.x + 10)}, ${Math.max(18, s.point.y - 10)})`}>
                        <rect x={-4} y={-12} width={Math.max(60, s.label.length * 6.4 + 8)} height={16} rx={3} fill="rgba(255, 246, 200, 0.94)" stroke="#d97706" strokeWidth={0.8} />
                        <text x={0} y={0} fontSize={10.5} fill="#78350f" fontFamily="system-ui, sans-serif">
                          {s.label}
                        </text>
                      </g>
                    </g>
                  );
                })()}

                {/* Live rubber-band preview */}
                {livePreview?.svg}

                {/* Selection handles (blue for shapes, yellow for embedded pictures) */}
                {selectedHandles.map((h) => (
                  <circle
                    key={h.id}
                    cx={h.point.x}
                    cy={h.point.y}
                    r={h.kind === 'control' ? 4.5 : 4.2}
                    className={`handle-dot handle-${h.kind}`}
                  />
                ))}
              </>
            )}
          </svg>

          {/* Replay keystroke / parameter scrub HUD */}
          {replayFrame && <ReplayHudBadge frame={replayFrame} />}

          {/* Floating Object Inspector Popover (double-click any shape) */}
          {!isReplaying && inspectorOpen && selectedShape && (
            <ObjectInspector
              shape={selectedShape}
              anchorX={inspectorAnchor.x}
              anchorY={inspectorAnchor.y}
              canvasWidth={picture.width}
              canvasHeight={picture.height}
              knownIdents={knownIdents}
              allPictures={allPictures}
              onUpdateStyle={onUpdateStyle}
              onUpdatePictureOverrides={onUpdatePictureOverrides}
              onToggleGuide={onToggleGuide}
              onToggleClip={onToggleClip}
              onClose={() => setInspectorOpen(false)}
            />
          )}
        </div>

        {/* Sleek Replay playback dock right under the canvas card */}
        {replayTimeline && replayFrame && (
          <ReplayDock
            timeline={replayTimeline}
            timeMs={replayFrame.timeMs}
            playing={replayPlaying}
            speed={replaySpeed}
            onTogglePlay={onToggleReplayPlay}
            onRestart={onRestartReplay}
            onSeek={onSeekReplay}
            onChangeSpeed={onChangeReplaySpeed}
            onExit={onExitReplay}
          />
        )}
      </div>
    </main>
  );
};
