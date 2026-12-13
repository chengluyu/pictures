export type Value = number | string | number[];

export interface ScalarVar {
  id: string;
  name: string;
  expr: string;
  kind?: 'number' | 'color' | 'text';
}

export interface ArrayVar {
  id: string;
  name: string;
  mode: 'values' | 'formula';
  values: number[];
  expr?: string;
}

export interface ExposedMeasurement {
  id: string;
  name: string;
  expr: string;
}

export type AnchorName =
  | 'top-left'
  | 'top'
  | 'top-right'
  | 'left'
  | 'center'
  | 'right'
  | 'bottom-left'
  | 'bottom'
  | 'bottom-right'
  | 'start'
  | 'end'
  | 'radius'
  | 'position';

export type PointRef =
  | {
      kind: 'anchor';
      target: string; // 'canvas' or shape name
      anchor: AnchorName;
      previous?: boolean;
    }
  | {
      kind: 'along';
      target: string;
      t: string; // Expr evaluating to fraction (0..1)
      previous?: boolean;
    }
  | {
      kind: 'offset';
      base: PointRef;
      dx: string; // Expr in px
      dy: string; // Expr in px
    }
  | {
      kind: 'projected';
      from: PointRef;
      to: PointRef;
      axis: 'vertical' | 'horizontal';
    }
  | {
      kind: 'absolute';
      x: string;
      y: string;
    };

export interface ShapeStyle {
  fillColor?: string; // Expr or CSS color
  strokeColor?: string; // Expr or CSS color
  lineWidth?: string; // Expr
  text?: string; // Expr
  font?: string; // Expr
  align?: 'left' | 'center' | 'right';
}

export type Step =
  | {
      id: string;
      type: 'draw-line';
      name: string;
      from: PointRef;
      to: PointRef;
      style?: ShapeStyle;
      isGuide?: boolean;
    }
  | {
      id: string;
      type: 'draw-rect';
      name: string;
      from: PointRef;
      to: PointRef;
      aroundCenter?: boolean;
      style?: ShapeStyle;
      isGuide?: boolean;
      isClip?: boolean;
    }
  | {
      id: string;
      type: 'draw-circle';
      name: string;
      center: PointRef;
      radiusRef?: PointRef;
      radiusExpr?: string;
      style?: ShapeStyle;
      isGuide?: boolean;
      isClip?: boolean;
    }
  | {
      id: string;
      type: 'start-path';
      name: string;
      at: PointRef;
      to?: PointRef;
      style?: ShapeStyle;
      isGuide?: boolean;
      isClip?: boolean;
    }
  | {
      id: string;
      type: 'extend-path';
      target: string;
      mode: 'line' | 'arc';
      to: PointRef;
      arcCenter?: PointRef;
      counterclockwise?: boolean;
    }
  | {
      id: string;
      type: 'close-path';
      target: string;
    }
  | {
      id: string;
      type: 'move-control-point';
      target: string;
      segmentIndex: number;
      to: PointRef;
    }
  | {
      id: string;
      type: 'draw-text';
      name: string;
      from: PointRef;
      to: PointRef;
      style?: ShapeStyle;
      isGuide?: boolean;
    }
  | {
      id: string;
      type: 'draw-magnet';
      name: string;
      at: PointRef;
    }
  | {
      id: string;
      type: 'draw-picture';
      name: string;
      pictureId: string;
      placement: 'box' | 'around';
      from: PointRef;
      to?: PointRef;
      scaleExpr?: string;
      overrides?: Record<string, string>;
      arrayOverrides?: Record<string, number[]>;
      isGuide?: boolean;
    }
  | {
      id: string;
      type: 'move';
      target: string;
      mode: 'delta' | 'meet';
      dx?: string;
      dy?: string;
      fromAnchor?: AnchorName;
      to?: PointRef;
    }
  | {
      id: string;
      type: 'scale';
      target: string;
      around: PointRef;
      axis: 'both' | 'x' | 'y';
      factor: string; // Expr (fraction, e.g. 0.552 or panels / 500)
    }
  | {
      id: string;
      type: 'rotate';
      target: string;
      around: PointRef;
      angle: string; // Expr in turns (1.0 = 360deg, 0.25 = 90deg)
    }
  | {
      id: string;
      type: 'duplicate';
      source: string;
      name: string;
    }
  | {
      id: string;
      type: 'loop';
      fromExpr: string;
      toExpr: string;
      steps: Step[];
    }
  | {
      id: string;
      type: 'if';
      conditionExpr: string;
      steps: Step[];
    };

export interface Picture {
  id: string;
  name: string;
  width: number;
  height: number;
  scalars: ScalarVar[];
  arrays: ArrayVar[];
  steps: Step[];
  exposedMeasurements: ExposedMeasurement[];
}

export interface Workspace {
  id: string;
  label: string;
  title: string;
  pictures: Picture[];
  activePictureId: string;
}

export interface Point {
  x: number;
  y: number;
}

export interface PathSegment {
  mode: 'line' | 'arc';
  to: Point;
  arcCenter?: Point;
  counterclockwise?: boolean;
}

export interface ResolvedStyle {
  fillColor: string;
  strokeColor: string;
  lineWidth: number;
  text?: string;
  font?: string;
  align?: 'left' | 'center' | 'right';
}

export interface BaseShape {
  instanceId: string;
  stepId: string;
  name: string;
  isGuide: boolean;
  isClip: boolean;
  style: ResolvedStyle;
  rawStyle?: ShapeStyle;
}

export interface LineShape extends BaseShape {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface RectShape extends BaseShape {
  kind: 'rect';
  // Stored as 4 corners or center/w/h/rotation so arbitrary rotations & scaling work cleanly
  cx: number;
  cy: number;
  width: number;
  height: number;
  rotation: number; // radians
}

export interface CircleShape extends BaseShape {
  kind: 'circle';
  cx: number;
  cy: number;
  radius: number;
  rotation: number; // radians, tracks radius anchor angle
}

export interface PathShape extends BaseShape {
  kind: 'path';
  start: Point;
  segments: PathSegment[];
  closed: boolean;
}

export interface TextShape extends BaseShape {
  kind: 'text';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface MagnetShape extends BaseShape {
  kind: 'magnet';
  x: number;
  y: number;
}

export interface PictureInstanceShape extends BaseShape {
  kind: 'picture';
  pictureId: string;
  cx: number;
  cy: number;
  width: number;
  height: number;
  rotation: number; // radians
  overrides: Record<string, string>;
  arrayOverrides: Record<string, number[]>;
  childShapes: Shape[];
  childData: EvaluatedData;
  childWidth: number;
  childHeight: number;
}

export type Shape =
  | LineShape
  | RectShape
  | CircleShape
  | PathShape
  | TextShape
  | MagnetShape
  | PictureInstanceShape;

export interface EvaluatedData {
  scalars: Record<string, Value>;
  arrays: Record<string, number[]>;
  columnCount: number;
  errors: Record<string, string>;
}

export interface LoopFrame {
  stepId: string;
  iteration: number; // 1-based
  total: number;
}

export type StepGesture =
  | {
      kind: 'drag-line';
      tool: 'line';
      shortcut: string;
      from: Point;
      to: Point;
      fromLabel: string;
      toLabel: string;
      isGuide?: boolean;
    }
  | {
      kind: 'drag-rect';
      tool: 'rect';
      shortcut: string;
      from: Point;
      to: Point;
      aroundCenter?: boolean;
      fromLabel: string;
      toLabel: string;
      isGuide?: boolean;
    }
  | {
      kind: 'drag-circle';
      tool: 'circle';
      shortcut: string;
      center: Point;
      edge: Point;
      radius: number;
      centerLabel: string;
      edgeLabel: string;
      isGuide?: boolean;
    }
  | {
      kind: 'path-start';
      tool: 'path';
      shortcut: string;
      at: Point;
      to?: Point;
      atLabel: string;
      toLabel?: string;
    }
  | {
      kind: 'path-extend';
      tool: 'path';
      shortcut: string;
      mode: 'line' | 'arc';
      prev: Point;
      to: Point;
      arcCenter?: Point;
      counterclockwise?: boolean;
      toLabel: string;
    }
  | {
      kind: 'path-close';
      tool: 'path';
      shortcut: string;
      at: Point;
      label: string;
    }
  | {
      kind: 'drag-text';
      tool: 'text';
      shortcut: string;
      from: Point;
      to: Point;
      text: string;
      fromLabel: string;
      toLabel: string;
    }
  | {
      kind: 'click-point';
      tool: ToolMode;
      shortcut: string;
      at: Point;
      label: string;
    }
  | {
      kind: 'drag-picture';
      tool: 'picture';
      shortcut: string;
      placement: 'box' | 'around';
      from: Point;
      to: Point;
      cx: number;
      cy: number;
      width: number;
      height: number;
      fromLabel: string;
      toLabel: string;
    }
  | {
      kind: 'drag-move';
      tool: 'move';
      shortcut: string;
      from: Point;
      to: Point;
      targetName: string;
      toLabel: string;
    }
  | {
      kind: 'drag-scale';
      tool: 'scale';
      shortcut: string;
      pivot: Point;
      handleStart: Point;
      handleEnd: Point;
      axis: 'both' | 'x' | 'y';
      factor: number;
      targetName: string;
    }
  | {
      kind: 'drag-rotate';
      tool: 'rotate';
      shortcut: string;
      pivot: Point;
      radius: number;
      startAngle: number;
      deltaRad: number;
      targetName: string;
    };

export interface TraceEntry {
  index: number;
  stepId: string;
  loopStack: LoopFrame[];
  activeObjectName: string | null;
  shapes: Shape[];
  gesture?: StepGesture;
}

export interface EvalResult {
  data: EvaluatedData;
  finalShapes: Shape[];
  trace: TraceEntry[];
  stepSnapshots: Record<string, Shape[]>;
  measurements: Record<string, number>;
}

export type ToolMode =
  | 'move'
  | 'line'
  | 'path'
  | 'rect'
  | 'circle'
  | 'text'
  | 'magnet'
  | 'picture'
  | 'scale'
  | 'rotate';
