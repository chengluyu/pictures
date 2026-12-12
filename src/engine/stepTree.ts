import { buildKnownIdentifiers, renameIdentifierInExpr } from './expr';
import type { Picture, PointRef, ShapeStyle, Step } from './types';

let idSeq = 1;
export function genId(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${(idSeq++).toString(36)}`;
}

export function collectStepIds(steps: Step[]): string[] {
  const out: string[] = [];
  for (const s of steps) {
    out.push(s.id);
    if (s.type === 'loop' || s.type === 'if') {
      out.push(...collectStepIds(s.steps));
    }
  }
  return out;
}

export function findStepById(steps: Step[], id: string): Step | null {
  for (const s of steps) {
    if (s.id === id) return s;
    if (s.type === 'loop' || s.type === 'if') {
      const found = findStepById(s.steps, id);
      if (found) return found;
    }
  }
  return null;
}

export function updateStepById(steps: Step[], id: string, updater: (s: Step) => Step): Step[] {
  return steps.map((s) => {
    if (s.id === id) return updater(s);
    if (s.type === 'loop' || s.type === 'if') {
      return { ...s, steps: updateStepById(s.steps, id, updater) };
    }
    return s;
  });
}

export function deleteStepsByIds(steps: Step[], ids: Set<string>): Step[] {
  const out: Step[] = [];
  for (const s of steps) {
    if (ids.has(s.id)) continue;
    if (s.type === 'loop' || s.type === 'if') {
      out.push({ ...s, steps: deleteStepsByIds(s.steps, ids) });
    } else {
      out.push(s);
    }
  }
  return out;
}

export function insertStepAfter(steps: Step[], afterId: string | null, newStep: Step): { steps: Step[]; inserted: boolean } {
  if (afterId === null) {
    return { steps: [...steps, newStep], inserted: true };
  }
  if (afterId === '__start__') {
    return { steps: [newStep, ...steps], inserted: true };
  }

  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.id === afterId) {
      if (s.type === 'loop' || s.type === 'if') {
        // Insert at end of loop/if body if the container itself was selected? Or after it?
        // Placing after the container feels natural; clicking inside a body step inserts inside the loop!
        const next = [...steps];
        next.splice(i + 1, 0, newStep);
        return { steps: next, inserted: true };
      }
      const next = [...steps];
      next.splice(i + 1, 0, newStep);
      return { steps: next, inserted: true };
    }
    if (s.type === 'loop' || s.type === 'if') {
      const inner = insertStepAfter(s.steps, afterId, newStep);
      if (inner.inserted) {
        const next = [...steps];
        next[i] = { ...s, steps: inner.steps };
        return { steps: next, inserted: true };
      }
    }
  }

  return { steps: [...steps, newStep], inserted: false };
}

export function wrapStepsInContainer(
  steps: Step[],
  selectedIds: Set<string>,
  containerKind: 'loop' | 'if',
  defaultToExpr = '# of columns'
): { steps: Step[]; wrappedId: string | null } {
  // Check if any selected steps are direct children of this list
  const indices: number[] = [];
  steps.forEach((s, idx) => {
    if (selectedIds.has(s.id)) indices.push(idx);
  });

  if (indices.length > 0) {
    const start = indices[0];
    const end = indices[indices.length - 1];
    const body = steps.slice(start, end + 1);
    const wrappedId = genId(containerKind);
    const container: Step =
      containerKind === 'loop'
        ? { id: wrappedId, type: 'loop', fromExpr: '1', toExpr: defaultToExpr, steps: body }
        : { id: wrappedId, type: 'if', conditionExpr: 'i > 1', steps: body };
    const next = [...steps.slice(0, start), container, ...steps.slice(end + 1)];
    return { steps: next, wrappedId };
  }

  // Otherwise recurse into nested containers
  let wrappedId: string | null = null;
  const next = steps.map((s) => {
    if (s.type === 'loop' || s.type === 'if') {
      const res = wrapStepsInContainer(s.steps, selectedIds, containerKind, defaultToExpr);
      if (res.wrappedId) {
        wrappedId = res.wrappedId;
        return { ...s, steps: res.steps };
      }
    }
    return s;
  });
  return { steps: next, wrappedId };
}

export function unwrapContainer(steps: Step[], containerId: string): Step[] {
  const out: Step[] = [];
  for (const s of steps) {
    if (s.id === containerId && (s.type === 'loop' || s.type === 'if')) {
      out.push(...s.steps);
    } else if (s.type === 'loop' || s.type === 'if') {
      out.push({ ...s, steps: unwrapContainer(s.steps, containerId) });
    } else {
      out.push(s);
    }
  }
  return out;
}

export function collectShapeNames(steps: Step[]): Set<string> {
  const names = new Set<string>();
  for (const s of steps) {
    if ('name' in s && s.name) names.add(s.name);
    if (s.type === 'loop' || s.type === 'if') {
      for (const n of collectShapeNames(s.steps)) names.add(n);
    }
  }
  return names;
}

export function nextUniqueName(steps: Step[], base: string): string {
  const existing = collectShapeNames(steps);
  if (!existing.has(base)) return base;
  let k = 2;
  while (existing.has(`${base} ${k}`)) k++;
  return `${base} ${k}`;
}

export function findCreationStepByName(steps: Step[], shapeName: string): Step | null {
  for (const s of steps) {
    if ('name' in s && s.name === shapeName) return s;
    if (s.type === 'loop' || s.type === 'if') {
      const found = findCreationStepByName(s.steps, shapeName);
      if (found) return found;
    }
  }
  return null;
}

function renameInPointRef(ref: PointRef, oldName: string, newName: string, known: string[]): PointRef {
  switch (ref.kind) {
    case 'anchor':
      return ref;
    case 'along':
      return { ...ref, t: renameIdentifierInExpr(ref.t, oldName, newName, known) };
    case 'offset':
      return {
        ...ref,
        base: renameInPointRef(ref.base, oldName, newName, known),
        dx: renameIdentifierInExpr(ref.dx, oldName, newName, known),
        dy: renameIdentifierInExpr(ref.dy, oldName, newName, known),
      };
    case 'projected':
      return {
        ...ref,
        from: renameInPointRef(ref.from, oldName, newName, known),
        to: renameInPointRef(ref.to, oldName, newName, known),
      };
    case 'absolute':
      return {
        ...ref,
        x: renameIdentifierInExpr(ref.x, oldName, newName, known),
        y: renameIdentifierInExpr(ref.y, oldName, newName, known),
      };
  }
}

function renameInStyle(style: ShapeStyle | undefined, oldName: string, newName: string, known: string[]): ShapeStyle | undefined {
  if (!style) return undefined;
  return {
    ...style,
    fillColor: style.fillColor ? renameIdentifierInExpr(style.fillColor, oldName, newName, known) : undefined,
    strokeColor: style.strokeColor ? renameIdentifierInExpr(style.strokeColor, oldName, newName, known) : undefined,
    lineWidth: style.lineWidth ? renameIdentifierInExpr(style.lineWidth, oldName, newName, known) : undefined,
    text: style.text ? renameIdentifierInExpr(style.text, oldName, newName, known) : undefined,
    font: style.font ? renameIdentifierInExpr(style.font, oldName, newName, known) : undefined,
  };
}

function renameInSteps(steps: Step[], oldName: string, newName: string, known: string[]): Step[] {
  const r = (e: string) => renameIdentifierInExpr(e, oldName, newName, known);
  const rp = (p: PointRef) => renameInPointRef(p, oldName, newName, known);
  return steps.map((s): Step => {
    switch (s.type) {
      case 'draw-line':
        return { ...s, from: rp(s.from), to: rp(s.to), style: renameInStyle(s.style, oldName, newName, known) };
      case 'draw-rect':
        return { ...s, from: rp(s.from), to: rp(s.to), style: renameInStyle(s.style, oldName, newName, known) };
      case 'draw-circle':
        return {
          ...s,
          center: rp(s.center),
          radiusRef: s.radiusRef ? rp(s.radiusRef) : undefined,
          radiusExpr: s.radiusExpr ? r(s.radiusExpr) : undefined,
          style: renameInStyle(s.style, oldName, newName, known),
        };
      case 'start-path':
        return {
          ...s,
          at: rp(s.at),
          to: s.to ? rp(s.to) : undefined,
          style: renameInStyle(s.style, oldName, newName, known),
        };
      case 'extend-path':
        return { ...s, to: rp(s.to), arcCenter: s.arcCenter ? rp(s.arcCenter) : undefined };
      case 'close-path':
        return s;
      case 'move-control-point':
        return { ...s, to: rp(s.to) };
      case 'draw-text':
        return { ...s, from: rp(s.from), to: rp(s.to), style: renameInStyle(s.style, oldName, newName, known) };
      case 'draw-magnet':
        return { ...s, at: rp(s.at) };
      case 'draw-picture': {
        const nextOverrides: Record<string, string> | undefined = s.overrides
          ? Object.fromEntries(Object.entries(s.overrides).map(([k, v]) => [k, r(v)]))
          : undefined;
        return {
          ...s,
          from: rp(s.from),
          to: s.to ? rp(s.to) : undefined,
          scaleExpr: s.scaleExpr ? r(s.scaleExpr) : undefined,
          overrides: nextOverrides,
        };
      }
      case 'move':
        return {
          ...s,
          dx: s.dx ? r(s.dx) : undefined,
          dy: s.dy ? r(s.dy) : undefined,
          to: s.to ? rp(s.to) : undefined,
        };
      case 'scale':
        return { ...s, around: rp(s.around), factor: r(s.factor) };
      case 'rotate':
        return { ...s, around: rp(s.around), angle: r(s.angle) };
      case 'duplicate':
        return s;
      case 'loop':
        return {
          ...s,
          fromExpr: r(s.fromExpr),
          toExpr: r(s.toExpr),
          steps: renameInSteps(s.steps, oldName, newName, known),
        };
      case 'if':
        return {
          ...s,
          conditionExpr: r(s.conditionExpr),
          steps: renameInSteps(s.steps, oldName, newName, known),
        };
    }
  });
}

export function renameVariableInPicture(picture: Picture, oldName: string, newName: string): Picture {
  const trimmed = newName.trim();
  if (!trimmed || trimmed === oldName) return picture;
  const known = buildKnownIdentifiers({
    scalarNames: picture.scalars.map((s) => s.name),
    arrayNames: picture.arrays.map((a) => a.name),
  });
  return {
    ...picture,
    scalars: picture.scalars.map((s) => ({
      ...s,
      name: s.name === oldName ? trimmed : s.name,
      expr: renameIdentifierInExpr(s.expr, oldName, trimmed, known),
    })),
    arrays: picture.arrays.map((a) => ({
      ...a,
      name: a.name === oldName ? trimmed : a.name,
      expr: a.expr ? renameIdentifierInExpr(a.expr, oldName, trimmed, known) : undefined,
    })),
    steps: renameInSteps(picture.steps, oldName, trimmed, known),
  };
}
