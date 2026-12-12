import type { PointRef, Step } from './types';

function formatNumberOrExpr(expr: string, asPercent = false): string {
  const trimmed = expr.trim();
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const n = parseFloat(trimmed);
    if (asPercent) {
      return `${Number((n * 100).toFixed(1))}%`;
    }
    return `${Number(n.toFixed(1))}`;
  }
  return trimmed;
}

export function describePointRef(ref: PointRef): string {
  switch (ref.kind) {
    case 'anchor': {
      const prefix = ref.previous ? `previous ${ref.target}` : ref.target;
      return `${prefix}'s ${ref.anchor}`;
    }
    case 'along': {
      const prefix = ref.previous ? `previous ${ref.target}` : ref.target;
      return `${formatNumberOrExpr(ref.t, true)} along ${prefix}`;
    }
    case 'offset': {
      const base = describePointRef(ref.base);
      const dxTrim = ref.dx.trim();
      const dyTrim = ref.dy.trim();
      const hasDx = dxTrim !== '' && dxTrim !== '0';
      const hasDy = dyTrim !== '' && dyTrim !== '0';
      const parts: string[] = [];
      if (hasDx) parts.push(`${formatNumberOrExpr(dxTrim)} px horizontally`);
      if (hasDy) parts.push(`${formatNumberOrExpr(dyTrim)} px vertically`);
      if (parts.length === 0) return base;
      return `${base}, ${parts.join(', ')}`;
    }
    case 'projected': {
      return `${ref.axis}ly from ${describePointRef(ref.from)} to ${describePointRef(ref.to)}`;
    }
    case 'absolute':
      return `(${formatNumberOrExpr(ref.x)}, ${formatNumberOrExpr(ref.y)})`;
  }
}

export interface EditableSlot {
  key: string;
  expr: string;
  isPercent?: boolean;
  unit?: string;
}

export interface StepDescription {
  /** Plain string description (for tooltips / search / tests) */
  text: string;
  /** Structured parts so the top bar & step list can highlight object names and make expressions directly scrubbable/editable */
  parts: (
    | { kind: 'text'; text: string }
    | { kind: 'object'; name: string }
    | { kind: 'slot'; slot: EditableSlot }
  )[];
}

export function describeStep(step: Step, pictureNames?: Record<string, string>): StepDescription {
  const parts: StepDescription['parts'] = [];
  const t = (text: string) => parts.push({ kind: 'text', text });
  const obj = (name: string) => parts.push({ kind: 'object', name });
  const slot = (key: string, expr: string, isPercent = false, unit?: string) =>
    parts.push({ kind: 'slot', slot: { key, expr, isPercent, unit } });

  const emitPoint = (ref: PointRef, slotPrefix: string) => {
    if (ref.kind === 'along') {
      slot(`${slotPrefix}.t`, ref.t, true);
      t(` along ${ref.previous ? 'previous ' : ''}${ref.target}`);
      return;
    }
    if (ref.kind === 'offset') {
      t(describePointRef(ref.base));
      const hasDx = ref.dx.trim() !== '' && ref.dx.trim() !== '0';
      const hasDy = ref.dy.trim() !== '' && ref.dy.trim() !== '0';
      if (hasDx) {
        t(', ');
        slot(`${slotPrefix}.dx`, ref.dx, false, 'px');
        t(' horizontally');
      }
      if (hasDy) {
        t(', ');
        slot(`${slotPrefix}.dy`, ref.dy, false, 'px');
        t(' vertically');
      }
      return;
    }
    t(describePointRef(ref));
  };

  switch (step.type) {
    case 'draw-line': {
      t('Draw ');
      obj(step.name);
      if (step.to.kind === 'projected') {
        t(` ${step.to.axis}ly from `);
        emitPoint(step.from, 'from');
        t(' to ');
        emitPoint(step.to.to, 'to.to');
        t('.');
      } else if (step.to.kind === 'offset') {
        t(' from ');
        emitPoint(step.to, 'to');
        t('.');
      } else {
        t(' from ');
        emitPoint(step.from, 'from');
        t(' to ');
        emitPoint(step.to, 'to');
        t('.');
      }
      break;
    }
    case 'draw-rect': {
      t('Draw ');
      obj(step.name);
      t(step.aroundCenter ? ' around ' : ' from ');
      emitPoint(step.from, 'from');
      if (step.to.kind === 'offset') {
        t(', ');
        const hasDx = step.to.dx.trim() !== '0';
        const hasDy = step.to.dy.trim() !== '0';
        if (hasDx) {
          slot('to.dx', step.to.dx, false, 'px');
          t(' horizontally');
        }
        if (hasDx && hasDy) t(', ');
        if (hasDy) {
          slot('to.dy', step.to.dy, false, 'px');
          t(' vertically');
        }
        t('.');
      } else {
        t(' to ');
        emitPoint(step.to, 'to');
        t('.');
      }
      break;
    }
    case 'draw-circle': {
      t('Draw ');
      obj(step.name);
      t(' around ');
      emitPoint(step.center, 'center');
      if (step.radiusExpr) {
        t(', ');
        slot('radiusExpr', step.radiusExpr, false, 'px');
        t(' radius.');
      } else if (step.radiusRef) {
        t(' to ');
        emitPoint(step.radiusRef, 'radiusRef');
        t('.');
      } else {
        t('.');
      }
      break;
    }
    case 'start-path': {
      t('Start ');
      obj(step.name);
      if (step.to) {
        t(' with line from ');
        emitPoint(step.at, 'at');
        t(' to ');
        emitPoint(step.to, 'to');
        t('.');
      } else {
        t(' at ');
        emitPoint(step.at, 'at');
        t('.');
      }
      break;
    }
    case 'extend-path': {
      t('Extend ');
      obj(step.target);
      t(` with ${step.mode} to `);
      emitPoint(step.to, 'to');
      t('.');
      break;
    }
    case 'close-path': {
      t('Close ');
      obj(step.target);
      t('.');
      break;
    }
    case 'move-control-point': {
      t('Move ');
      obj(step.target);
      t(`'s control point ${step.segmentIndex + 1} to `);
      emitPoint(step.to, 'to');
      t('.');
      break;
    }
    case 'draw-text': {
      t('Draw ');
      obj(step.name);
      t(' from ');
      emitPoint(step.from, 'from');
      t(' to ');
      emitPoint(step.to, 'to');
      t('.');
      break;
    }
    case 'draw-magnet': {
      t('Place ');
      obj(step.name);
      t(' at ');
      emitPoint(step.at, 'at');
      t('.');
      break;
    }
    case 'draw-picture': {
      const picLabel = step.name || pictureNames?.[step.pictureId] || 'picture';
      t('Draw ');
      obj(picLabel);
      if (step.placement === 'around') {
        t(' around ');
        emitPoint(step.from, 'from');
        if (step.scaleExpr) {
          t(', scaled by ');
          slot('scaleExpr', step.scaleExpr, true);
        }
        t('.');
      } else {
        t(' from ');
        emitPoint(step.from, 'from');
        if (step.to) {
          t(' to ');
          emitPoint(step.to, 'to');
        }
        t('.');
      }
      break;
    }
    case 'move': {
      t('Move ');
      obj(step.target);
      if (step.mode === 'meet' && step.to) {
        t(` so ${step.target}'s ${step.fromAnchor ?? 'center'} meets `);
        emitPoint(step.to, 'to');
        t('.');
      } else {
        const dx = step.dx?.trim() ?? '0';
        const dy = step.dy?.trim() ?? '0';
        const hasDx = dx !== '' && dx !== '0';
        const hasDy = dy !== '' && dy !== '0';
        if (hasDx) {
          t(', ');
          slot('dx', dx, false, 'px');
          t(' horizontally');
        }
        if (hasDy) {
          t(', ');
          slot('dy', dy, false, 'px');
          t(' vertically');
        }
        if (!hasDx && !hasDy) {
          t(', ');
          slot('dx', '0', false, 'px');
          t(' horizontally');
        }
        t('.');
      }
      break;
    }
    case 'scale': {
      t('Scale ');
      obj(step.target);
      if (step.axis === 'x') t("'s width");
      else if (step.axis === 'y') t("'s height");
      t(' around ');
      emitPoint(step.around, 'around');
      t(' by ');
      slot('factor', step.factor, true);
      t('.');
      break;
    }
    case 'rotate': {
      t('Rotate ');
      obj(step.target);
      t(' around ');
      emitPoint(step.around, 'around');
      t(' by ');
      slot('angle', step.angle, true);
      t('.');
      break;
    }
    case 'duplicate': {
      t('Duplicate ');
      obj(step.source);
      t(' as ');
      obj(step.name);
      t('.');
      break;
    }
    case 'loop': {
      t('Repeat from ');
      slot('fromExpr', step.fromExpr, false);
      t(' to ');
      slot('toExpr', step.toExpr, false);
      t(':');
      break;
    }
    case 'if': {
      t('If ');
      slot('conditionExpr', step.conditionExpr, false);
      t(':');
      break;
    }
  }

  const text = parts
    .map((p) => {
      if (p.kind === 'text') return p.text;
      if (p.kind === 'object') return p.name;
      const formatted = formatNumberOrExpr(p.slot.expr, p.slot.isPercent);
      return p.slot.unit ? `${formatted} ${p.slot.unit}` : formatted;
    })
    .join('');

  return { text, parts };
}

/**
 * Updates an expression slot on a step by key path (e.g. "factor", "angle", "to.t", "dx")
 */
export function updateStepSlot(step: Step, slotKey: string, newExpr: string): Step {
  const clone: Step = JSON.parse(JSON.stringify(step));

  const updatePointRef = (ref: PointRef, subKey: string): PointRef => {
    if (subKey === 't' && ref.kind === 'along') return { ...ref, t: newExpr };
    if (subKey === 'dx' && ref.kind === 'offset') return { ...ref, dx: newExpr };
    if (subKey === 'dy' && ref.kind === 'offset') return { ...ref, dy: newExpr };
    if (subKey.startsWith('to.') && ref.kind === 'projected') {
      return { ...ref, to: updatePointRef(ref.to, subKey.slice(3)) };
    }
    return ref;
  };

  if (slotKey === 'factor' && clone.type === 'scale') {
    clone.factor = newExpr;
  } else if (slotKey === 'angle' && clone.type === 'rotate') {
    clone.angle = newExpr;
  } else if (slotKey === 'dx' && clone.type === 'move') {
    clone.dx = newExpr;
  } else if (slotKey === 'dy' && clone.type === 'move') {
    clone.dy = newExpr;
  } else if (slotKey === 'radiusExpr' && clone.type === 'draw-circle') {
    clone.radiusExpr = newExpr;
  } else if (slotKey === 'scaleExpr' && clone.type === 'draw-picture') {
    clone.scaleExpr = newExpr;
  } else if (slotKey === 'fromExpr' && clone.type === 'loop') {
    clone.fromExpr = newExpr;
  } else if (slotKey === 'toExpr' && clone.type === 'loop') {
    clone.toExpr = newExpr;
  } else if (slotKey === 'conditionExpr' && clone.type === 'if') {
    clone.conditionExpr = newExpr;
  } else if (slotKey.startsWith('to.') && 'to' in clone && clone.to) {
    clone.to = updatePointRef(clone.to, slotKey.slice(3));
  } else if (slotKey.startsWith('from.') && 'from' in clone && clone.from) {
    clone.from = updatePointRef(clone.from, slotKey.slice(5));
  } else if (slotKey.startsWith('at.') && 'at' in clone && clone.at) {
    clone.at = updatePointRef(clone.at, slotKey.slice(3));
  } else if (slotKey.startsWith('around.') && 'around' in clone && clone.around) {
    clone.around = updatePointRef(clone.around, slotKey.slice(7));
  }

  return clone;
}
