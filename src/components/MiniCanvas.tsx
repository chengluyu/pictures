import React, { useEffect, useRef } from 'react';
import { renderCanvas } from '../engine/render';
import type { Shape } from '../engine/types';

interface MiniCanvasProps {
  shapes: Shape[];
  canvasWidth: number;
  canvasHeight: number;
  displayWidth: number;
  displayHeight: number;
  showGuides?: boolean;
  className?: string;
}

export const MiniCanvas: React.FC<MiniCanvasProps> = React.memo(({
  shapes,
  canvasWidth,
  canvasHeight,
  displayWidth,
  displayHeight,
  showGuides = false,
  className,
}) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(displayWidth * dpr);
    canvas.height = Math.round(displayHeight * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale((displayWidth * dpr) / canvasWidth, (displayHeight * dpr) / canvasHeight);
    renderCanvas(ctx, shapes, {
      showGuides,
      width: canvasWidth,
      height: canvasHeight,
    });
    ctx.restore();
  }, [shapes, canvasWidth, canvasHeight, displayWidth, displayHeight, showGuides]);

  return (
    <canvas
      ref={ref}
      className={className}
      style={{ width: displayWidth, height: displayHeight, display: 'block' }}
    />
  );
});
