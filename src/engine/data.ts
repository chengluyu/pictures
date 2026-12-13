import { buildKnownIdentifiers, evalExpr, evalNum, extractDependencies } from './expr';
import type { ArrayVar, EvaluatedData, ScalarVar, Value } from './types';

/**
 * Evaluates a Picture's declarative Data spreadsheet (scalars + arrays) in
 * topological dependency order, applying optional overrides from an outer
 * embedded Picture instance.
 */
export function evaluateData(
  scalars: ScalarVar[],
  arrays: ArrayVar[],
  overrides?: Record<string, string>,
  arrayOverrides?: Record<string, number[]>
): EvaluatedData {
  const effectiveScalars = scalars.map((s) =>
    overrides && s.name in overrides ? { ...s, expr: overrides[s.name] } : s
  );

  const effectiveArrays = arrays.map((a) => {
    if (arrayOverrides && a.name in arrayOverrides) {
      return { ...a, mode: 'values' as const, values: [...arrayOverrides[a.name]] };
    }
    if (overrides && a.name in overrides) {
      return { ...a, mode: 'formula' as const, expr: overrides[a.name] };
    }
    return a;
  });

  // Determine columnCount from value arrays
  let columnCount = 0;
  for (const arr of effectiveArrays) {
    if (arr.mode === 'values') {
      columnCount = Math.max(columnCount, arr.values.length);
    }
  }
  if (columnCount === 0 && effectiveArrays.length > 0) {
    columnCount = 5;
  }

  const scalarNames = effectiveScalars.map((s) => s.name);
  const arrayNames = effectiveArrays.map((a) => a.name);
  const knownIdents = buildKnownIdentifiers({ scalarNames, arrayNames });

  const resolvedScalars: Record<string, Value> = {};
  const resolvedArrays: Record<string, number[]> = {};
  const errors: Record<string, string> = {};

  // Seed literal value arrays immediately
  for (const arr of effectiveArrays) {
    if (arr.mode === 'values') {
      resolvedArrays[arr.name] = [...arr.values];
    }
  }

  // Build dependency graph across scalars and formula arrays
  type Node =
    | { kind: 'scalar'; item: ScalarVar }
    | { kind: 'array'; item: ArrayVar };

  const nodes = new Map<string, Node>();
  for (const s of effectiveScalars) {
    nodes.set(s.name, { kind: 'scalar', item: s });
  }
  for (const a of effectiveArrays) {
    if (a.mode === 'formula') {
      nodes.set(a.name, { kind: 'array', item: a });
    }
  }

  const state = new Map<string, 'visiting' | 'done'>();

  function depToBaseName(dep: string): string | null {
    if (nodes.has(dep)) return dep;
    for (const arrName of arrayNames) {
      if (
        dep === `min ${arrName}` ||
        dep === `avg ${arrName}` ||
        dep === `max ${arrName}` ||
        dep === `sum of ${arrName}s` ||
        dep === `sum of ${arrName}` ||
        dep === `# of ${arrName}s` ||
        dep === `# of ${arrName}` ||
        dep === `all ${arrName}s` ||
        dep === `all ${arrName}`
      ) {
        return arrName;
      }
    }
    return null;
  }

  function resolveNode(name: string) {
    const st = state.get(name);
    if (st === 'done') return;
    if (st === 'visiting') {
      errors[name] = 'Circular dependency';
      return;
    }
    const node = nodes.get(name);
    if (!node) return;
    state.set(name, 'visiting');

    const expr = node.kind === 'scalar' ? node.item.expr : node.item.expr ?? '';
    // Exclude this variable's own name from knownIdents so names containing operators
    // (e.g. "a + b") don't falsely self-match their own formula expression.
    const evalIdents = knownIdents.filter((id) => id !== name);
    const deps = extractDependencies(expr, evalIdents);
    for (const d of deps) {
      const base = depToBaseName(d);
      if (base && base !== name && nodes.has(base)) {
        resolveNode(base);
      }
    }

    if (node.kind === 'scalar') {
      const val = evalExpr(
        expr,
        {
          values: resolvedScalars,
          arrays: resolvedArrays,
          columnCount,
          index: 0,
        },
        evalIdents
      );
      resolvedScalars[name] = val;
    } else {
      const len = Math.max(1, columnCount);
      const out: number[] = [];
      for (let i = 0; i < len; i++) {
        out.push(
          evalNum(
            expr,
            {
              values: resolvedScalars,
              arrays: resolvedArrays,
              columnCount,
              index: i,
            },
            evalIdents
          )
        );
      }
      resolvedArrays[name] = out;
    }

    state.set(name, 'done');
  }

  for (const name of nodes.keys()) {
    resolveNode(name);
  }

  return {
    scalars: resolvedScalars,
    arrays: resolvedArrays,
    columnCount,
    errors,
  };
}
