import React, { useRef, useState } from 'react';

interface ScrubNumberProps {
  value: number;
  onChange: (next: number) => void;
  step?: number;
  isPercent?: boolean;
  decimals?: number;
  className?: string;
  suffix?: string;
}

export const ScrubNumber: React.FC<ScrubNumberProps> = ({
  value,
  onChange,
  step,
  isPercent = false,
  decimals,
  className = '',
  suffix = '',
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const dragRef = useRef<{ startX: number; startVal: number; moved: boolean } | null>(null);

  const inferStep = () => {
    if (step !== undefined) return step;
    if (isPercent) return 0.005;
    const abs = Math.abs(value);
    if (abs === 0) return 0.1;
    if (abs < 0.1) return 0.001;
    if (abs < 2) return 0.01;
    if (abs < 20 && !Number.isInteger(value)) return 0.1;
    return 1;
  };

  const formatDisplay = (v: number) => {
    if (!Number.isFinite(v)) return '0';
    if (isPercent) {
      return `${Number((v * 100).toFixed(1))}%`;
    }
    if (decimals !== undefined) {
      return v.toFixed(decimals);
    }
    if (Number.isInteger(v)) return String(v);
    if (Math.abs(v) < 0.1) return Number(v.toFixed(4)).toString();
    return Number(v.toFixed(3)).toString();
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (editing || e.button !== 0) return;
    e.stopPropagation();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startVal: value, moved: false };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    if (Math.abs(dx) > 2) {
      dragRef.current.moved = true;
    }
    if (!dragRef.current.moved) return;
    const baseStep = inferStep();
    const mult = e.shiftKey ? 5 : e.altKey ? 0.1 : 1;
    const next = dragRef.current.startVal + dx * baseStep * 0.4 * mult;
    const precision = baseStep < 0.01 ? 4 : baseStep < 0.1 ? 3 : baseStep < 1 ? 2 : 0;
    onChange(Number(next.toFixed(precision)));
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const moved = dragRef.current.moved;
    dragRef.current = null;
    if (!moved) {
      setDraft(isPercent ? String(Number((value * 100).toFixed(2))) : String(value));
      setEditing(true);
    }
  };

  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (!trimmed) return;
    const isPct = trimmed.endsWith('%');
    const num = parseFloat(isPct ? trimmed.slice(0, -1) : trimmed);
    if (Number.isFinite(num)) {
      onChange(isPct || isPercent ? num / 100 : num);
    }
  };

  if (editing) {
    return (
      <input
        type="text"
        className={`scrub-inline-input ${className}`}
        value={draft}
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setEditing(false);
        }}
      />
    );
  }

  return (
    <span
      className={`scrub-number ${className}`}
      title="Drag left/right to scrub, click to edit"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
    >
      {formatDisplay(value)}
      {suffix}
    </span>
  );
};
