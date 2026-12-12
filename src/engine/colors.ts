export interface RGBA {
  r: number; // 0..1
  g: number; // 0..1
  b: number; // 0..1
  a: number; // 0..1
}

export interface HSVA {
  h: number; // 0..1
  s: number; // 0..1
  v: number; // 0..1
  a: number; // 0..1
}

export function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

export function formatRgbaExpr(c: RGBA): string {
  const fmt = (n: number) => clamp01(n).toFixed(3);
  return `rgba(${fmt(c.r)}, ${fmt(c.g)}, ${fmt(c.b)}, ${fmt(c.a)})`;
}

export function rgbaToCss(c: RGBA): string {
  const r = Math.round(clamp01(c.r) * 255);
  const g = Math.round(clamp01(c.g) * 255);
  const b = Math.round(clamp01(c.b) * 255);
  const a = clamp01(c.a);
  return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(4))})`;
}

export function hslaToRgba(h: number, s: number, l: number, a = 1): RGBA {
  // h is in turns (0..1), wraps around; if > 1.001 assume degrees
  const hue = Math.abs(h) > 1.001 ? (((h % 360) + 360) % 360) / 360 : ((h % 1) + 1) % 1;
  const sat = clamp01(s);
  const light = clamp01(l);
  if (sat === 0) {
    return { r: light, g: light, b: light, a: clamp01(a) };
  }
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
  const p = 2 * light - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return {
    r: hue2rgb(hue + 1 / 3),
    g: hue2rgb(hue),
    b: hue2rgb(hue - 1 / 3),
    a: clamp01(a),
  };
}

export function hsvaToRgba(hsva: HSVA): RGBA {
  const h = ((hsva.h % 1) + 1) % 1;
  const s = clamp01(hsva.s);
  const v = clamp01(hsva.v);
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  let r = 0,
    g = 0,
    b = 0;
  switch (i % 6) {
    case 0:
      r = v;
      g = t;
      b = p;
      break;
    case 1:
      r = q;
      g = v;
      b = p;
      break;
    case 2:
      r = p;
      g = v;
      b = t;
      break;
    case 3:
      r = p;
      g = q;
      b = v;
      break;
    case 4:
      r = t;
      g = p;
      b = v;
      break;
    case 5:
      r = v;
      g = p;
      b = q;
      break;
  }
  return { r, g, b, a: clamp01(hsva.a) };
}

export function rgbaToHsva(c: RGBA): HSVA {
  const r = clamp01(c.r);
  const g = clamp01(c.g);
  const b = clamp01(c.b);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  const s = max === 0 ? 0 : d / max;
  const v = max;
  if (d !== 0) {
    switch (max) {
      case r:
        h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        break;
      case g:
        h = ((b - r) / d + 2) / 6;
        break;
      case b:
        h = ((r - g) / d + 4) / 6;
        break;
    }
  }
  return { h, s, v, a: clamp01(c.a) };
}

export function parseColorString(raw: string): RGBA | null {
  if (!raw || typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  if (s === 'none' || s === 'transparent') {
    return { r: 0, g: 0, b: 0, a: 0 };
  }
  if (s === 'black') return { r: 0, g: 0, b: 0, a: 1 };
  if (s === 'white') return { r: 1, g: 1, b: 1, a: 1 };
  if (s === 'red') return { r: 1, g: 0, b: 0, a: 1 };
  if (s === 'blue') return { r: 0, g: 0, b: 1, a: 1 };
  if (s === 'green') return { r: 0, g: 0.5, b: 0, a: 1 };
  if (s === 'orange') return { r: 1, g: 0.55, b: 0, a: 1 };
  if (s === 'pink') return { r: 0.98, g: 0.28, b: 0.72, a: 1 };

  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (hexMatch) {
    const h = hexMatch[1];
    if (h.length === 3) {
      return {
        r: parseInt(h[0] + h[0], 16) / 255,
        g: parseInt(h[1] + h[1], 16) / 255,
        b: parseInt(h[2] + h[2], 16) / 255,
        a: 1,
      };
    }
    if (h.length === 6) {
      return {
        r: parseInt(h.slice(0, 2), 16) / 255,
        g: parseInt(h.slice(2, 4), 16) / 255,
        b: parseInt(h.slice(4, 6), 16) / 255,
        a: 1,
      };
    }
    return {
      r: parseInt(h.slice(0, 2), 16) / 255,
      g: parseInt(h.slice(2, 4), 16) / 255,
      b: parseInt(h.slice(4, 6), 16) / 255,
      a: parseInt(h.slice(6, 8), 16) / 255,
    };
  }

  const rgbaMatch = /^rgba?\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)(?:\s*,\s*([-\d.]+))?\s*\)$/.exec(s);
  if (rgbaMatch) {
    let r = parseFloat(rgbaMatch[1]);
    let g = parseFloat(rgbaMatch[2]);
    let b = parseFloat(rgbaMatch[3]);
    const a = rgbaMatch[4] !== undefined ? parseFloat(rgbaMatch[4]) : 1;
    // Bret Victor's tool uses 0..1 floats in rgba(r,g,b,a); if any rgb > 1 assume 0..255 CSS scale
    if (r > 1 || g > 1 || b > 1) {
      r /= 255;
      g /= 255;
      b /= 255;
    }
    return { r: clamp01(r), g: clamp01(g), b: clamp01(b), a: clamp01(a) };
  }

  const hslaMatch = /^hsla?\(\s*([-\d.]+)\s*,\s*([-\d.]+)%?\s*,\s*([-\d.]+)%?(?:\s*,\s*([-\d.]+))?\s*\)$/.exec(s);
  if (hslaMatch) {
    const h = parseFloat(hslaMatch[1]);
    let sat = parseFloat(hslaMatch[2]);
    let light = parseFloat(hslaMatch[3]);
    const a = hslaMatch[4] !== undefined ? parseFloat(hslaMatch[4]) : 1;
    if (sat > 1) sat /= 100;
    if (light > 1) light /= 100;
    return hslaToRgba(h, sat, light, a);
  }

  return null;
}

export function isColorLiteral(raw: string): boolean {
  return parseColorString(raw) !== null;
}

export function toCssColor(raw: string): string {
  const parsed = parseColorString(raw);
  if (parsed) return rgbaToCss(parsed);
  return raw;
}
