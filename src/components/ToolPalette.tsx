import React from 'react';
import type { Picture, ToolMode } from '../engine/types';

interface ToolPaletteProps {
  tool: ToolMode;
  replayActiveTool?: ToolMode | 'loop' | null;
  onSelectTool: (t: ToolMode) => void;
  onDuplicate: () => void;
  onWrapLoop: () => void;
  onWrapIf: () => void;
  onToggleGuide: () => void;
  onToggleClip: () => void;
  selectedObjectIsGuide: boolean;
  selectedObjectIsClip: boolean;
  pathMode: 'line' | 'arc';
  onChangePathMode: (m: 'line' | 'arc') => void;
  activePathName: string | null;
  onCloseActivePath: () => void;
  onFinishActivePath: () => void;
  availablePictures: Picture[];
  stampPictureId: string | null;
  onSelectStampPicture: (id: string) => void;
  stampPlacement: 'around' | 'box';
  onChangeStampPlacement: (p: 'around' | 'box') => void;
}

export const ToolPalette: React.FC<ToolPaletteProps> = ({
  tool,
  replayActiveTool = null,
  onSelectTool,
  onDuplicate,
  onWrapLoop,
  onWrapIf,
  onToggleGuide,
  onToggleClip,
  selectedObjectIsGuide,
  selectedObjectIsClip,
  pathMode,
  onChangePathMode,
  activePathName,
  onCloseActivePath,
  onFinishActivePath,
  availablePictures,
  stampPictureId,
  onSelectStampPicture,
  stampPlacement,
  onChangeStampPlacement,
}) => {
  const drawTools: { id: ToolMode; label: string; key: string }[] = [
    { id: 'line', label: 'line', key: 'x' },
    { id: 'path', label: 'path', key: 'a' },
    { id: 'rect', label: 'rect', key: 'r' },
    { id: 'circle', label: 'circle', key: 'c' },
    { id: 'text', label: 'text', key: 't' },
    { id: 'magnet', label: 'magnet', key: 'u' },
    { id: 'picture', label: 'picture', key: 'p' },
  ];

  const adjustTools: { id: ToolMode; label: string; key: string }[] = [
    { id: 'move', label: 'move', key: 'v' },
    { id: 'scale', label: 'scale', key: 's' },
    { id: 'rotate', label: 'rotate', key: 'e' },
  ];

  return (
    <aside className="tool-palette">
      <div className="tool-group">
        <div className="tool-group-title">DRAW</div>
        {drawTools.map((t) => (
          <button
            key={t.id}
            data-replay-tool={t.id}
            className={`tool-row ${replayActiveTool ? (replayActiveTool === t.id ? 'active replay-highlight' : '') : tool === t.id ? 'active' : ''}`}
            onClick={() => onSelectTool(t.id)}
          >
            <span className="tool-name">{t.label}</span>
            <span className="tool-key">{t.key}</span>
          </button>
        ))}
      </div>

      <div className="tool-group">
        <div className="tool-group-title">ADJUST</div>
        {adjustTools.map((t) => (
          <button
            key={t.id}
            data-replay-tool={t.id}
            className={`tool-row ${replayActiveTool ? (replayActiveTool === t.id ? 'active replay-highlight' : '') : tool === t.id ? 'active' : ''}`}
            onClick={() => onSelectTool(t.id)}
          >
            <span className="tool-name">{t.label}</span>
            <span className="tool-key">{t.key}</span>
          </button>
        ))}
        <button className="tool-row" onClick={onDuplicate} title="Duplicate selected shape (D)">
          <span className="tool-name">duplicate</span>
          <span className="tool-key">d</span>
        </button>
      </div>

      <div className="tool-group">
        <div className="tool-group-title">FLOW</div>
        <button
          data-replay-tool="loop"
          className={`tool-row ${replayActiveTool === 'loop' ? 'active replay-highlight' : ''}`}
          onClick={onWrapLoop}
          title="Wrap selected step(s) in a Repeat loop (L)"
        >
          <span className="tool-name">loop</span>
          <span className="tool-key">l</span>
        </button>
        <button className="tool-row" onClick={onWrapIf} title="Wrap selected step(s) in an If condition (I)">
          <span className="tool-name">if</span>
          <span className="tool-key">i</span>
        </button>
      </div>

      <div className="tool-group">
        <div className="tool-group-title">MODIFIERS</div>
        <button
          className={`tool-row ${selectedObjectIsGuide ? 'active' : ''}`}
          onClick={onToggleGuide}
          title="Toggle Guide visibility on selected shape (G)"
        >
          <span className="tool-name">guide</span>
          <span className="tool-key">g</span>
        </button>
        <button
          className={`tool-row ${selectedObjectIsClip ? 'active' : ''}`}
          onClick={onToggleClip}
          title="Toggle Clip mask on selected shape (K)"
        >
          <span className="tool-name">clip</span>
          <span className="tool-key">k</span>
        </button>
      </div>

      <div className="tool-group hints-group">
        <div className="hint-row">
          <span>axis</span>
          <span>shift</span>
        </div>
        <div className="hint-row">
          <span>center</span>
          <span>alt</span>
        </div>
        <div className="hint-row">
          <span>trace</span>
          <span>↑↓←→</span>
        </div>
      </div>

      {/* Contextual sub-controls for Path tool */}
      {tool === 'path' && (
        <div className="tool-context-card">
          <div className="ctx-title">Path Mode</div>
          <div className="ctx-btn-row">
            <button className={pathMode === 'line' ? 'active' : ''} onClick={() => onChangePathMode('line')}>
              Line
            </button>
            <button className={pathMode === 'arc' ? 'active' : ''} onClick={() => onChangePathMode('arc')}>
              Arc
            </button>
          </div>
          {activePathName && (
            <div className="ctx-btn-row">
              <button onClick={onCloseActivePath}>Close</button>
              <button onClick={onFinishActivePath}>New</button>
            </div>
          )}
        </div>
      )}

      {/* Contextual sub-controls for Picture tool */}
      {tool === 'picture' && (
        <div className="tool-context-card">
          <div className="ctx-title">Stamp Picture</div>
          {availablePictures.length === 0 ? (
            <div className="ctx-empty">Add another picture first (+)</div>
          ) : (
            <>
              <select
                className="ctx-select"
                value={stampPictureId ?? ''}
                onChange={(e) => onSelectStampPicture(e.target.value)}
              >
                {availablePictures.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <div className="ctx-btn-row">
                <button
                  className={stampPlacement === 'box' ? 'active' : ''}
                  onClick={() => onChangeStampPlacement('box')}
                  title="Drag bounding box"
                >
                  Box
                </button>
                <button
                  className={stampPlacement === 'around' ? 'active' : ''}
                  onClick={() => onChangeStampPlacement('around')}
                  title="Click/drag around center"
                >
                  Center
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </aside>
  );
};
