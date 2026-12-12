import type {
  AnchorName,
  CircleShape,
  LineShape,
  MagnetShape,
  PathShape,
  PictureInstanceShape,
  Point,
  RectShape,
  Shape,
  TextShape,
} from './types';

export interface AnchorPoint {
  target: string;
  anchor: AnchorName;
  point: Point;
  previous?: boolean;
}

export function dist(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function rotatePoint(p: Point, origin: Point, radians: number): Point {
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  return {
    x: origin.x + dx * cos - dy * sin,
    y: origin.y + dx * sin + dy * cos,
  };
}

export function scalePoint(p: Point, origin: Point, sx: number, sy: number): Point {
  return {
    x: origin.x + (p.x - origin.x) * sx,
    y: origin.y + (p.y - origin.y) * sy,
  };
}

export function getCanvasAnchors(width: number, height: number): AnchorPoint[] {
  return [
    { target: 'canvas', anchor: 'top-left', point: { x: 0, y: 0 } },
    { target: 'canvas', anchor: 'top', point: { x: width / 2, y: 0 } },
    { target: 'canvas', anchor: 'top-right', point: { x: width, y: 0 } },
    { target: 'canvas', anchor: 'left', point: { x: 0, y: height / 2 } },
    { target: 'canvas', anchor: 'center', point: { x: width / 2, y: height / 2 } },
    { target: 'canvas', anchor: 'right', point: { x: width, y: height / 2 } },
    { target: 'canvas', anchor: 'bottom-left', point: { x: 0, y: height } },
    { target: 'canvas', anchor: 'bottom', point: { x: width / 2, y: height } },
    { target: 'canvas', anchor: 'bottom-right', point: { x: width, y: height } },
  ];
}

export function getCanvasAnchor(anchor: AnchorName, width: number, height: number): Point {
  const found = getCanvasAnchors(width, height).find((a) => a.anchor === anchor);
  return found ? found.point : { x: width / 2, y: height / 2 };
}

function getBoxAnchors(
  target: string,
  cx: number,
  cy: number,
  width: number,
  height: number,
  rotation: number,
  previous = false
): AnchorPoint[] {
  const hw = width / 2;
  const hh = height / 2;
  const locals: [AnchorName, number, number][] = [
    ['top-left', -hw, -hh],
    ['top', 0, -hh],
    ['top-right', hw, -hh],
    ['left', -hw, 0],
    ['center', 0, 0],
    ['right', hw, 0],
    ['bottom-left', -hw, hh],
    ['bottom', 0, hh],
    ['bottom-right', hw, hh],
  ];
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  return locals.map(([anchor, lx, ly]) => ({
    target,
    anchor,
    previous,
    point: {
      x: cx + lx * cos - ly * sin,
      y: cy + lx * sin + ly * cos,
    },
  }));
}

export function getShapeAnchors(shape: Shape, previous = false): AnchorPoint[] {
  const target = shape.name;
  switch (shape.kind) {
    case 'line':
      return [
        { target, anchor: 'start', previous, point: { x: shape.x1, y: shape.y1 } },
        {
          target,
          anchor: 'center',
          previous,
          point: { x: (shape.x1 + shape.x2) / 2, y: (shape.y1 + shape.y2) / 2 },
        },
        { target, anchor: 'end', previous, point: { x: shape.x2, y: shape.y2 } },
      ];
    case 'rect':
      return getBoxAnchors(target, shape.cx, shape.cy, shape.width, shape.height, shape.rotation, previous);
    case 'picture':
      return getBoxAnchors(target, shape.cx, shape.cy, shape.width, shape.height, shape.rotation, previous);
    case 'circle': {
      const r = shape.radius;
      const rx = shape.cx + Math.cos(shape.rotation) * r;
      const ry = shape.cy + Math.sin(shape.rotation) * r;
      return [
        { target, anchor: 'center', previous, point: { x: shape.cx, y: shape.cy } },
        { target, anchor: 'radius', previous, point: { x: rx, y: ry } },
        { target, anchor: 'top', previous, point: { x: shape.cx, y: shape.cy - r } },
        { target, anchor: 'right', previous, point: { x: shape.cx + r, y: shape.cy } },
        { target, anchor: 'bottom', previous, point: { x: shape.cx, y: shape.cy + r } },
        { target, anchor: 'left', previous, point: { x: shape.cx - r, y: shape.cy } },
      ];
    }
    case 'path': {
      const pts: Point[] = [shape.start, ...shape.segments.map((s) => s.to)];
      const end = pts[pts.length - 1];
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      return [
        { target, anchor: 'start', previous, point: { ...shape.start } },
        { target, anchor: 'end', previous, point: { ...end } },
        { target, anchor: 'center', previous, point: { x: cx, y: cy } },
        { target, anchor: 'top-left', previous, point: { x: minX, y: minY } },
        { target, anchor: 'top-right', previous, point: { x: maxX, y: minY } },
        { target, anchor: 'bottom-left', previous, point: { x: minX, y: maxY } },
        { target, anchor: 'bottom-right', previous, point: { x: maxX, y: maxY } },
      ];
    }
    case 'text':
      return [
        { target, anchor: 'start', previous, point: { x: shape.x1, y: shape.y1 } },
        {
          target,
          anchor: 'center',
          previous,
          point: { x: (shape.x1 + shape.x2) / 2, y: (shape.y1 + shape.y2) / 2 },
        },
        { target, anchor: 'end', previous, point: { x: shape.x2, y: shape.y2 } },
      ];
    case 'magnet':
      return [
        { target, anchor: 'position', previous, point: { x: shape.x, y: shape.y } },
        { target, anchor: 'center', previous, point: { x: shape.x, y: shape.y } },
      ];
  }
}

export function getShapeAnchor(shape: Shape, anchor: AnchorName): Point {
  const anchors = getShapeAnchors(shape);
  const exact = anchors.find((a) => a.anchor === anchor);
  if (exact) return exact.point;
  // Fallbacks
  const center = anchors.find((a) => a.anchor === 'center');
  return center ? center.point : anchors[0]?.point ?? { x: 0, y: 0 };
}

export function getPointAlongShape(shape: Shape, t: number): Point {
  if (shape.kind === 'line' || shape.kind === 'text') {
    return {
      x: shape.x1 + (shape.x2 - shape.x1) * t,
      y: shape.y1 + (shape.y2 - shape.y1) * t,
    };
  }
  if (shape.kind === 'circle') {
    const a = shape.rotation + t * Math.PI * 2;
    return {
      x: shape.cx + Math.cos(a) * shape.radius,
      y: shape.cy + Math.sin(a) * shape.radius,
    };
  }
  return getShapeAnchor(shape, 'center');
}

export function projectOntoLineSegment(p: Point, a: Point, b: Point): { t: number; point: Point; distance: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-9) {
    return { t: 0, point: { ...a }, distance: dist(p, a) };
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  const proj = { x: a.x + dx * t, y: a.y + dy * t };
  return { t, point: proj, distance: dist(p, proj) };
}

export function cloneShape(shape: Shape): Shape {
  switch (shape.kind) {
    case 'line':
    case 'rect':
    case 'circle':
    case 'text':
    case 'magnet':
      return { ...shape, style: { ...shape.style } };
    case 'path':
      return {
        ...shape,
        style: { ...shape.style },
        start: { ...shape.start },
        segments: shape.segments.map((s) => ({
          ...s,
          to: { ...s.to },
          arcCenter: s.arcCenter ? { ...s.arcCenter } : undefined,
        })),
      };
    case 'picture':
      return {
        ...shape,
        style: { ...shape.style },
        overrides: { ...shape.overrides },
        arrayOverrides: { ...shape.arrayOverrides },
        childShapes: shape.childShapes.map(cloneShape),
      };
  }
}

export function moveShapeInPlace(shape: Shape, dx: number, dy: number): void {
  switch (shape.kind) {
    case 'line':
    case 'text':
      shape.x1 += dx;
      shape.y1 += dy;
      shape.x2 += dx;
      shape.y2 += dy;
      break;
    case 'rect':
    case 'circle':
    case 'picture':
      shape.cx += dx;
      shape.cy += dy;
      break;
    case 'magnet':
      shape.x += dx;
      shape.y += dy;
      break;
    case 'path':
      shape.start.x += dx;
      shape.start.y += dy;
      for (const seg of shape.segments) {
        seg.to.x += dx;
        seg.to.y += dy;
        if (seg.arcCenter) {
          seg.arcCenter.x += dx;
          seg.arcCenter.y += dy;
        }
      }
      break;
  }
}

export function scaleShapeInPlace(shape: Shape, pivot: Point, axis: 'both' | 'x' | 'y', factor: number): void {
  const sx = axis === 'y' ? 1 : factor;
  const sy = axis === 'x' ? 1 : factor;

  switch (shape.kind) {
    case 'line':
    case 'text': {
      const p1 = scalePoint({ x: shape.x1, y: shape.y1 }, pivot, sx, sy);
      const p2 = scalePoint({ x: shape.x2, y: shape.y2 }, pivot, sx, sy);
      shape.x1 = p1.x;
      shape.y1 = p1.y;
      shape.x2 = p2.x;
      shape.y2 = p2.y;
      break;
    }
    case 'rect':
    case 'picture': {
      // Scale in the shape's local rotated frame around pivot
      const cos = Math.cos(-shape.rotation);
      const sin = Math.sin(-shape.rotation);
      const dx = shape.cx - pivot.x;
      const dy = shape.cy - pivot.y;
      const localDx = dx * cos - dy * sin;
      const localDy = dx * sin + dy * cos;
      const scaledLocalDx = localDx * sx;
      const scaledLocalDy = localDy * sy;
      const cosR = Math.cos(shape.rotation);
      const sinR = Math.sin(shape.rotation);
      shape.cx = pivot.x + scaledLocalDx * cosR - scaledLocalDy * sinR;
      shape.cy = pivot.y + scaledLocalDx * sinR + scaledLocalDy * cosR;
      shape.width = Math.abs(shape.width * sx);
      shape.height = Math.abs(shape.height * sy);
      break;
    }
    case 'circle': {
      const c = scalePoint({ x: shape.cx, y: shape.cy }, pivot, sx, sy);
      shape.cx = c.x;
      shape.cy = c.y;
      shape.radius = Math.abs(shape.radius * factor);
      break;
    }
    case 'magnet': {
      const p = scalePoint({ x: shape.x, y: shape.y }, pivot, sx, sy);
      shape.x = p.x;
      shape.y = p.y;
      break;
    }
    case 'path': {
      shape.start = scalePoint(shape.start, pivot, sx, sy);
      for (const seg of shape.segments) {
        seg.to = scalePoint(seg.to, pivot, sx, sy);
        if (seg.arcCenter) {
          seg.arcCenter = scalePoint(seg.arcCenter, pivot, sx, sy);
        }
      }
      break;
    }
  }
}

export function rotateShapeInPlace(shape: Shape, pivot: Point, turns: number): void {
  const rad = turns * Math.PI * 2;
  switch (shape.kind) {
    case 'line':
    case 'text': {
      const p1 = rotatePoint({ x: shape.x1, y: shape.y1 }, pivot, rad);
      const p2 = rotatePoint({ x: shape.x2, y: shape.y2 }, pivot, rad);
      shape.x1 = p1.x;
      shape.y1 = p1.y;
      shape.x2 = p2.x;
      shape.y2 = p2.y;
      break;
    }
    case 'rect':
    case 'circle':
    case 'picture': {
      const c = rotatePoint({ x: shape.cx, y: shape.cy }, pivot, rad);
      shape.cx = c.x;
      shape.cy = c.y;
      shape.rotation += rad;
      break;
    }
    case 'magnet': {
      const p = rotatePoint({ x: shape.x, y: shape.y }, pivot, rad);
      shape.x = p.x;
      shape.y = p.y;
      break;
    }
    case 'path': {
      shape.start = rotatePoint(shape.start, pivot, rad);
      for (const seg of shape.segments) {
        seg.to = rotatePoint(seg.to, pivot, rad);
        if (seg.arcCenter) {
          seg.arcCenter = rotatePoint(seg.arcCenter, pivot, rad);
        }
      }
      break;
    }
  }
}

export function getShapeMeasurements(shape: Shape): Record<string, number> {
  const prefix = `${shape.name}'s `;
  switch (shape.kind) {
    case 'line':
    case 'text': {
      const dx = shape.x2 - shape.x1;
      const dy = shape.y2 - shape.y1;
      const len = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx) / (Math.PI * 2);
      return {
        [`${prefix}length`]: len,
        [`${prefix}angle`]: angle,
        [`${prefix}Δx`]: dx,
        [`${prefix}Δy`]: dy,
      };
    }
    case 'rect':
    case 'picture': {
      return {
        [`${prefix}width`]: shape.width,
        [`${prefix}height`]: shape.height,
        [`${prefix}length`]: 2 * (shape.width + shape.height),
        [`${prefix}rotation`]: shape.rotation / (Math.PI * 2),
      };
    }
    case 'circle': {
      return {
        [`${prefix}radius`]: shape.radius,
        [`${prefix}diameter`]: shape.radius * 2,
        [`${prefix}length`]: 2 * Math.PI * shape.radius,
        [`${prefix}rotation`]: shape.rotation / (Math.PI * 2),
      };
    }
    case 'path': {
      let totalLen = 0;
      let prev = shape.start;
      for (const seg of shape.segments) {
        totalLen += dist(prev, seg.to);
        prev = seg.to;
      }
      return {
        [`${prefix}# of segments`]: shape.segments.length,
        [`${prefix}length`]: totalLen,
      };
    }
    case 'magnet': {
      return {
        [`${prefix}x`]: shape.x,
        [`${prefix}y`]: shape.y,
      };
    }
  }
}

export function hitTestShape(shape: Shape, p: Point, tolerance = 8): boolean {
  switch (shape.kind) {
    case 'line':
    case 'text': {
      const proj = projectOntoLineSegment(p, { x: shape.x1, y: shape.y1 }, { x: shape.x2, y: shape.y2 });
      if (shape.kind === 'text') {
        // Also allow clicking above the baseline where text sits
        const mx = (shape.x1 + shape.x2) / 2;
        const my = (shape.y1 + shape.y2) / 2 - 12;
        return proj.distance <= tolerance + 6 || dist(p, { x: mx, y: my }) <= Math.max(20, dist({ x: shape.x1, y: shape.y1 }, { x: shape.x2, y: shape.y2 }) / 2);
      }
      return proj.distance <= tolerance;
    }
    case 'rect':
    case 'picture': {
      const cos = Math.cos(-shape.rotation);
      const sin = Math.sin(-shape.rotation);
      const dx = p.x - shape.cx;
      const dy = p.y - shape.cy;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      const hw = shape.width / 2 + tolerance / 2;
      const hh = shape.height / 2 + tolerance / 2;
      return Math.abs(lx) <= hw && Math.abs(ly) <= hh;
    }
    case 'circle': {
      const d = Math.hypot(p.x - shape.cx, p.y - shape.cy);
      if (shape.isGuide || shape.style.fillColor === 'rgba(0, 0, 0, 0)') {
        return Math.abs(d - shape.radius) <= tolerance || d <= tolerance;
      }
      return d <= shape.radius + tolerance / 2;
    }
    case 'magnet':
      return dist(p, { x: shape.x, y: shape.y }) <= tolerance + 4;
    case 'path': {
      // Check segment proximity first
      let prev = shape.start;
      for (const seg of shape.segments) {
        if (projectOntoLineSegment(p, prev, seg.to).distance <= tolerance) return true;
        prev = seg.to;
      }
      // Point-in-polygon if filled
      if (!shape.isGuide && shape.style.fillColor !== 'rgba(0, 0, 0, 0)' && shape.segments.length >= 2) {
        const pts: Point[] = [shape.start, ...shape.segments.map((s) => s.to)];
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const xi = pts[i].x,
            yi = pts[i].y;
          const xj = pts[j].x,
            yj = pts[j].y;
          const intersect = yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-12) + xi;
          if (intersect) inside = !inside;
        }
        return inside;
      }
      return false;
    }
  }
}

export function makeRectFromCorners(
  base: Omit<RectShape, 'kind' | 'cx' | 'cy' | 'width' | 'height' | 'rotation'>,
  p1: Point,
  p2: Point,
  aroundCenter = false
): RectShape {
  if (aroundCenter) {
    return {
      ...base,
      kind: 'rect',
      cx: p1.x,
      cy: p1.y,
      width: Math.abs(p2.x - p1.x) * 2,
      height: Math.abs(p2.y - p1.y) * 2,
      rotation: 0,
    };
  }
  return {
    ...base,
    kind: 'rect',
    cx: (p1.x + p2.x) / 2,
    cy: (p1.y + p2.y) / 2,
    width: Math.abs(p2.x - p1.x),
    height: Math.abs(p2.y - p1.y),
    rotation: 0,
  };
}

export function getShapeControlHandles(shape: Shape): { id: string; point: Point; kind: 'blue' | 'yellow' | 'control' }[] {
  const kind: 'blue' | 'yellow' = shape.kind === 'picture' ? 'yellow' : 'blue';
  switch (shape.kind) {
    case 'line':
    case 'text':
      return [
        { id: 'start', point: { x: shape.x1, y: shape.y1 }, kind },
        { id: 'end', point: { x: shape.x2, y: shape.y2 }, kind },
      ];
    case 'rect':
    case 'picture':
      return getBoxAnchors(shape.name, shape.cx, shape.cy, shape.width, shape.height, shape.rotation)
        .filter((a) => a.anchor !== 'center')
        .map((a) => ({ id: a.anchor, point: a.point, kind }));
    case 'circle':
      return [
        { id: 'center', point: { x: shape.cx, y: shape.cy }, kind },
        { id: 'top', point: { x: shape.cx, y: shape.cy - shape.radius }, kind },
        { id: 'right', point: { x: shape.cx + shape.radius, y: shape.cy }, kind },
        { id: 'bottom', point: { x: shape.cx, y: shape.cy + shape.radius }, kind },
        { id: 'left', point: { x: shape.cx - shape.radius, y: shape.cy }, kind },
      ];
    case 'path': {
      const out: { id: string; point: Point; kind: 'blue' | 'yellow' | 'control' }[] = [
        { id: 'start', point: shape.start, kind },
      ];
      shape.segments.forEach((seg, idx) => {
        out.push({ id: `seg-${idx}`, point: seg.to, kind });
        if (seg.mode === 'arc' && seg.arcCenter) {
          out.push({ id: `ctrl-${idx}`, point: seg.arcCenter, kind: 'control' });
        }
      });
      return out;
    }
    case 'magnet':
      return [{ id: 'position', point: { x: shape.x, y: shape.y }, kind }];
  }
}

export type { LineShape, RectShape, CircleShape, PathShape, TextShape, MagnetShape, PictureInstanceShape };
