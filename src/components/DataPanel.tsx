import React, { useEffect, useState } from 'react';
import { isColorLiteral, parseColorString, rgbaToCss } from '../engine/colors';
import { buildKnownIdentifiers } from '../engine/expr';
import type { ArrayVar, EvaluatedData, Picture, ScalarVar } from '../engine/types';
import { ColorPicker } from './ColorPicker';
import { ExprPillInput, startPillDrag } from './ExprPillInput';
import { CheckIcon, ChevronDownIcon, CloseIcon, PlusIcon, TableIcon } from './Icons';
import { ScrubNumber } from './ScrubNumber';

interface DataPanelProps {
  picture: Picture;
  evalData: EvaluatedData;
  activeColumnIndex: number; // 0-based
  replayScrub?: { name: string; display: string } | null;
  onSelectColumn: (idx: number) => void;
  onAddScalar: (kind?: 'number' | 'color') => void;
  onUpdateScalar: (id: string, patch: Partial<ScalarVar>) => void;
  onDeleteScalar: (id: string) => void;
  onRenameVariable: (oldName: string, newName: string) => void;
  onAddArray: (mode?: 'values' | 'formula') => void;
  onUpdateArray: (id: string, patch: Partial<ArrayVar>) => void;
  onDeleteArray: (id: string) => void;
  onAddColumn: () => void;
  onRemoveColumn: (colIdx: number) => void;
  onPasteDataset: (rows: { name: string; values: number[] }[]) => void;
}

export const DataPanel: React.FC<DataPanelProps> = ({
  picture,
  evalData,
  activeColumnIndex,
  replayScrub = null,
  onSelectColumn,
  onAddScalar,
  onUpdateScalar,
  onDeleteScalar,
  onRenameVariable,
  onAddArray,
  onUpdateArray,
  onDeleteArray,
  onAddColumn,
  onRemoveColumn,
  onPasteDataset,
}) => {
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [openColorScalar, setOpenColorScalar] = useState<{ id: string; x: number; y: number } | null>(null);
  const [openReductionMenu, setOpenReductionMenu] = useState<{ arrayId: string; x: number; y: number } | null>(null);
  const [addMenuPos, setAddMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [editingFormulaArrayId, setEditingFormulaArrayId] = useState<string | null>(null);
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [csvText, setCsvText] = useState('');

  const knownIdents = buildKnownIdentifiers({
    scalarNames: picture.scalars.map((s) => s.name),
    arrayNames: picture.arrays.map((a) => a.name),
  });

  const colCount = Math.max(evalData.columnCount, 1);

  const commitRename = (oldName: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed && trimmed !== oldName) {
      onRenameVariable(oldName, trimmed);
    }
    setRenamingKey(null);
  };

  const formatVal = (val: number | string | number[] | undefined) => {
    if (val === undefined) return '0';
    if (typeof val === 'number') {
      if (!Number.isFinite(val)) return '0';
      if (Number.isInteger(val)) return String(val);
      return Number(val.toFixed(2)).toString();
    }
    if (Array.isArray(val)) return `[${val.join(',')}]`;
    return val;
  };

  const parseCsvAndImport = () => {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const parsedRows: { name: string; values: number[] }[] = [];
    for (let i = 0; i < lines.length; i++) {
      const cells = lines[i].split(/[,\t;]+/).map((c) => c.trim());
      if (cells.length >= 2 && Number.isNaN(Number(cells[0])) && !Number.isNaN(Number(cells[1]))) {
        parsedRows.push({
          name: cells[0],
          values: cells.slice(1).map((v) => Number(v) || 0),
        });
      } else {
        const nums = cells.map((v) => Number(v)).filter((v) => !Number.isNaN(v));
        if (nums.length > 0) {
          parsedRows.push({ name: `series ${i + 1}`, values: nums });
        }
      }
    }
    if (parsedRows.length > 0) {
      onPasteDataset(parsedRows);
      setCsvText('');
      setShowCsvImport(false);
    }
  };

  const closeAllMenus = () => {
    setOpenReductionMenu(null);
    setOpenColorScalar(null);
    setAddMenuPos(null);
  };

  useEffect(() => {
    if (!openReductionMenu && !openColorScalar && !addMenuPos) return;
    const onWinClick = () => closeAllMenus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAllMenus();
    };
    window.addEventListener('click', onWinClick);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', onWinClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [openReductionMenu, openColorScalar, addMenuPos]);

  return (
    <section className="panel data-panel" onClick={closeAllMenus}>
      <div className="panel-header">
        <span>Data</span>
        <div className="panel-header-actions">
          <button
            className="panel-hdr-btn"
            title="Import CSV / tab-separated data"
            onClick={(e) => {
              e.stopPropagation();
              setShowCsvImport((s) => !s);
            }}
          >
            <TableIcon size={10} />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {showCsvImport && (
        <div className="csv-import-box" onClick={(e) => e.stopPropagation()}>
          <textarea
            rows={3}
            placeholder="Paste rows like:&#10;sales, 12, 19, 25, 17, 30"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
          />
          <div className="csv-import-actions">
            <button className="primary" onClick={parseCsvAndImport}>Load Data</button>
            <button onClick={() => setShowCsvImport(false)}>Cancel</button>
          </div>
        </div>
      )}

      <div className="data-body">
        {/* Scalar variables */}
        <div className="scalars-list">
          {picture.scalars.map((sc) => {
            const evaluated = evalData.scalars[sc.name];
            const isColor =
              sc.kind === 'color' ||
              isColorLiteral(sc.expr) ||
              (typeof evaluated === 'string' && isColorLiteral(evaluated));
            const colorCss = isColor
              ? rgbaToCss(
                  parseColorString(typeof evaluated === 'string' ? evaluated : sc.expr) ?? {
                    r: 0.5,
                    g: 0.5,
                    b: 0.5,
                    a: 1,
                  }
                )
              : null;
            const isPlainNum = /^-?\d+(\.\d+)?$/.test(sc.expr.trim());
            const key = `sc-${sc.id}`;

            const isScrubbingThis = replayScrub?.name === sc.name;

            return (
              <div key={sc.id} className={`scalar-row ${isScrubbingThis ? 'replay-scrubbing' : ''}`}>
                <div className="scalar-pill-wrap">
                  {renamingKey === key ? (
                    <input
                      className="pill-rename-input"
                      value={renameDraft}
                      autoFocus
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={() => commitRename(sc.name)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') commitRename(sc.name);
                        if (e.key === 'Escape') setRenamingKey(null);
                      }}
                    />
                  ) : (
                    <span
                      className="var-pill"
                      draggable
                      onDragStart={(e) => startPillDrag(e, sc.name)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setRenameDraft(sc.name);
                        setRenamingKey(key);
                      }}
                      title={`${sc.name} — drag onto any step or formula; double-click to rename`}
                    >
                      <span className="pill-label">{sc.name}</span>
                    </span>
                  )}
                </div>

                <div className="scalar-val-wrap" data-replay-scalar-val={sc.name}>
                  {isColor && colorCss ? (
                    <div className="color-val-cell">
                      <button
                        className="color-swatch-btn"
                        title="Pick color"
                        onClick={(e) => {
                          e.stopPropagation();
                          const r = e.currentTarget.getBoundingClientRect();
                          setOpenColorScalar((prev) =>
                            prev?.id === sc.id ? null : { id: sc.id, x: r.left, y: r.bottom + 5 }
                          );
                        }}
                      >
                        <span className="color-swatch-fill" style={{ backgroundColor: colorCss }} />
                      </button>
                      {openColorScalar?.id === sc.id && (
                        <div
                          className="floating-picker-fixed"
                          style={{ left: openColorScalar.x, top: openColorScalar.y }}
                        >
                          <ColorPicker
                            value={typeof evaluated === 'string' ? evaluated : sc.expr}
                            onChange={(next) => onUpdateScalar(sc.id, { expr: next, kind: 'color' })}
                          />
                        </div>
                      )}
                    </div>
                  ) : isScrubbingThis && replayScrub ? (
                    <span className="replay-live-val">{replayScrub.display}</span>
                  ) : isPlainNum ? (
                    <ExprPillInput
                      expr={sc.expr}
                      knownIdents={knownIdents}
                      compact
                      onChange={(next) => onUpdateScalar(sc.id, { expr: next })}
                    />
                  ) : (
                    <div className="formula-scalar-cell">
                      <span className="evaluated-preview">{formatVal(evaluated)}</span>
                      <ExprPillInput
                        expr={sc.expr}
                        knownIdents={knownIdents}
                        compact
                        className="formula-edit-badge"
                        onChange={(next) => onUpdateScalar(sc.id, { expr: next })}
                      />
                    </div>
                  )}
                  <button
                    className="row-del-btn"
                    title="Delete variable"
                    onClick={() => onDeleteScalar(sc.id)}
                  >
                    <CloseIcon size={10} />
                  </button>
                </div>
              </div>
            );
          })}

          {/* Single Bret-Victor style rounded '+' pill button with dropdown */}
          <div className="data-add-row">
            <button
              className="data-plus-pill"
              title="Add parameter or data array"
              onClick={(e) => {
                e.stopPropagation();
                const r = e.currentTarget.getBoundingClientRect();
                setAddMenuPos((prev) => (prev ? null : { x: r.left, y: r.bottom + 4 }));
              }}
            >
              <PlusIcon size={10} />
            </button>
            {addMenuPos && (
              <div
                className="add-var-popover"
                style={{ left: addMenuPos.x, top: addMenuPos.y }}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  onClick={() => {
                    onAddScalar('number');
                    setAddMenuPos(null);
                  }}
                >
                  Number parameter
                </button>
                <button
                  onClick={() => {
                    onAddScalar('color');
                    setAddMenuPos(null);
                  }}
                >
                  Color parameter
                </button>
                <div className="popover-divider" />
                <button
                  onClick={() => {
                    onAddArray('values');
                    setAddMenuPos(null);
                  }}
                >
                  Data array row
                </button>
                <button
                  onClick={() => {
                    onAddArray('formula');
                    setAddMenuPos(null);
                  }}
                >
                  Formula array row (fx)
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Array Spreadsheet Table */}
        {picture.arrays.length > 0 && (
          <div className="array-table-wrap">
            <div className="array-table">
              {/* Column index header */}
              <div className="array-header-row">
                <div className="array-name-col">
                  <span
                    className="col-count-pill"
                    draggable
                    onDragStart={(e) => startPillDrag(e, '# of columns')}
                    title="Drag '# of columns' into a loop or formula"
                  >
                    #cols: {colCount}
                  </span>
                </div>
                <div className="array-cells-scroll">
                  {Array.from({ length: colCount }, (_, idx) => (
                    <div
                      key={idx}
                      className={`array-col-hdr ${idx === activeColumnIndex ? 'active' : ''}`}
                      onClick={() => onSelectColumn(idx)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        if (colCount > 1) onRemoveColumn(idx);
                      }}
                      title={`Column ${idx + 1} (click to inspect, right-click to remove)`}
                    >
                      {idx + 1}
                    </div>
                  ))}
                  <button className="array-add-col-btn" onClick={onAddColumn} title="Add column">
                    <PlusIcon size={9} />
                  </button>
                </div>
              </div>

              {/* Array rows */}
              {picture.arrays.map((arr) => {
                const resolved = evalData.arrays[arr.name] ?? arr.values;
                const key = `ar-${arr.id}`;
                const minV = resolved.length ? Math.min(...resolved) : 0;
                const maxV = resolved.length ? Math.max(...resolved) : 0;
                const sumV = resolved.reduce((a, b) => a + b, 0);
                const avgV = resolved.length ? sumV / resolved.length : 0;
                const plural = arr.name.endsWith('s') ? arr.name : `${arr.name}s`;

                return (
                  <div key={arr.id} className="array-data-row">
                    <div className="array-name-col">
                      {renamingKey === key ? (
                        <input
                          className="pill-rename-input"
                          value={renameDraft}
                          autoFocus
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => commitRename(arr.name)}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') commitRename(arr.name);
                            if (e.key === 'Escape') setRenamingKey(null);
                          }}
                        />
                      ) : (
                        <div className="array-pill-group">
                          <span
                            className="var-pill array-pill"
                            draggable
                            onDragStart={(e) => startPillDrag(e, arr.name)}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              setRenameDraft(arr.name);
                              setRenamingKey(key);
                            }}
                            title={`${arr.name} — drag current value pill; double-click to rename`}
                          >
                            <span className="pill-label">{arr.name}</span>
                            <button
                              className="pill-caret-btn"
                              title="Array reductions (min, avg, max, sum, count)"
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                setOpenReductionMenu((prev) =>
                                  prev?.arrayId === arr.id
                                    ? null
                                    : { arrayId: arr.id, x: Math.max(10, rect.left - 70), y: rect.bottom + 5 }
                                );
                              }}
                            >
                              <ChevronDownIcon size={9} />
                            </button>
                          </span>
                          <button
                            className={`fx-toggle-btn ${arr.mode === 'formula' ? 'active' : ''}`}
                            title={arr.mode === 'formula' ? `Formula: ${arr.expr}` : 'Switch to formula array'}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (arr.mode === 'values') {
                                onUpdateArray(arr.id, { mode: 'formula', expr: arr.expr || `${arr.name} * 2` });
                                setEditingFormulaArrayId(arr.id);
                              } else {
                                setEditingFormulaArrayId((prev) => (prev === arr.id ? null : arr.id));
                              }
                            }}
                          >
                            fx
                          </button>
                          <button
                            className="row-del-btn array-del-btn"
                            title="Delete array"
                            onClick={() => onDeleteArray(arr.id)}
                          >
                            <CloseIcon size={9} />
                          </button>
                        </div>
                      )}

                      {/* Reductions popover matching frame_19_42.jpg */}
                      {openReductionMenu?.arrayId === arr.id && (
                        <div
                          className="reductions-popover"
                          style={{ position: 'fixed', left: openReductionMenu.x, top: openReductionMenu.y }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {[
                            { label: `min ${arr.name}`, val: formatVal(minV) },
                            { label: `avg ${arr.name}`, val: formatVal(avgV) },
                            { label: `max ${arr.name}`, val: formatVal(maxV) },
                            { label: `sum of ${plural}`, val: formatVal(sumV) },
                            { label: `# of ${plural}`, val: String(resolved.length) },
                            {
                              label: `all ${plural}`,
                              val: `[${resolved.slice(0, 4).map((n) => formatVal(n)).join(',')}${resolved.length > 4 ? ',…' : ''}]`,
                            },
                          ].map((red) => (
                            <div key={red.label} className="reduction-row">
                              <span
                                className="var-pill"
                                draggable
                                onDragStart={(e) => startPillDrag(e, red.label)}
                                title="Drag into any expression"
                              >
                                <span className="pill-label">{red.label}</span>
                              </span>
                              <span className="reduction-val">{red.val}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="array-cells-scroll">
                      {arr.mode === 'formula' && editingFormulaArrayId === arr.id ? (
                        <div className="array-formula-editor" onClick={(e) => e.stopPropagation()}>
                          <ExprPillInput
                            expr={arr.expr ?? ''}
                            knownIdents={knownIdents}
                            compact
                            onChange={(next) => onUpdateArray(arr.id, { expr: next })}
                          />
                          <button
                            className="tiny-done-btn"
                            title="Done editing formula"
                            onClick={() => setEditingFormulaArrayId(null)}
                          >
                            <CheckIcon size={10} />
                          </button>
                        </div>
                      ) : (
                        Array.from({ length: colCount }, (_, cIdx) => {
                          const v = resolved[cIdx] ?? 0;
                          const isColActive = cIdx === activeColumnIndex;
                          return (
                            <div
                              key={cIdx}
                              className={`array-cell ${isColActive ? 'active-col' : ''} ${arr.mode === 'formula' ? 'formula-cell' : ''}`}
                              onClick={() => onSelectColumn(cIdx)}
                            >
                              {arr.mode === 'values' ? (
                                <ScrubNumber
                                  value={v}
                                  onChange={(next) => {
                                    const nextVals = [...arr.values];
                                    while (nextVals.length <= cIdx) nextVals.push(0);
                                    nextVals[cIdx] = next;
                                    onUpdateArray(arr.id, { values: nextVals });
                                  }}
                                />
                              ) : (
                                <span title={`Formula: ${arr.expr}`}>{formatVal(v)}</span>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
