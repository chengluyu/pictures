import React, { useRef } from 'react';
import {
  clamp01,
  formatRgbaExpr,
  hsvaToRgba,
  parseColorString,
  rgbaToCss,
  rgbaToHsva,
  type HSVA,
} from '../engine/colors';

interface ColorPickerProps {
  value: string;
  onChange: (rgbaExpr: string) => void;
}

export const ColorPicker: React.FC<ColorPickerProps> = ({ value, onChange }) => {
  const rgba = parseColorString(value) ?? { r: 0.9, g: 0.25, b: 0.65, a: 1 };
  const hsva = rgbaToHsva(rgba);
  const pureHueCss = rgbaToCss(hsvaToRgba({ h: hsva.h, s: 1, v: 1, a: 1 }));
  const opaqueCss = rgbaToCss({ ...rgba, a: 1 });

  const svRef = useRef<HTMLDivElement | null>(null);
  const hueRef = useRef<HTMLDivElement | null>(null);
  const alphaRef = useRef<HTMLDivElement | null>(null);

  const emit = (next: HSVA) => {
    onChange(formatRgbaExpr(hsvaToRgba(next)));
  };

  const bindDrag = (
    elRef: React.RefObject<HTMLDivElement | null>,
    update: (nx: number, ny: number) => void
  ) => (e: React.PointerEvent) => {
    e.stopPropagation();
    const el = elRef.current;
    if (!el) return;
    el.setPointerCapture(e.pointerId);
    const apply = (clientX: number, clientY: number) => {
      const r = el.getBoundingClientRect();
      const nx = clamp01((clientX - r.left) / r.width);
      const ny = clamp01((clientY - r.top) / r.height);
      update(nx, ny);
    };
    apply(e.clientX, e.clientY);
    const onMove = (ev: PointerEvent) => apply(ev.clientX, ev.clientY);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="color-picker-popup" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <div className="color-picker-top">
        <div
          ref={svRef}
          className="cp-sv-box"
          style={{ backgroundColor: pureHueCss }}
          onPointerDown={bindDrag(svRef, (nx, ny) => emit({ ...hsva, s: nx, v: 1 - ny }))}
        >
          <div className="cp-sv-white" />
          <div className="cp-sv-black" />
          <div
            className="cp-sv-cursor"
            style={{ left: `${hsva.s * 100}%`, top: `${(1 - hsva.v) * 100}%` }}
          />
        </div>
        <div
          ref={hueRef}
          className="cp-hue-bar"
          onPointerDown={bindDrag(hueRef, (_nx, ny) => emit({ ...hsva, h: ny }))}
        >
          <div className="cp-hue-cursor" style={{ top: `${hsva.h * 100}%` }} />
        </div>
      </div>
      <div
        ref={alphaRef}
        className="cp-alpha-bar"
        onPointerDown={bindDrag(alphaRef, (nx) => emit({ ...hsva, a: nx }))}
      >
        <div
          className="cp-alpha-grad"
          style={{ background: `linear-gradient(to right, rgba(0,0,0,0), ${opaqueCss})` }}
        />
        <div className="cp-alpha-cursor" style={{ left: `${hsva.a * 100}%` }} />
      </div>
    </div>
  );
};
