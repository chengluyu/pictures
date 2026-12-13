import React, { useCallback, useLayoutEffect, useState } from 'react';
import {
  humanMovePoint,
  type CursorTarget,
  type ReplayFrame,
  type ReplayTimeline,
} from '../engine/replay';
import type { Point } from '../engine/types';
import { ReplayDock } from './ReplayDock';

interface WorkspaceReplayOverlayProps {
  workspaceRef: React.RefObject<HTMLDivElement | null>;
  canvasWidth: number;
  canvasHeight: number;
  timeline: ReplayTimeline;
  frame: ReplayFrame;
  playing: boolean;
  speed: number;
  onTogglePlay: () => void;
  onRestart: () => void;
  onSeek: (ms: number) => void;
  onChangeSpeed: (speed: number) => void;
  onExit: () => void;
}

interface LayoutSnapshot {
  width: number;
  height: number;
  canvasRect: { left: number; top: number; width: number; height: number } | null;
  tools: Record<string, Point>;
  scalars: Record<string, Point>;
}

function measureLayout(wsEl: HTMLElement): LayoutSnapshot {
  const wsRect = wsEl.getBoundingClientRect();
  const canvasEl = wsEl.querySelector<HTMLElement>('[data-replay-canvas="true"]');
  const canvasRect = canvasEl
    ? (() => {
        const r = canvasEl.getBoundingClientRect();
        return {
          left: r.left - wsRect.left,
          top: r.top - wsRect.top,
          width: r.width,
          height: r.height,
        };
      })()
    : null;

  const tools: Record<string, Point> = {};
  wsEl.querySelectorAll<HTMLElement>('[data-replay-tool]').forEach((el) => {
    const id = el.dataset.replayTool;
    if (!id) return;
    const r = el.getBoundingClientRect();
    tools[id] = {
      x: r.left - wsRect.left + r.width / 2,
      y: r.top - wsRect.top + r.height / 2,
    };
  });

  const scalars: Record<string, Point> = {};
  wsEl.querySelectorAll<HTMLElement>('[data-replay-scalar-val]').forEach((el) => {
    const id = el.dataset.replayScalarVal;
    if (!id) return;
    const r = el.getBoundingClientRect();
    scalars[id] = {
      x: r.left - wsRect.left + Math.min(20, r.width * 0.3),
      y: r.top - wsRect.top + r.height / 2,
    };
  });

  return {
    width: wsRect.width,
    height: wsRect.height,
    canvasRect,
    tools,
    scalars,
  };
}

function resolveCachedTarget(
  target: CursorTarget,
  layout: LayoutSnapshot,
  canvasWidth: number,
  canvasHeight: number
): Point {
  if (target.space === 'canvas') {
    if (layout.canvasRect) {
      return {
        x: layout.canvasRect.left + (target.x / canvasWidth) * layout.canvasRect.width,
        y: layout.canvasRect.top + (target.y / canvasHeight) * layout.canvasRect.height,
      };
    }
    return { x: layout.width / 2, y: layout.height / 2 };
  }

  if (target.targetType === 'tool' && layout.tools[target.id]) {
    const base = layout.tools[target.id];
    return { x: base.x + (target.offsetX ?? 0), y: base.y + (target.offsetY ?? 0) };
  }

  if (target.targetType === 'scalar' && layout.scalars[target.id]) {
    const base = layout.scalars[target.id];
    return { x: base.x + (target.offsetX ?? 0), y: base.y + (target.offsetY ?? 0) };
  }

  return { x: layout.width / 2, y: layout.height / 2 };
}

export const WorkspaceReplayOverlay: React.FC<WorkspaceReplayOverlayProps> = ({
  workspaceRef,
  canvasWidth,
  canvasHeight,
  timeline,
  frame,
  playing,
  speed,
  onTogglePlay,
  onRestart,
  onSeek,
  onChangeSpeed,
  onExit,
}) => {
  const [layout, setLayout] = useState<LayoutSnapshot>(() =>
    workspaceRef.current
      ? measureLayout(workspaceRef.current)
      : { width: 1280, height: 680, canvasRect: null, tools: {}, scalars: {} }
  );

  const remeasure = useCallback(() => {
    const wsEl = workspaceRef.current;
    if (!wsEl) return;
    setLayout(measureLayout(wsEl));
  }, [workspaceRef]);

  // Measure once on mount / picture switch and reactively on resize (zero per-frame DOM thrash!)
  useLayoutEffect(() => {
    remeasure();
    const wsEl = workspaceRef.current;
    if (!wsEl) return;
    const ro = new ResizeObserver(() => remeasure());
    ro.observe(wsEl);
    window.addEventListener('resize', remeasure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', remeasure);
    };
  }, [workspaceRef, timeline.pictureId, remeasure]);

  // Compute smooth minimum-jerk Bézier cursor coordinates synchronously during render
  // (100% locked to the exact same rAF frame as the canvas preview — zero 1-frame lag!)
  const pFrom = resolveCachedTarget(frame.cursor.from, layout, canvasWidth, canvasHeight);
  const pTo = resolveCachedTarget(frame.cursor.to, layout, canvasWidth, canvasHeight);
  const cursorPos = frame.cursor.curved
    ? humanMovePoint(pFrom, pTo, frame.cursor.t, frame.cursor.curveBias ?? 0.62)
    : pTo;

  const scrubOrigin = frame.scrubOverlay
    ? resolveCachedTarget(
        { space: 'ui', targetType: 'scalar', id: frame.scrubOverlay.name, offsetX: 0 },
        layout,
        canvasWidth,
        canvasHeight
      )
    : null;

  // Block all pointer/wheel interactions on the underlying workspace
  const blockEvent = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const { cursor } = frame;

  return (
    <div
      className="workspace-replay-overlay"
      role="presentation"
      onPointerDown={blockEvent}
      onClick={blockEvent}
      onDoubleClick={blockEvent}
      onContextMenu={blockEvent}
      onWheel={blockEvent}
    >
      {/* Full-workspace SVG cursor, click ripples, and parameter scrub track */}
      <svg
        className="workspace-cursor-svg"
        width={layout.width}
        height={layout.height}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
      >
        {/* Subtle scrub guide track right over the Data panel parameter while dragging */}
        {scrubOrigin && frame.scrubOverlay && cursor.pressed && (
          <g className="replay-scrub-track">
            <line
              x1={scrubOrigin.x - 36}
              y1={scrubOrigin.y + 15}
              x2={scrubOrigin.x + 46}
              y2={scrubOrigin.y + 15}
              stroke="rgba(37, 99, 235, 0.35)"
              strokeWidth={3}
              strokeLinecap="round"
            />
            <line
              x1={scrubOrigin.x}
              y1={scrubOrigin.y + 15}
              x2={cursorPos.x}
              y2={scrubOrigin.y + 15}
              stroke="#2563eb"
              strokeWidth={3.2}
              strokeLinecap="round"
            />
            <circle cx={scrubOrigin.x} cy={scrubOrigin.y + 15} r={2.5} fill="#2563eb" />
          </g>
        )}

        {/* Click / press ripple anywhere in workspace (buttons, scalars, canvas) */}
        {cursor.visible && cursor.clickRipple !== null && (
          <g>
            <circle
              cx={cursorPos.x}
              cy={cursorPos.y}
              r={5 + cursor.clickRipple * 18}
              fill="none"
              stroke="#2563eb"
              strokeWidth={2.2 * (1 - cursor.clickRipple)}
              opacity={1 - cursor.clickRipple}
            />
            <circle
              cx={cursorPos.x}
              cy={cursorPos.y}
              r={3 + cursor.clickRipple * 9}
              fill="rgba(59, 130, 246, 0.25)"
              opacity={1 - cursor.clickRipple}
            />
          </g>
        )}

        {/* Animated Demonstrator Cursor (arrow, crosshair, or horizontal ↔ ew-resize) */}
        {cursor.visible && (
          <g
            transform={`translate(${cursorPos.x}, ${cursorPos.y}) scale(${cursor.pressed ? 0.92 : 1})`}
            style={{ filter: 'drop-shadow(0 2px 3.5px rgba(0, 0, 0, 0.38))' }}
          >
            {cursor.kind === 'crosshair' ? (
              <g>
                <line x1={-9} y1={0} x2={9} y2={0} stroke="#ffffff" strokeWidth={3} strokeLinecap="round" />
                <line x1={0} y1={-9} x2={0} y2={9} stroke="#ffffff" strokeWidth={3} strokeLinecap="round" />
                <line x1={-8.5} y1={0} x2={8.5} y2={0} stroke="#111827" strokeWidth={1.6} strokeLinecap="round" />
                <line x1={0} y1={-8.5} x2={0} y2={8.5} stroke="#111827" strokeWidth={1.6} strokeLinecap="round" />
                {cursor.pressed && <circle cx={0} cy={0} r={3} fill="#3b82f6" />}
              </g>
            ) : cursor.kind === 'ew-resize' ? (
              <g>
                <path
                  d="M -11 0 L -5 -5 L -5 -2 L 5 -2 L 5 -5 L 11 0 L 5 5 L 5 2 L -5 2 L -5 5 Z"
                  fill={cursor.pressed ? '#1d4ed8' : '#111827'}
                  stroke="#ffffff"
                  strokeWidth={1.5}
                  strokeLinejoin="round"
                />
              </g>
            ) : (
              <path
                d="M 0 0 L 0 18 L 4.4 14 L 7.6 20.6 L 10.4 19.3 L 7.2 12.6 L 13.1 12.6 Z"
                fill={cursor.pressed ? '#1d4ed8' : '#111827'}
                stroke="#ffffff"
                strokeWidth={1.5}
                strokeLinejoin="round"
              />
            )}
          </g>
        )}
      </svg>

      {/* Replay controls floating directly ON the overlay */}
      <div
        className="workspace-replay-controls-anchor"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        <div className="replay-shield-pill" aria-hidden="true">
          Replay Mode
        </div>
        <ReplayDock
          timeline={timeline}
          timeMs={frame.timeMs}
          playing={playing}
          speed={speed}
          onTogglePlay={onTogglePlay}
          onRestart={onRestart}
          onSeek={onSeek}
          onChangeSpeed={onChangeSpeed}
          onExit={onExit}
        />
      </div>
    </div>
  );
};
