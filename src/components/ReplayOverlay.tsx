import React from 'react';
import type { ReplayFrame } from '../engine/replay';

interface ReplayOverlayProps {
  frame: ReplayFrame;
  canvasWidth: number;
  canvasHeight: number;
}

function describeArcSvgPath(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
  ccw: boolean
): string {
  if (r < 0.5) return '';
  const x1 = cx + Math.cos(startAngle) * r;
  const y1 = cy + Math.sin(startAngle) * r;
  const x2 = cx + Math.cos(endAngle) * r;
  const y2 = cy + Math.sin(endAngle) * r;
  let delta = endAngle - startAngle;
  if (ccw) {
    if (delta > 0) delta -= Math.PI * 2;
  } else {
    if (delta < 0) delta += Math.PI * 2;
  }
  const largeArc = Math.abs(delta) > Math.PI ? 1 : 0;
  const sweep = ccw ? 0 : 1;
  return `M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} ${sweep} ${x2} ${y2}`;
}

export const ReplaySvgLayer: React.FC<ReplayOverlayProps> = ({
  frame,
  canvasWidth,
  canvasHeight,
}) => {
  const { preview, snapIndicator, cursor } = frame;

  return (
    <g className="replay-svg-layer" pointerEvents="none">
      {/* Live rubber-band drawing / transform preview */}
      {preview?.kind === 'line' && (
        <line
          x1={preview.from.x}
          y1={preview.from.y}
          x2={preview.to.x}
          y2={preview.to.y}
          stroke={preview.isGuide ? '#35c5eb' : '#f59e0b'}
          strokeWidth={2}
          strokeDasharray="5 3"
          strokeLinecap="round"
        />
      )}

      {preview?.kind === 'rect' && (
        <rect
          x={preview.x}
          y={preview.y}
          width={Math.max(0, preview.width)}
          height={Math.max(0, preview.height)}
          fill={preview.isGuide ? 'rgba(53, 197, 235, 0.08)' : 'rgba(245, 158, 11, 0.12)'}
          stroke={preview.isGuide ? '#35c5eb' : '#f59e0b'}
          strokeWidth={1.8}
          strokeDasharray="5 3"
        />
      )}

      {preview?.kind === 'circle' && (
        <g>
          <circle
            cx={preview.cx}
            cy={preview.cy}
            r={Math.max(0, preview.r)}
            fill={preview.isGuide ? 'rgba(53, 197, 235, 0.06)' : 'rgba(245, 158, 11, 0.09)'}
            stroke={preview.isGuide ? '#35c5eb' : '#f59e0b'}
            strokeWidth={1.8}
            strokeDasharray="5 3"
          />
          <circle cx={preview.cx} cy={preview.cy} r={3} fill="#f59e0b" />
        </g>
      )}

      {preview?.kind === 'arc' && (
        <path
          d={describeArcSvgPath(
            preview.center.x,
            preview.center.y,
            preview.r,
            preview.startAngle,
            preview.endAngle,
            preview.ccw
          )}
          fill="none"
          stroke="#f59e0b"
          strokeWidth={2.2}
          strokeDasharray="5 3"
        />
      )}

      {preview?.kind === 'text' && (
        <g>
          <line
            x1={preview.from.x}
            y1={preview.from.y}
            x2={preview.to.x}
            y2={preview.to.y}
            stroke="#3b82f6"
            strokeWidth={1.6}
            strokeDasharray="4 2"
          />
          <text
            x={(preview.from.x + preview.to.x) / 2}
            y={(preview.from.y + preview.to.y) / 2 - 4}
            textAnchor="middle"
            fontSize={16}
            fill="rgba(30, 64, 175, 0.55)"
            fontFamily="Helvetica, Arial, sans-serif"
          >
            {preview.text}
          </text>
        </g>
      )}

      {preview?.kind === 'move' && (
        <g>
          <line
            x1={preview.from.x}
            y1={preview.from.y}
            x2={preview.to.x}
            y2={preview.to.y}
            stroke="#3b82f6"
            strokeWidth={2}
            strokeDasharray="4 3"
          />
          <circle cx={preview.from.x} cy={preview.from.y} r={3.5} fill="#93c5fd" stroke="#2563eb" strokeWidth={1.2} />
          <circle cx={preview.to.x} cy={preview.to.y} r={4} fill="#3b82f6" stroke="#ffffff" strokeWidth={1.2} />
        </g>
      )}

      {preview?.kind === 'scale' && (
        <g>
          <circle cx={preview.pivot.x} cy={preview.pivot.y} r={5} fill="#ef4444" stroke="#ffffff" strokeWidth={1.5} />
          <line
            x1={preview.pivot.x}
            y1={preview.pivot.y}
            x2={preview.current.x}
            y2={preview.current.y}
            stroke="#ef4444"
            strokeWidth={1.8}
            strokeDasharray="4 3"
          />
          <g transform={`translate(${Math.min(canvasWidth - 60, preview.current.x + 12)}, ${Math.max(18, preview.current.y - 10)})`}>
            <rect x={-4} y={-11} width={48} height={15} rx={3} fill="rgba(254, 226, 226, 0.94)" stroke="#ef4444" strokeWidth={0.8} />
            <text x={0} y={0} fontSize={10} fontWeight={600} fill="#991b1b" fontFamily="system-ui, sans-serif">
              {preview.pct.toFixed(0)}%
            </text>
          </g>
        </g>
      )}

      {preview?.kind === 'rotate' && (
        <g>
          <circle cx={preview.pivot.x} cy={preview.pivot.y} r={5} fill="#8b5cf6" stroke="#ffffff" strokeWidth={1.5} />
          <path
            d={describeArcSvgPath(
              preview.pivot.x,
              preview.pivot.y,
              Math.min(preview.radius, 72),
              preview.startAngle,
              preview.currentAngle,
              preview.currentAngle < preview.startAngle
            )}
            fill="none"
            stroke="#8b5cf6"
            strokeWidth={2}
            strokeDasharray="4 2"
          />
          <line
            x1={preview.pivot.x}
            y1={preview.pivot.y}
            x2={preview.pivot.x + Math.cos(preview.currentAngle) * preview.radius}
            y2={preview.pivot.y + Math.sin(preview.currentAngle) * preview.radius}
            stroke="#8b5cf6"
            strokeWidth={1.8}
          />
        </g>
      )}

      {/* Yellow snap indicator & anchor tooltip */}
      {snapIndicator && (
        <g>
          <circle cx={snapIndicator.x} cy={snapIndicator.y} r={7} className="snap-ring" />
          <circle cx={snapIndicator.x} cy={snapIndicator.y} r={3.5} className="snap-dot-active" />
          <g
            transform={`translate(${Math.min(
              canvasWidth - Math.max(70, snapIndicator.label.length * 6.4 + 16),
              Math.max(8, snapIndicator.x + 11)
            )}, ${Math.max(18, Math.min(canvasHeight - 10, snapIndicator.y - 10))})`}
          >
            <rect
              x={-4}
              y={-12}
              width={Math.max(54, snapIndicator.label.length * 6.2 + 10)}
              height={16}
              rx={3}
              fill="rgba(255, 247, 205, 0.96)"
              stroke="#d97706"
              strokeWidth={0.85}
            />
            <text x={1} y={0} fontSize={10.5} fill="#78350f" fontFamily="system-ui, sans-serif">
              {snapIndicator.label}
            </text>
          </g>
        </g>
      )}

      {/* Click / press expanding ripple */}
      {cursor.visible && cursor.clickRipple !== null && (
        <g>
          <circle
            cx={cursor.x}
            cy={cursor.y}
            r={5 + cursor.clickRipple * 18}
            fill="none"
            stroke="#3b82f6"
            strokeWidth={2.2 * (1 - cursor.clickRipple)}
            opacity={1 - cursor.clickRipple}
          />
          <circle
            cx={cursor.x}
            cy={cursor.y}
            r={3 + cursor.clickRipple * 9}
            fill="rgba(59, 130, 246, 0.22)"
            opacity={1 - cursor.clickRipple}
          />
        </g>
      )}

      {/* Animated Demonstrator Cursor (classic macOS pointer or crosshair) */}
      {cursor.visible && (
        <g
          transform={`translate(${cursor.x}, ${cursor.y}) scale(${cursor.pressed ? 0.91 : 1})`}
          style={{ filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.38))' }}
        >
          {cursor.kind === 'crosshair' ? (
            <g>
              <line x1={-9} y1={0} x2={9} y2={0} stroke="#ffffff" strokeWidth={3} strokeLinecap="round" />
              <line x1={0} y1={-9} x2={0} y2={9} stroke="#ffffff" strokeWidth={3} strokeLinecap="round" />
              <line x1={-8.5} y1={0} x2={8.5} y2={0} stroke="#111827" strokeWidth={1.5} strokeLinecap="round" />
              <line x1={0} y1={-8.5} x2={0} y2={8.5} stroke="#111827" strokeWidth={1.5} strokeLinecap="round" />
              {cursor.pressed && <circle cx={0} cy={0} r={3} fill="#3b82f6" />}
            </g>
          ) : (
            <path
              d="M 0 0 L 0 17.5 L 4.3 13.6 L 7.4 20.2 L 10.1 19 L 7.1 12.4 L 12.8 12.4 Z"
              fill={cursor.pressed ? '#1e3a8a' : '#111827'}
              stroke="#ffffff"
              strokeWidth={1.45}
              strokeLinejoin="round"
            />
          )}
        </g>
      )}
    </g>
  );
};

export const ReplayHudBadge: React.FC<{ frame: ReplayFrame }> = ({ frame }) => {
  if (!frame.keyBadge && !frame.scrubOverlay) return null;

  return (
    <div className={`replay-hud-badge phase-${frame.phase}`}>
      {frame.scrubOverlay ? (
        <>
          <span className="replay-hud-key">↔</span>
          <span className="replay-hud-label">
            Scrubbing <span className="var-pill inline-pill">{frame.scrubOverlay.name}</span>{' '}
            <strong>{frame.scrubOverlay.display}</strong>
          </span>
        </>
      ) : frame.keyBadge ? (
        <>
          <span className="replay-hud-key">{frame.keyBadge.key}</span>
          <span className="replay-hud-label">{frame.keyBadge.label}</span>
        </>
      ) : null}
    </div>
  );
};
