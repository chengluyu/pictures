import React, { useState } from 'react';
import { isColorLiteral, parseColorString, rgbaToCss } from '../engine/colors';
import { getShapeMeasurements } from '../engine/geometry';
import type { Picture, Shape, ShapeStyle } from '../engine/types';
import { ColorPicker } from './ColorPicker';
import { ExprPillInput, startPillDrag } from './ExprPillInput';
import { CloseIcon } from './Icons';
import { ScrubNumber } from './ScrubNumber';

interface ObjectInspectorProps {
  shape: Shape;
  anchorX: number;
  anchorY: number;
  canvasWidth: number;
  canvasHeight: number;
  knownIdents: string[];
  allPictures: Record<string, Picture>;
  onUpdateStyle: (stepId: string, patch: Partial<ShapeStyle>) => void;
  onUpdatePictureOverrides: (
    stepId: string,
    overrides: Record<string, string>,
    arrayOverrides: Record<string, number[]>
  ) => void;
  onToggleGuide: (stepId: string) => void;
  onToggleClip: (stepId: string) => void;
  onClose: () => void;
}

export const ObjectInspector: React.FC<ObjectInspectorProps> = ({
  shape,
  anchorX,
  anchorY,
  canvasWidth,
  canvasHeight,
  knownIdents,
  allPictures,
  onUpdateStyle,
  onUpdatePictureOverrides,
  onToggleGuide,
  onToggleClip,
  onClose,
}) => {
  const [openPickerField, setOpenPickerField] = useState<string | null>(null);
  const measurements = getShapeMeasurements(shape);

  const popW = 338;
  const left = Math.max(8, Math.min(canvasWidth - popW - 8, anchorX - popW / 2));
  const placeBelow = anchorY < canvasHeight * 0.44;
  const top = placeBelow ? Math.min(canvasHeight - 250, anchorY + 16) : Math.max(10, anchorY - 252);
  const caretLeft = Math.max(18, Math.min(popW - 18, anchorX - left));

  const renderColorRow = (
    label: string,
    fieldKey: string,
    exprVal: string,
    resolvedCss: string,
    onChange: (v: string) => void
  ) => {
    const parsed = parseColorString(resolvedCss) ?? { r: 0, g: 0, b: 0, a: 0 };
    const css = rgbaToCss(parsed);
    return (
      <div className="insp-row" key={fieldKey}>
        <span
          className="var-pill insp-pill"
          draggable
          onDragStart={(e) => startPillDrag(e, label)}
          title={label}
        >
          <span className="pill-label">{label}</span>
        </span>
        <div className="insp-val-cell">
          <button
            className="color-swatch-btn"
            title="Open color picker"
            onClick={(e) => {
              e.stopPropagation();
              setOpenPickerField((prev) => (prev === fieldKey ? null : fieldKey));
            }}
          >
            <span className="color-swatch-fill" style={{ backgroundColor: css }} />
          </button>
          <ExprPillInput
            expr={exprVal}
            knownIdents={knownIdents}
            compact
            className="insp-color-expr"
            onChange={onChange}
          />
          {openPickerField === fieldKey && (
            <div className="insp-picker-float">
              <ColorPicker value={resolvedCss} onChange={onChange} />
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderPictureDataRows = () => {
    if (shape.kind !== 'picture') return null;
    const childPic = allPictures[shape.pictureId];
    if (!childPic) return null;

    return (
      <>
        {childPic.scalars.map((sc) => {
          const overrideExpr = shape.overrides[sc.name] ?? sc.expr;
          const evaluated = shape.childData.scalars[sc.name];
          const isColor =
            sc.kind === 'color' ||
            isColorLiteral(overrideExpr) ||
            (typeof evaluated === 'string' && isColorLiteral(evaluated));
          const label = `${shape.name}'s ${sc.name}`;

          if (isColor) {
            const css = typeof evaluated === 'string' ? evaluated : overrideExpr;
            return renderColorRow(label, `ov-${sc.name}`, overrideExpr, css, (next) => {
              onUpdatePictureOverrides(
                shape.stepId,
                { ...shape.overrides, [sc.name]: next },
                shape.arrayOverrides
              );
            });
          }

          return (
            <div className="insp-row" key={sc.id}>
              <span className="var-pill insp-pill" title={label}>
                <span className="pill-label">{label}</span>
              </span>
              <div className="insp-val-cell">
                <ExprPillInput
                  expr={overrideExpr}
                  knownIdents={knownIdents}
                  compact
                  onChange={(next) => {
                    onUpdatePictureOverrides(
                      shape.stepId,
                      { ...shape.overrides, [sc.name]: next },
                      shape.arrayOverrides
                    );
                  }}
                />
              </div>
            </div>
          );
        })}

        {childPic.arrays
          .filter((a) => a.mode === 'values')
          .map((arr) => {
            const vals = shape.arrayOverrides[arr.name] ?? shape.childData.arrays[arr.name] ?? arr.values;
            const label = `${shape.name}'s ${arr.name}`;
            return (
              <div className="insp-row insp-array-row" key={arr.id}>
                <span className="var-pill insp-pill" title={label}>
                  <span className="pill-label">{label}</span>
                </span>
                <div className="insp-array-cells">
                  {vals.slice(0, 5).map((v, idx) => (
                    <ScrubNumber
                      key={idx}
                      value={v}
                      className="insp-mini-num"
                      onChange={(next) => {
                        const nextArr = [...vals];
                        nextArr[idx] = next;
                        const nextOverrides = { ...shape.overrides };
                        delete nextOverrides[arr.name];
                        onUpdatePictureOverrides(shape.stepId, nextOverrides, {
                          ...shape.arrayOverrides,
                          [arr.name]: nextArr,
                        });
                      }}
                    />
                  ))}
                  {vals.length > 5 && <span className="insp-more">+{vals.length - 5}</span>}
                </div>
              </div>
            );
          })}
      </>
    );
  };

  return (
    <div
      className={`object-inspector ${placeBelow ? 'caret-top' : 'caret-bottom'}`}
      style={{ left, top, width: popW }}
      onClick={(e) => {
        e.stopPropagation();
        setOpenPickerField(null);
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className={`insp-caret ${placeBelow ? 'top' : 'bottom'}`}
        style={{ left: caretLeft }}
      />

      <div className="insp-header">
        <span>Data</span>
        <div className="insp-header-right">
          <button
            className={`insp-flag-btn ${shape.isGuide ? 'active' : ''}`}
            onClick={() => onToggleGuide(shape.stepId)}
            title="Toggle guide (G)"
          >
            guide
          </button>
          {(shape.kind === 'rect' || shape.kind === 'circle' || shape.kind === 'path') && (
            <button
              className={`insp-flag-btn ${shape.isClip ? 'active' : ''}`}
              onClick={() => onToggleClip(shape.stepId)}
              title="Toggle clip (K)"
            >
              clip
            </button>
          )}
          <button className="insp-close-btn" onClick={onClose} aria-label="Close inspector">
            <CloseIcon size={10} />
          </button>
        </div>
      </div>

      <div className="insp-section">
        {shape.kind === 'picture' ? (
          renderPictureDataRows()
        ) : shape.kind === 'text' ? (
          <>
            <div className="insp-row">
              <span className="var-pill insp-pill" title={`${shape.name}'s text`}>
                <span className="pill-label">{shape.name}&apos;s text</span>
              </span>
              <div className="insp-val-cell">
                <ExprPillInput
                  expr={shape.rawStyle?.text ?? '"Hi!"'}
                  knownIdents={knownIdents}
                  compact
                  onChange={(next) => onUpdateStyle(shape.stepId, { text: next })}
                />
              </div>
            </div>
            {renderColorRow(
              `${shape.name}'s text color`,
              'fillColor',
              shape.rawStyle?.fillColor ?? shape.style.fillColor,
              shape.style.fillColor,
              (next) => onUpdateStyle(shape.stepId, { fillColor: next })
            )}
            <div className="insp-row">
              <span className="var-pill insp-pill" title={`${shape.name}'s font`}>
                <span className="pill-label">{shape.name}&apos;s font</span>
              </span>
              <div className="insp-val-cell">
                <input
                  className="insp-text-input"
                  value={(shape.rawStyle?.font ?? shape.style.font ?? 'normal 24px Helvetica').replace(/^"|"$/g, '')}
                  onChange={(e) => onUpdateStyle(shape.stepId, { font: `"${e.target.value.replace(/^"|"$/g, '')}"` })}
                  onKeyDown={(e) => e.stopPropagation()}
                />
              </div>
            </div>
            <div className="insp-row">
              <span className="var-pill insp-pill" title={`${shape.name}'s align`}>
                <span className="pill-label">{shape.name}&apos;s align</span>
              </span>
              <div className="insp-val-cell">
                {(['left', 'center', 'right'] as const).map((al) => (
                  <button
                    key={al}
                    className={`insp-align-btn ${(shape.style.align ?? 'center') === al ? 'active' : ''}`}
                    onClick={() => onUpdateStyle(shape.stepId, { align: al })}
                  >
                    {al}
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <>
            {shape.kind !== 'line' &&
              shape.kind !== 'magnet' &&
              renderColorRow(
                `${shape.name}'s fill color`,
                'fillColor',
                shape.rawStyle?.fillColor ?? shape.style.fillColor,
                shape.style.fillColor,
                (next) => onUpdateStyle(shape.stepId, { fillColor: next })
              )}
            {shape.kind !== 'magnet' &&
              renderColorRow(
                `${shape.name}'s stroke color`,
                'strokeColor',
                shape.rawStyle?.strokeColor ?? shape.style.strokeColor,
                shape.style.strokeColor,
                (next) => onUpdateStyle(shape.stepId, { strokeColor: next })
              )}
            {shape.kind !== 'magnet' && (
              <div className="insp-row">
                <span className="var-pill insp-pill" title={`${shape.name}'s line width`}>
                  <span className="pill-label">{shape.name}&apos;s line width</span>
                </span>
                <div className="insp-val-cell">
                  <ExprPillInput
                    expr={shape.rawStyle?.lineWidth ?? String(shape.style.lineWidth)}
                    knownIdents={knownIdents}
                    compact
                    onChange={(next) => onUpdateStyle(shape.stepId, { lineWidth: next })}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <div className="insp-header sub">
        <span>Measurements</span>
      </div>
      <div className="insp-section">
        {Object.entries(measurements).map(([k, v]) => (
          <div className="insp-row" key={k}>
            <span
              className="var-pill insp-pill"
              draggable
              onDragStart={(e) => startPillDrag(e, k)}
              title={`${k} — drag into any formula or step`}
            >
              <span className="pill-label">{k}</span>
            </span>
            <span className="insp-meas-val">{Number(v.toFixed(4))}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
