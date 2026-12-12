import { dist } from './geometry';
import type { PathShape, PictureInstanceShape, Point, Shape } from './types';

export interface RenderOptions {
  showGuides: boolean;
  width: number;
  height: number;
  highlightName?: string | null;
}

const GUIDE_COLOR = '#35c5eb';

function tracePath(ctx: CanvasRenderingContext2D, shape: PathShape) {
  ctx.beginPath();
  ctx.moveTo(shape.start.x, shape.start.y);
  let prev: Point = shape.start;

  for (const seg of shape.segments) {
    if (seg.mode === 'arc' && seg.arcCenter) {
      const c = seg.arcCenter;
      const r = dist(c, prev);
      if (r > 0.5) {
        const a1 = Math.atan2(prev.y - c.y, prev.x - c.x);
        const a2 = Math.atan2(seg.to.y - c.y, seg.to.x - c.x);
        ctx.arc(c.x, c.y, r, a1, a2, !!seg.counterclockwise);
      } else {
        ctx.lineTo(seg.to.x, seg.to.y);
      }
    } else {
      ctx.lineTo(seg.to.x, seg.to.y);
    }
    prev = seg.to;
  }

  if (shape.closed) {
    ctx.closePath();
  }
}

function drawShape(ctx: CanvasRenderingContext2D, shape: Shape, showGuides: boolean) {
  if (shape.isGuide && !showGuides) return;

  if (shape.isGuide) {
    ctx.save();
    ctx.strokeStyle = GUIDE_COLOR;
    ctx.lineWidth = 1.25;
    ctx.fillStyle = 'rgba(53, 197, 235, 0.05)';
    switch (shape.kind) {
      case 'line':
        ctx.beginPath();
        ctx.moveTo(shape.x1, shape.y1);
        ctx.lineTo(shape.x2, shape.y2);
        ctx.stroke();
        break;
      case 'rect':
        ctx.translate(shape.cx, shape.cy);
        ctx.rotate(shape.rotation);
        ctx.beginPath();
        ctx.rect(-shape.width / 2, -shape.height / 2, shape.width, shape.height);
        ctx.stroke();
        break;
      case 'circle':
        ctx.beginPath();
        ctx.arc(shape.cx, shape.cy, shape.radius, 0, Math.PI * 2);
        ctx.stroke();
        break;
      case 'path':
        tracePath(ctx, shape);
        ctx.stroke();
        break;
      case 'magnet':
        ctx.beginPath();
        ctx.arc(shape.x, shape.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 190, 40, 0.9)';
        ctx.fill();
        ctx.strokeStyle = '#9a6500';
        ctx.stroke();
        break;
      case 'text':
      case 'picture':
        break;
    }
    ctx.restore();
    return;
  }

  ctx.save();

  switch (shape.kind) {
    case 'line': {
      ctx.beginPath();
      ctx.moveTo(shape.x1, shape.y1);
      ctx.lineTo(shape.x2, shape.y2);
      ctx.strokeStyle = shape.style.strokeColor;
      ctx.lineWidth = shape.style.lineWidth;
      ctx.lineCap = 'round';
      if (shape.style.lineWidth > 0 && shape.style.strokeColor !== 'rgba(0, 0, 0, 0)') {
        ctx.stroke();
      }
      break;
    }

    case 'rect': {
      ctx.translate(shape.cx, shape.cy);
      ctx.rotate(shape.rotation);
      ctx.beginPath();
      ctx.rect(-shape.width / 2, -shape.height / 2, shape.width, shape.height);
      if (shape.style.fillColor !== 'rgba(0, 0, 0, 0)') {
        ctx.fillStyle = shape.style.fillColor;
        ctx.fill();
      }
      if (shape.style.lineWidth > 0 && shape.style.strokeColor !== 'rgba(0, 0, 0, 0)') {
        ctx.strokeStyle = shape.style.strokeColor;
        ctx.lineWidth = shape.style.lineWidth;
        ctx.stroke();
      }
      break;
    }

    case 'circle': {
      ctx.beginPath();
      ctx.arc(shape.cx, shape.cy, shape.radius, 0, Math.PI * 2);
      if (shape.style.fillColor !== 'rgba(0, 0, 0, 0)') {
        ctx.fillStyle = shape.style.fillColor;
        ctx.fill();
      }
      if (shape.style.lineWidth > 0 && shape.style.strokeColor !== 'rgba(0, 0, 0, 0)') {
        ctx.strokeStyle = shape.style.strokeColor;
        ctx.lineWidth = shape.style.lineWidth;
        ctx.stroke();
      }
      break;
    }

    case 'path': {
      if (shape.segments.length === 0) break;
      tracePath(ctx, shape);
      if (shape.style.fillColor !== 'rgba(0, 0, 0, 0)') {
        ctx.fillStyle = shape.style.fillColor;
        ctx.fill();
      }
      if (shape.style.lineWidth > 0 && shape.style.strokeColor !== 'rgba(0, 0, 0, 0)') {
        ctx.strokeStyle = shape.style.strokeColor;
        ctx.lineWidth = shape.style.lineWidth;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      break;
    }

    case 'text': {
      const dx = shape.x2 - shape.x1;
      const dy = shape.y2 - shape.y1;
      const angle = Math.atan2(dy, dx);
      const span = Math.hypot(dx, dy);
      const align = shape.style.align ?? 'center';
      ctx.translate(shape.x1, shape.y1);
      ctx.rotate(angle);
      ctx.font = shape.style.font || 'normal 24px Helvetica, Arial, sans-serif';
      ctx.fillStyle = shape.style.fillColor;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = align;
      const tx = align === 'center' ? span / 2 : align === 'right' ? span : 0;
      ctx.fillText(shape.style.text ?? '', tx, -2);
      break;
    }

    case 'magnet':
      break;

    case 'picture': {
      drawEmbeddedPicture(ctx, shape);
      break;
    }
  }

  ctx.restore();
}

function drawEmbeddedPicture(ctx: CanvasRenderingContext2D, shape: PictureInstanceShape) {
  if (shape.childWidth <= 0 || shape.childHeight <= 0) return;
  ctx.save();
  ctx.translate(shape.cx, shape.cy);
  ctx.rotate(shape.rotation);
  ctx.translate(-shape.width / 2, -shape.height / 2);
  ctx.scale(shape.width / shape.childWidth, shape.height / shape.childHeight);
  // Render embedded picture's shapes WITHOUT guides
  renderShapeList(ctx, shape.childShapes, false);
  ctx.restore();
}

function applyClip(ctx: CanvasRenderingContext2D, shape: Shape) {
  switch (shape.kind) {
    case 'rect':
      ctx.save();
      ctx.translate(shape.cx, shape.cy);
      ctx.rotate(shape.rotation);
      ctx.beginPath();
      ctx.rect(-shape.width / 2, -shape.height / 2, shape.width, shape.height);
      ctx.restore();
      ctx.clip();
      break;
    case 'circle':
      ctx.beginPath();
      ctx.arc(shape.cx, shape.cy, shape.radius, 0, Math.PI * 2);
      ctx.clip();
      break;
    case 'path':
      tracePath(ctx, shape);
      ctx.clip();
      break;
  }
}

export function renderShapeList(ctx: CanvasRenderingContext2D, shapes: Shape[], showGuides: boolean) {
  ctx.save();
  let clipped = false;
  for (const shape of shapes) {
    if (shape.isClip) {
      if (clipped) ctx.restore();
      ctx.save();
      clipped = true;
      applyClip(ctx, shape);
      if (showGuides) {
        drawShape(ctx, { ...shape, isGuide: true }, true);
      }
      continue;
    }
    drawShape(ctx, shape, showGuides);
  }
  if (clipped) ctx.restore();
  ctx.restore();
}

export function renderCanvas(ctx: CanvasRenderingContext2D, shapes: Shape[], options: RenderOptions) {
  ctx.save();
  ctx.clearRect(0, 0, options.width, options.height);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, options.width, options.height);
  renderShapeList(ctx, shapes, options.showGuides);
  ctx.restore();
}
