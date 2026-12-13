import React from 'react';
import type { ReplayTimeline } from '../engine/replay';
import { CloseIcon, PauseIcon, PlayIcon, ResetIcon } from './Icons';

interface ReplayDockProps {
  timeline: ReplayTimeline;
  timeMs: number;
  playing: boolean;
  speed: number;
  onTogglePlay: () => void;
  onRestart: () => void;
  onSeek: (timeMs: number) => void;
  onChangeSpeed: (speed: number) => void;
  onExit: () => void;
}

const SPEEDS = [0.5, 1, 2, 4];

function formatSec(ms: number): string {
  const s = Math.max(0, ms / 1000);
  return `${s.toFixed(1)}s`;
}

export const ReplayDock: React.FC<ReplayDockProps> = ({
  timeline,
  timeMs,
  playing,
  speed,
  onTogglePlay,
  onRestart,
  onSeek,
  onChangeSpeed,
  onExit,
}) => {
  const pct = timeline.totalMs > 0 ? Math.min(100, (timeMs / timeline.totalMs) * 100) : 0;

  return (
    <div className="replay-dock" role="region" aria-label="Replay controls">
      <button
        className="replay-ctl-btn primary"
        onClick={onTogglePlay}
        title={playing ? 'Pause replay (Space)' : 'Play replay (Space)'}
      >
        {playing ? <PauseIcon size={11} /> : <PlayIcon size={11} />}
      </button>

      <button className="replay-ctl-btn" onClick={onRestart} title="Restart replay from beginning">
        <ResetIcon size={11} />
      </button>

      <div className="replay-scrubber-wrap">
        <div className="replay-track-markers" aria-hidden="true">
          {timeline.markers.map((m, idx) => (
            <span
              key={idx}
              className={`replay-marker kind-${m.kind}`}
              style={{ left: `${(m.timeMs / Math.max(1, timeline.totalMs)) * 100}%` }}
              title={m.label}
            />
          ))}
        </div>
        <input
          type="range"
          className="replay-slider"
          min={0}
          max={timeline.totalMs}
          step={16}
          value={Math.round(timeMs)}
          style={{ background: `linear-gradient(to right, #4e9cf0 0%, #4e9cf0 ${pct}%, #cbd5e1 ${pct}%, #cbd5e1 100%)` }}
          onChange={(e) => onSeek(Number(e.target.value))}
          aria-label="Replay timeline"
        />
      </div>

      <span className="replay-time-readout">
        {formatSec(timeMs)} / {formatSec(timeline.totalMs)}
      </span>

      <div className="replay-speed-group" role="group" aria-label="Playback speed">
        {SPEEDS.map((sp) => (
          <button
            key={sp}
            className={`replay-speed-btn ${speed === sp ? 'active' : ''}`}
            onClick={() => onChangeSpeed(sp)}
          >
            {sp}×
          </button>
        ))}
      </div>

      <button className="replay-ctl-btn exit" onClick={onExit} title="Exit Replay (Esc)">
        <CloseIcon size={11} />
      </button>
    </div>
  );
};
