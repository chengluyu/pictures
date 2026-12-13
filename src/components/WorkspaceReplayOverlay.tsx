import React, { useLayoutEffect, useRef, useState } from 'react';
import {
  easeInOutCubic,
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

function resolveTarget(
  target: CursorTarget,
  wsRect: DOMRect,
  wsEl: HTMLElement,
  canvasWidth: number,
  canvasHeight: number
): Point {
  if (target.space === 'canvas') {
    const canvasEl = wsEl.querySelector<HTMLElement>('[data-replay-canvas="true"]');
    if (canvasEl) {
      const r = canvasEl.getBoundingClientRect();
      return {
        x: r.left - wsRect.left + (target.x / canvasWidth) * r.width,
        y: r.top - wsRect.top + (target.y / canvasHeight) * r.height,
      };
    }
    return { x: wsRect.width / 2, y: wsRect.height / 2 };
  }

  let selector = '';
  if (target.targetType === 'tool') {
    selector = `[data-replay-tool="${CSS.escape(target.id)}"]`;
  } else if (target.targetType === 'scalar') {
    selector = `[data-replay-scalar-val="${CSS.escape(target.id)}"]`;
  } else if (target.targetType === 'step') {
    selector = `[data-step-id="${CSS.escape(target.id)}"]`;
  }

  const el = selector ? wsEl.querySelector<HTMLElement>(selector) : null;
  if (el) {
    const r = el.getBoundingClientRect();
    // For scalar value cells, aim near the value number on the left side of the cell
    const baseX = target.targetType === 'scalar' ? r.left - wsRect.left + Math.min(20, r.width * 0.3) : r.left - wsRect.left + r.width / 2;
    const baseY = r.top - wsRect.top + r.height / 2;
    return {
      x: baseX + (target.offsetX ?? 0),
      y: baseY + (target.offsetY ?? 0),
    };
  }

  return { x: wsRect.width / 2, y: wsRect.height / 2 };
}

function interpolateScreenPoint(from: Point, to: Point, t: number, curved: boolean): Point {
  const e = easeInOutCubic(t);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  if (!curved || d < 6) {
    return { x: from.x + dx * e, y: from.y + dy * e };
  }
  const lift = Math.min(28, d * 0.08) * Math.sin(e * Math.PI);
  const nx = -dy / d;
  const ny = dx / d;
  return {
    x: from.x + dx * e + nx * lift,
    y: from.y + dy * e + ny * lift,
  };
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
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 1280, h: 680 });
  const [cursorPos, setCursorPos] = useState<Point>({ x: 500, y: 300 });
  const [scrubOrigin, setScrubOrigin] = useState<Point | null>(null);

  useLayoutEffect(() => {
    const wsEl = workspaceRef.current;
    if (!wsEl) return;
    const wsRect = wsEl.getBoundingClientRect();
    setSize({ w: wsRect.width, h: wsRect.height });

    const pFrom = resolveTarget(frame.cursor.from, wsRect, wsEl, canvasWidth, canvasHeight);
    const pTo = resolveTarget(frame.cursor.to, wsRect, wsEl, canvasWidth, canvasHeight);
    const cur = interpolateScreenPoint(pFrom, pTo, frame.cursor.t, frame.cursor.curved);
    setCursorPos(cur);

    if (frame.scrubOverlay) {
      const origin = resolveTarget(
        { space: 'ui', targetType: 'scalar', id: frame.scrubOverlay.name, offsetX: 0 },
        wsRect,
        wsEl,
        canvasWidth,
        canvasHeight
      );
      setScrubOrigin(origin);
    } else {
      setScrubOrigin(null);
    }
  }, [workspaceRef, frame, canvasWidth, canvasHeight]);

  // Block all pointer/wheel interactions on the underlying workspace
  const blockEvent = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const { cursor } = frame;

  return (
    <div
      ref={overlayRef}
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
        width={size.w}
        height={size.h}
        viewBox={`0 0 ${size.w} ${size.h}`}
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
