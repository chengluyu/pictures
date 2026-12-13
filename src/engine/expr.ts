import { hslaToRgba, parseColorString, rgbaToCss, clamp01 } from './colors';
import type { Value } from './types';

export interface ExprScope {
  /** Scalar and resolved values keyed by exact identifier name */
  values: Record<string, Value>;
  /** Array columns keyed by array name */
  arrays: Record<string, number[]>;
  /** 0-based active index when evaluating inside a loop or for a column */
  index?: number;
  /** Total columns in the data table */
  columnCount: number;
  /** Optional shape measurements keyed like "line's angle" */
  measurements?: Record<string, number>;
}

export type DisplayToken =
  | { kind: 'text'; text: string }
  | { kind: 'pill'; text: string }
  | { kind: 'number'; text: string; value: number; isPercent: boolean };

interface Token {
  type: 'number' | 'string' | 'ident' | 'op' | 'lparen' | 'rparen' | 'comma' | 'eof';
  raw: string;
  numValue?: number;
}

const BUILTIN_FUNCS = new Set([
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'abs',
  'sqrt',
  'pow',
  'floor',
  'ceil',
  'round',
  'min',
  'max',
  'log',
  'exp',
  'clamp',
  'lerp',
  'rgba',
  'rgb',
  'hsla',
  'hsl',
  'format',
  'fixed',
  'if',
  'choose',
]);

export function buildKnownIdentifiers(scope: {
  scalarNames?: string[];
  arrayNames?: string[];
  measurementNames?: string[];
}): string[] {
  const names = new Set<string>();
  names.add('# of columns');
  for (const s of scope.scalarNames ?? []) {
    if (s.trim()) names.add(s);
  }
  for (const a of scope.arrayNames ?? []) {
    if (!a.trim()) continue;
    names.add(a);
    names.add(`min ${a}`);
    names.add(`avg ${a}`);
    names.add(`max ${a}`);
    names.add(`sum of ${a}s`);
    names.add(`sum of ${a}`);
    names.add(`# of ${a}s`);
    names.add(`# of ${a}`);
    names.add(`all ${a}s`);
    names.add(`all ${a}`);
  }
  for (const m of scope.measurementNames ?? []) {
    if (m.trim()) names.add(m);
  }
  // Sort longest first so multi-word names like "energy in MWh" or "kW / panel" match greedily
  return Array.from(names).sort((a, b) => b.length - a.length);
}

function isIdentChar(ch: string): boolean {
  return /[a-zA-Z0-9_']/.test(ch);
}

function matchesKnownAt(input: string, pos: number, ident: string): boolean {
  if (!input.startsWith(ident, pos)) return false;
  // Ensure we didn't match in the middle of an alphanumeric word
  if (pos > 0 && isIdentChar(ident[0]) && isIdentChar(input[pos - 1])) {
    return false;
  }
  const end = pos + ident.length;
  if (end < input.length && isIdentChar(ident[ident.length - 1]) && isIdentChar(input[end])) {
    return false;
  }
  return true;
}

function lex(input: string, knownIdents: string[]): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = input.length;

  while (i < n) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // String literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      let str = '';
      while (j < n && input[j] !== quote) {
        if (input[j] === '\\' && j + 1 < n) {
          str += input[j + 1];
          j += 2;
        } else {
          str += input[j];
          j++;
        }
      }
      tokens.push({ type: 'string', raw: str });
      i = j < n ? j + 1 : j;
      continue;
    }

    // Known multi-word / special identifiers first
    let matchedKnown: string | null = null;
    for (const ident of knownIdents) {
      if (matchesKnownAt(input, i, ident)) {
        matchedKnown = ident;
        break;
      }
    }
    if (matchedKnown) {
      tokens.push({ type: 'ident', raw: matchedKnown });
      i += matchedKnown.length;
      continue;
    }

    // Hex color literal like #ff44aa
    if (ch === '#' && /^[0-9a-fA-F]{3,8}\b/.test(input.slice(i + 1))) {
      const m = /^#[0-9a-fA-F]{3,8}/.exec(input.slice(i));
      if (m) {
        tokens.push({ type: 'string', raw: m[0] });
        i += m[0].length;
        continue;
      }
    }

    // Number literal (supports optional trailing %)
    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < n && /[0-9]/.test(input[i + 1]))) {
      let j = i;
      while (j < n && /[0-9.]/.test(input[j])) j++;
      if (j < n && (input[j] === 'e' || input[j] === 'E')) {
        let k = j + 1;
        if (k < n && (input[k] === '+' || input[k] === '-')) k++;
        if (k < n && /[0-9]/.test(input[k])) {
          j = k;
          while (j < n && /[0-9]/.test(input[j])) j++;
        }
      }
      let num = parseFloat(input.slice(i, j));
      let raw = input.slice(i, j);
      if (j < n && input[j] === '%') {
        num = num / 100;
        raw += '%';
        j++;
      }
      tokens.push({ type: 'number', raw, numValue: num });
      i = j;
      continue;
    }

    // Two-char operators
    const two = input.slice(i, i + 2);
    if (['<=', '>=', '==', '!=', '&&', '||'].includes(two)) {
      tokens.push({ type: 'op', raw: two });
      i += 2;
      continue;
    }

    // Single-char punctuation / operators
    if (ch === '(') {
      tokens.push({ type: 'lparen', raw: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', raw: ')' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', raw: ',' });
      i++;
      continue;
    }
    if ('+-*/%^<>!'.includes(ch)) {
      tokens.push({ type: 'op', raw: ch });
      i++;
      continue;
    }

    // Standard identifier / function name
    if (/[a-zA-Z_Δ]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[a-zA-Z0-9_Δ]/.test(input[j])) j++;
      tokens.push({ type: 'ident', raw: input.slice(i, j) });
      i = j;
      continue;
    }

    // Skip unknown character gracefully
    i++;
  }

  tokens.push({ type: 'eof', raw: '' });
  return tokens;
}

export function tokenizeForDisplay(expr: string, knownIdents: string[]): DisplayToken[] {
  const result: DisplayToken[] = [];
  let i = 0;
  const n = expr.length;
  let textBuf = '';

  const flushText = () => {
    if (textBuf) {
      result.push({ kind: 'text', text: textBuf });
      textBuf = '';
    }
  };

  while (i < n) {
    const ch = expr[i];
    // Preserve string literals as text
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < n && expr[j] !== quote) {
        if (expr[j] === '\\' && j + 1 < n) j += 2;
        else j++;
      }
      if (j < n) j++;
      textBuf += expr.slice(i, j);
      i = j;
      continue;
    }

    let matchedKnown: string | null = null;
    for (const ident of knownIdents) {
      if (matchesKnownAt(expr, i, ident)) {
        matchedKnown = ident;
        break;
      }
    }
    if (matchedKnown) {
      flushText();
      result.push({ kind: 'pill', text: matchedKnown });
      i += matchedKnown.length;
      continue;
    }

    // Number literal
    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < n && /[0-9]/.test(expr[i + 1]))) {
      // Make sure not immediately preceded by identifier char
      if (i === 0 || !/[a-zA-Z_#]/.test(expr[i - 1])) {
        let j = i;
        while (j < n && /[0-9.]/.test(expr[j])) j++;
        let isPercent = false;
        let num = parseFloat(expr.slice(i, j));
        if (j < n && expr[j] === '%') {
          isPercent = true;
          j++;
        }
        flushText();
        result.push({
          kind: 'number',
          text: expr.slice(i, j),
          value: isPercent ? num : num,
          isPercent,
        });
        i = j;
        continue;
      }
    }

    textBuf += ch;
    i++;
  }
  flushText();
  return result;
}

export function extractDependencies(expr: string, knownIdents: string[]): string[] {
  const tokens = lex(expr, knownIdents);
  const deps = new Set<string>();
  for (const tok of tokens) {
    if (tok.type === 'ident' && !BUILTIN_FUNCS.has(tok.raw)) {
      deps.add(tok.raw);
    }
  }
  return Array.from(deps);
}

export function renameIdentifierInExpr(expr: string, oldName: string, newName: string, knownIdents: string[]): string {
  if (!expr || !oldName || oldName === newName) return expr;
  const allIdents = Array.from(new Set([...knownIdents, oldName])).sort((a, b) => b.length - a.length);
  const parts: string[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < expr.length && expr[j] !== quote) {
        if (expr[j] === '\\' && j + 1 < expr.length) j += 2;
        else j++;
      }
      if (j < expr.length) j++;
      parts.push(expr.slice(i, j));
      i = j;
      continue;
    }
    let matched: string | null = null;
    for (const ident of allIdents) {
      if (matchesKnownAt(expr, i, ident)) {
        matched = ident;
        break;
      }
    }
    if (matched) {
      if (matched === oldName) {
        parts.push(newName);
      } else if (matched === `min ${oldName}`) {
        parts.push(`min ${newName}`);
      } else if (matched === `avg ${oldName}`) {
        parts.push(`avg ${newName}`);
      } else if (matched === `max ${oldName}`) {
        parts.push(`max ${newName}`);
      } else if (matched === `sum of ${oldName}s`) {
        parts.push(`sum of ${newName}s`);
      } else if (matched === `sum of ${oldName}`) {
        parts.push(`sum of ${newName}`);
      } else if (matched === `# of ${oldName}s`) {
        parts.push(`# of ${newName}s`);
      } else if (matched === `# of ${oldName}`) {
        parts.push(`# of ${newName}`);
      } else if (matched === `all ${oldName}s`) {
        parts.push(`all ${newName}s`);
      } else {
        parts.push(matched);
      }
      i += matched.length;
      continue;
    }
    parts.push(ch);
    i++;
  }
  return parts.join('');
}

function resolveIdentifier(name: string, scope: ExprScope): Value {
  if (name === '# of columns') return scope.columnCount;
  if (name === 'pi' || name === 'PI') return Math.PI;
  if (name === 'true') return 1;
  if (name === 'false') return 0;
  if (name === 'none' || name === 'transparent') return 'rgba(0, 0, 0, 0)';
  if (name === 'i' || name === 'index') {
    return (scope.index ?? 0) + 1;
  }

  // Direct measurement lookup
  if (scope.measurements && name in scope.measurements) {
    return scope.measurements[name];
  }

  // Direct scalar lookup
  if (name in scope.values) {
    return scope.values[name];
  }

  // Direct array lookup -> returns value at active index (or entire array if index is undefined? No, default index 0)
  if (name in scope.arrays) {
    const arr = scope.arrays[name];
    if (arr.length === 0) return 0;
    const idx = Math.max(0, Math.min(arr.length - 1, scope.index ?? 0));
    return arr[idx] ?? 0;
  }

  // Reductions on arrays
  for (const [arrName, arr] of Object.entries(scope.arrays)) {
    if (name === `min ${arrName}`) {
      return arr.length ? Math.min(...arr) : 0;
    }
    if (name === `max ${arrName}`) {
      return arr.length ? Math.max(...arr) : 0;
    }
    if (name === `avg ${arrName}`) {
      return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
    }
    if (name === `sum of ${arrName}s` || name === `sum of ${arrName}`) {
      return arr.reduce((a, b) => a + b, 0);
    }
    if (name === `# of ${arrName}s` || name === `# of ${arrName}`) {
      return arr.length;
    }
    if (name === `all ${arrName}s` || name === `all ${arrName}`) {
      return [...arr];
    }
  }

  return 0;
}

function asNum(v: Value): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  }
  return v.length > 0 ? v[0] : 0;
}

function callBuiltin(name: string, args: Value[]): Value {
  const nums = args.map(asNum);
  switch (name) {
    case 'sin':
      return Math.sin(nums[0] ?? 0);
    case 'cos':
      return Math.cos(nums[0] ?? 0);
    case 'tan':
      return Math.tan(nums[0] ?? 0);
    case 'asin':
      return Math.asin(nums[0] ?? 0);
    case 'acos':
      return Math.acos(nums[0] ?? 0);
    case 'atan':
      return Math.atan(nums[0] ?? 0);
    case 'atan2':
      return Math.atan2(nums[0] ?? 0, nums[1] ?? 0);
    case 'abs':
      return Math.abs(nums[0] ?? 0);
    case 'sqrt':
      return Math.sqrt(Math.max(0, nums[0] ?? 0));
    case 'pow':
      return Math.pow(nums[0] ?? 0, nums[1] ?? 1);
    case 'floor':
      return Math.floor(nums[0] ?? 0);
    case 'ceil':
      return Math.ceil(nums[0] ?? 0);
    case 'round': {
      const v = nums[0] ?? 0;
      const dec = nums[1] ?? 0;
      const p = Math.pow(10, dec);
      return Math.round(v * p) / p;
    }
    case 'min':
      return nums.length ? Math.min(...nums) : 0;
    case 'max':
      return nums.length ? Math.max(...nums) : 0;
    case 'log':
      return Math.log(Math.max(1e-9, nums[0] ?? 1));
    case 'exp':
      return Math.exp(nums[0] ?? 0);
    case 'clamp':
      return Math.max(nums[1] ?? 0, Math.min(nums[2] ?? 1, nums[0] ?? 0));
    case 'lerp':
      return (nums[0] ?? 0) + ((nums[1] ?? 1) - (nums[0] ?? 0)) * (nums[2] ?? 0);
    case 'fixed':
    case 'format': {
      const v = nums[0] ?? 0;
      const dec = nums[1] ?? 1;
      return v.toFixed(Math.max(0, Math.min(6, Math.round(dec))));
    }
    case 'rgb':
    case 'rgba': {
      let r = nums[0] ?? 0;
      let g = nums[1] ?? 0;
      let b = nums[2] ?? 0;
      const a = nums[3] !== undefined ? nums[3] : 1;
      if (r > 1 || g > 1 || b > 1) {
        r /= 255;
        g /= 255;
        b /= 255;
      }
      return rgbaToCss({ r: clamp01(r), g: clamp01(g), b: clamp01(b), a: clamp01(a) });
    }
    case 'hsl':
    case 'hsla': {
      const h = nums[0] ?? 0;
      let s = nums[1] ?? 0.7;
      let l = nums[2] ?? 0.55;
      const a = nums[3] !== undefined ? nums[3] : 1;
      if (s > 1) s /= 100;
      if (l > 1) l /= 100;
      return rgbaToCss(hslaToRgba(h, s, l, a));
    }
    case 'if': {
      const cond = asNum(args[0] ?? 0);
      return cond !== 0 ? (args[1] ?? 0) : (args[2] ?? 0);
    }
    case 'choose': {
      if (args.length < 2) return '';
      const idx = Math.round(asNum(args[0] ?? 1));
      const clamped = Math.max(1, Math.min(args.length - 1, idx));
      return args[clamped] ?? '';
    }
    default:
      return 0;
  }
}

export function evalExpr(expr: string, scope: ExprScope, knownIdents?: string[]): Value {
  const trimmed = (expr ?? '').trim();
  if (!trimmed) return 0;

  // Fast path: plain numeric literal
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return parseFloat(trimmed);
  }
  if (/^-?\d+(\.\d+)?%$/.test(trimmed)) {
    return parseFloat(trimmed) / 100;
  }

  // Fast path: static CSS color literal
  const staticColor = parseColorString(trimmed);
  if (staticColor) {
    return rgbaToCss(staticColor);
  }

  const idents =
    knownIdents ??
    buildKnownIdentifiers({
      scalarNames: Object.keys(scope.values),
      arrayNames: Object.keys(scope.arrays),
      measurementNames: Object.keys(scope.measurements ?? {}),
    });

  const tokens = lex(trimmed, idents);
  let pos = 0;

  const peek = () => tokens[pos] ?? { type: 'eof', raw: '' };
  const consume = () => tokens[pos++];

  function parseOr(): Value {
    let left = parseAnd();
    while (peek().type === 'op' && peek().raw === '||') {
      consume();
      const right = parseAnd();
      left = asNum(left) !== 0 || asNum(right) !== 0 ? 1 : 0;
    }
    return left;
  }

  function parseAnd(): Value {
    let left = parseComparison();
    while (peek().type === 'op' && peek().raw === '&&') {
      consume();
      const right = parseComparison();
      left = asNum(left) !== 0 && asNum(right) !== 0 ? 1 : 0;
    }
    return left;
  }

  function parseComparison(): Value {
    let left = parseAdditive();
    while (peek().type === 'op' && ['==', '!=', '<', '<=', '>', '>='].includes(peek().raw)) {
      const op = consume().raw;
      const right = parseAdditive();
      const a = asNum(left);
      const b = asNum(right);
      switch (op) {
        case '==':
          left = typeof left === 'string' && typeof right === 'string' ? (left === right ? 1 : 0) : Math.abs(a - b) < 1e-9 ? 1 : 0;
          break;
        case '!=':
          left = typeof left === 'string' && typeof right === 'string' ? (left !== right ? 1 : 0) : Math.abs(a - b) >= 1e-9 ? 1 : 0;
          break;
        case '<':
          left = a < b ? 1 : 0;
          break;
        case '<=':
          left = a <= b ? 1 : 0;
          break;
        case '>':
          left = a > b ? 1 : 0;
          break;
        case '>=':
          left = a >= b ? 1 : 0;
          break;
      }
    }
    return left;
  }

  function parseAdditive(): Value {
    let left = parseMultiplicative();
    while (peek().type === 'op' && (peek().raw === '+' || peek().raw === '-')) {
      const op = consume().raw;
      const right = parseMultiplicative();
      if (op === '+') {
        if (typeof left === 'string' || typeof right === 'string') {
          left = `${left}${right}`;
        } else {
          left = asNum(left) + asNum(right);
        }
      } else {
        left = asNum(left) - asNum(right);
      }
    }
    return left;
  }

  function parseMultiplicative(): Value {
    let left = parsePower();
    while (peek().type === 'op' && (peek().raw === '*' || peek().raw === '/' || peek().raw === '%')) {
      const op = consume().raw;
      const right = parsePower();
      const a = asNum(left);
      const b = asNum(right);
      if (op === '*') left = a * b;
      else if (op === '/') left = Math.abs(b) < 1e-12 ? 0 : a / b;
      else left = Math.abs(b) < 1e-12 ? 0 : a % b;
    }
    return left;
  }

  function parsePower(): Value {
    let left = parseUnary();
    if (peek().type === 'op' && peek().raw === '^') {
      consume();
      const right = parsePower();
      left = Math.pow(asNum(left), asNum(right));
    }
    return left;
  }

  function parseUnary(): Value {
    if (peek().type === 'op' && peek().raw === '-') {
      consume();
      return -asNum(parseUnary());
    }
    if (peek().type === 'op' && peek().raw === '+') {
      consume();
      return asNum(parseUnary());
    }
    if (peek().type === 'op' && peek().raw === '!') {
      consume();
      return asNum(parseUnary()) === 0 ? 1 : 0;
    }
    return parsePrimary();
  }

  function parsePrimary(): Value {
    const tok = peek();
    if (tok.type === 'number') {
      consume();
      return tok.numValue ?? 0;
    }
    if (tok.type === 'string') {
      consume();
      return tok.raw;
    }
    if (tok.type === 'lparen') {
      consume();
      const val = parseOr();
      if (peek().type === 'rparen') consume();
      return val;
    }
    if (tok.type === 'ident') {
      consume();
      if (peek().type === 'lparen') {
        consume();
        const args: Value[] = [];
        if (peek().type !== 'rparen') {
          args.push(parseOr());
          while (peek().type === 'comma') {
            consume();
            args.push(parseOr());
          }
        }
        if (peek().type === 'rparen') consume();
        return callBuiltin(tok.raw, args);
      }
      return resolveIdentifier(tok.raw, scope);
    }
    return 0;
  }

  try {
    return parseOr();
  } catch {
    return 0;
  }
}

export function evalNum(expr: string, scope: ExprScope, knownIdents?: string[]): number {
  return asNum(evalExpr(expr, scope, knownIdents));
}

export function evalString(expr: string, scope: ExprScope, knownIdents?: string[]): string {
  const val = evalExpr(expr, scope, knownIdents);
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '0';
    return Number(val.toFixed(1)).toString();
  }
  if (Array.isArray(val)) return `[${val.join(', ')}]`;
  return String(val);
}

export function evalColor(expr: string | undefined, fallback: string, scope: ExprScope, knownIdents?: string[]): string {
  if (!expr) return fallback;
  const trimmed = expr.trim();
  if (!trimmed || trimmed === 'none' || trimmed === 'transparent') return 'rgba(0, 0, 0, 0)';
  const val = evalExpr(trimmed, scope, knownIdents);
  if (typeof val === 'string') {
    const parsed = parseColorString(val);
    return parsed ? rgbaToCss(parsed) : val;
  }
  return fallback;
}
