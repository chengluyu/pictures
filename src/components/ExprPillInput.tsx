import React, { useMemo, useRef, useState } from 'react';
import { tokenizeForDisplay } from '../engine/expr';

interface ExprPillInputProps {
  expr: string;
  knownIdents: string[];
  onChange: (nextExpr: string) => void;
  isPercent?: boolean;
  unit?: string;
  compact?: boolean;
  className?: string;
  placeholder?: string;
  displayOverride?: string;
}

export const PILL_MIME = 'application/x-pictures-pill';

export function startPillDrag(e: React.DragEvent, pillName: string) {
  e.dataTransfer.setData(PILL_MIME, pillName);
  e.dataTransfer.setData('text/plain', pillName);
  e.dataTransfer.effectAllowed = 'copy';
}

export const ExprPillDisplay: React.FC<{
  expr: string;
  knownIdents: string[];
  isPercent?: boolean;
}> = ({ expr, knownIdents, isPercent }) => {
  const trimmed = expr.trim();
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const n = parseFloat(trimmed);
    const label = isPercent ? `${Number((n * 100).toFixed(1))}%` : `${Number(n.toFixed(3))}`;
    return <span className="expr-num-literal">{label}</span>;
  }
  const tokens = tokenizeForDisplay(expr, knownIdents);
  return (
    <span className="expr-pill-display">
      {tokens.map((tok, i) => {
        if (tok.kind === 'pill') {
          return (
            <span key={i} className="var-pill inline-pill">
              <span className="pill-label">{tok.text}</span>
            </span>
          );
        }
        return <span key={i}>{tok.text}</span>;
      })}
    </span>
  );
};

export const ExprPillInput: React.FC<ExprPillInputProps> = ({
  expr,
  knownIdents,
  onChange,
  isPercent = false,
  unit,
  compact = false,
  className = '',
  placeholder = '0',
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(expr);
  const [dragOver, setDragOver] = useState(false);
  const dragRef = useRef<{ startX: number; startVal: number; moved: boolean } | null>(null);

  const isPlainNum = /^-?\d+(\.\d+)?$/.test(expr.trim());
  const numVal = isPlainNum ? parseFloat(expr.trim()) : NaN;

  const hasPills = useMemo(() => {
    if (isPlainNum) return false;
    return tokenizeForDisplay(expr, knownIdents).some((t) => t.kind === 'pill');
  }, [expr, knownIdents, isPlainNum]);

  const startEdit = () => {
    setDraft(isPlainNum && isPercent ? `${Number((numVal * 100).toFixed(2))}%` : expr);
    setEditing(true);
  };

  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (!trimmed) return;
    if (isPercent && /^-?\d+(\.\d+)?%$/.test(trimmed)) {
      const dec = parseFloat(trimmed.slice(0, -1)) / 100;
      onChange(String(Number(dec.toFixed(5))));
      return;
    }
    onChange(trimmed);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (editing || e.button !== 0) return;
    if (!isPlainNum) return;
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startVal: numVal, moved: false };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    if (Math.abs(dx) > 2) dragRef.current.moved = true;
    if (!dragRef.current.moved) return;
    const abs = Math.abs(dragRef.current.startVal);
    const step = isPercent ? 0.004 : abs < 0.2 ? 0.002 : abs < 3 ? 0.01 : 0.5;
    const mult = e.shiftKey ? 5 : e.altKey ? 0.1 : 1;
    const next = dragRef.current.startVal + dx * step * mult;
    const dec = step < 0.01 ? 4 : step < 0.1 ? 3 : 1;
    onChange(String(Number(next.toFixed(dec))));
  };

  const handlePointerUp = () => {
    if (!dragRef.current) return;
    const moved = dragRef.current.moved;
    dragRef.current = null;
    if (!moved) startEdit();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const pill = e.dataTransfer.getData(PILL_MIME) || e.dataTransfer.getData('text/plain');
    if (!pill) return;
    if (editing) {
      setDraft((d) => (d.trim() ? `${d} ${pill}` : pill));
    } else {
      onChange(pill);
    }
  };

  if (editing) {
    return (
      <input
        type="text"
        className={`expr-inline-input ${compact ? 'compact' : ''} ${className}`}
        value={draft}
        placeholder={placeholder}
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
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
      className={`expr-slot ${isPlainNum ? 'scrubbable' : hasPills ? 'has-pills' : 'expr-text-slot'} ${dragOver ? 'drop-active' : ''} ${compact ? 'compact' : ''} ${className}`}
      title={isPlainNum ? 'Drag left/right to scrub, click to edit formula, or drop a variable pill' : 'Click to edit formula or drop a variable pill'}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onClick={(e) => {
        if (!isPlainNum) {
          e.stopPropagation();
          startEdit();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      <ExprPillDisplay expr={expr} knownIdents={knownIdents} isPercent={isPercent} />
      {unit ? <span className="expr-unit">&nbsp;{unit}</span> : null}
    </span>
  );
};
