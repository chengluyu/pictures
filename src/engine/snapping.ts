import {
  dist,
  getCanvasAnchors,
  getShapeAnchors,
  projectOntoLineSegment,
  type AnchorPoint,
} from './geometry';
import type { Point, PointRef, Shape } from './types';

export interface SnapResult {
  point: Point;
  ref: PointRef;
  label: string;
  snapped: boolean;
  anchor?: AnchorPoint;
  alongTarget?: { target: string; t: number };
}

export function collectAllAnchors(
  shapes: Shape[],
  width: number,
  height: number,
  excludeName?: string
): AnchorPoint[] {
  const anchors: AnchorPoint[] = [...getCanvasAnchors(width, height)];
  // Include latest instance per shape name (and previous if multiple exist for same name in loop)
  const seenCount = new Map<string, number>();
  // Iterate backwards so the latest instance is primary, and the second-to-last is `previous`
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i];
    if (excludeName && s.name === excludeName) continue;
    const count = seenCount.get(s.name) ?? 0;
    if (count === 0) {
      anchors.push(...getShapeAnchors(s, false));
    } else if (count === 1) {
      anchors.push(...getShapeAnchors(s, true));
    }
    seenCount.set(s.name, count + 1);
  }
  return anchors;
}

export function findSnap(
  p: Point,
  shapes: Shape[],
  width: number,
  height: number,
  options?: {
    threshold?: number;
    excludeName?: string;
    constrainFrom?: { point: Point; ref: PointRef };
    shiftKey?: boolean;
    disableSnap?: boolean;
  }
): SnapResult {
  const threshold = options?.threshold ?? 13;
  const allAnchors = collectAllAnchors(shapes, width, height, options?.excludeName);

  if (!options?.disableSnap) {
    // 1. Check exact anchors (prefer shape anchors over canvas anchors slightly if equidistant)
    let bestAnchor: AnchorPoint | null = null;
    let bestDist = threshold;

    for (const a of allAnchors) {
      const d = dist(p, a.point);
      const priorityBias = a.target === 'canvas' ? 2 : 0;
      if (d + priorityBias < bestDist) {
        bestDist = d + priorityBias;
        bestAnchor = a;
      }
    }

    if (bestAnchor) {
      const ref: PointRef = {
        kind: 'anchor',
        target: bestAnchor.target,
        anchor: bestAnchor.anchor,
        previous: bestAnchor.previous || undefined,
      };
      const label = `${bestAnchor.previous ? 'previous ' : ''}${bestAnchor.target}'s ${bestAnchor.anchor}`;
      return {
        point: bestAnchor.point,
        ref,
        label,
        snapped: true,
        anchor: bestAnchor,
      };
    }

    // 2. Check snapping along a line segment ("40.9% along line")
    let bestAlong: { shape: Shape; t: number; point: Point; distance: number } | null = null;
    for (let i = shapes.length - 1; i >= 0; i--) {
      const s = shapes[i];
      if (s.kind !== 'line') continue;
      if (options?.excludeName && s.name === options.excludeName) continue;
      const proj = projectOntoLineSegment(p, { x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 });
      if (proj.t > 0.03 && proj.t < 0.97 && proj.distance < threshold - 2) {
        if (!bestAlong || proj.distance < bestAlong.distance) {
          bestAlong = { shape: s, t: proj.t, point: proj.point, distance: proj.distance };
        }
      }
    }

    if (bestAlong) {
      const tRounded = Number(bestAlong.t.toFixed(3));
      return {
        point: bestAlong.point,
        ref: { kind: 'along', target: bestAlong.shape.name, t: String(tRounded) },
        label: `${(tRounded * 100).toFixed(1)}% along ${bestAlong.shape.name}`,
        snapped: true,
        alongTarget: { target: bestAlong.shape.name, t: tRounded },
      };
    }
  }

  // 3. Axis-constrained projection when dragging from a starting point with Shift held
  if (options?.constrainFrom && options.shiftKey) {
    const startPt = options.constrainFrom.point;
    const dx = p.x - startPt.x;
    const dy = p.y - startPt.y;
    const vertical = Math.abs(dy) >= Math.abs(dx);
    const constrained: Point = vertical ? { x: startPt.x, y: p.y } : { x: p.x, y: startPt.y };

    // Check if constrained point aligns with an anchor's y (vertical) or x (horizontal)
    for (const a of allAnchors) {
      const axisDiff = vertical ? Math.abs(constrained.y - a.point.y) : Math.abs(constrained.x - a.point.x);
      if (axisDiff < threshold) {
        const snappedPt = vertical ? { x: startPt.x, y: a.point.y } : { x: a.point.x, y: startPt.y };
        return {
          point: snappedPt,
          ref: {
            kind: 'projected',
            from: options.constrainFrom.ref,
            to: { kind: 'anchor', target: a.target, anchor: a.anchor, previous: a.previous || undefined },
            axis: vertical ? 'vertical' : 'horizontal',
          },
          label: `${vertical ? 'vertically' : 'horizontally'} to ${a.target}'s ${a.anchor}`,
          snapped: true,
        };
      }
    }

    return {
      point: constrained,
      ref: {
        kind: 'offset',
        base: options.constrainFrom.ref,
        dx: String(Math.round(constrained.x - startPt.x)),
        dy: String(Math.round(constrained.y - startPt.y)),
      },
      label: vertical
        ? `${Math.round(constrained.y - startPt.y)} px vertically`
        : `${Math.round(constrained.x - startPt.x)} px horizontally`,
      snapped: true,
    };
  }

  // 4. Unsnapped fallback: offset from start point if dragging, otherwise offset from canvas top-left
  if (options?.constrainFrom) {
    const startPt = options.constrainFrom.point;
    const dx = Math.round(p.x - startPt.x);
    const dy = Math.round(p.y - startPt.y);
    return {
      point: p,
      ref: {
        kind: 'offset',
        base: options.constrainFrom.ref,
        dx: String(dx),
        dy: String(dy),
      },
      label: `${dx} px, ${dy} px`,
      snapped: false,
    };
  }

  return {
    point: p,
    ref: {
      kind: 'offset',
      base: { kind: 'anchor', target: 'canvas', anchor: 'top-left' },
      dx: String(Math.round(p.x)),
      dy: String(Math.round(p.y)),
    },
    label: `(${Math.round(p.x)}, ${Math.round(p.y)})`,
    snapped: false,
  };
}
