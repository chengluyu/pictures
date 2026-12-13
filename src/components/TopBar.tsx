import React, { useState } from 'react';
import type { EvalResult, Picture, Workspace } from '../engine/types';
import { CloseIcon, DownloadIcon, DuplicateIcon, PlayIcon, PlusIcon, ResetIcon, UploadIcon } from './Icons';
import { MiniCanvas } from './MiniCanvas';

interface TopBarProps {
  workspaces: Workspace[];
  activeWorkspaceId: string;
  onSelectWorkspace: (id: string) => void;
  pictures: Picture[];
  activePictureId: string;
  evalResults: Record<string, EvalResult>;
  onSelectPicture: (id: string) => void;
  onAddPicture: () => void;
  onRenamePicture: (id: string, name: string) => void;
  onDuplicatePicture: (id: string) => void;
  onDeletePicture: (id: string) => void;
  onExportJson: () => void;
  onImportJson: (json: string) => void;
  onResetWorkspace: () => void;
  canReplay: boolean;
  isReplaying: boolean;
  onStartReplay: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  workspaces,
  activeWorkspaceId,
  onSelectWorkspace,
  pictures,
  activePictureId,
  evalResults,
  onSelectPicture,
  onAddPicture,
  onRenamePicture,
  onDuplicatePicture,
  onDeletePicture,
  onExportJson,
  onImportJson,
  onResetWorkspace,
  canReplay,
  isReplaying,
  onStartReplay,
}) => {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportJson(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <header className="top-shell">
      <div className="window-titlebar">
        <div className="titlebar-left">
          <button className="titlebar-action" onClick={onExportJson} title="Export workspace as JSON">
            <DownloadIcon size={11} />
            <span>Export</span>
          </button>
          <label className="titlebar-action" title="Import workspace JSON">
            <UploadIcon size={11} />
            <span>Import</span>
            <input type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={handleImportFile} />
          </label>
          <button className="titlebar-action" onClick={onResetWorkspace} title="Reset current workspace to preset">
            <ResetIcon size={11} />
            <span>Reset</span>
          </button>
          {canReplay && (
            <button
              className={`titlebar-action replay-title-btn ${isReplaying ? 'active' : ''}`}
              onClick={onStartReplay}
              title={isReplaying ? 'Stop replay' : 'Watch animated cursor & click replay of this picture'}
            >
              <PlayIcon size={10} />
              <span>{isReplaying ? 'Stop Replay' : 'Replay'}</span>
            </button>
          )}
        </div>

        <div className="titlebar-center">Pictures</div>

        <div className="titlebar-right" role="tablist" aria-label="Workspaces">
          {workspaces.map((ws) => (
            <button
              key={ws.id}
              role="tab"
              aria-selected={ws.id === activeWorkspaceId}
              className={`ws-tab ${ws.id === activeWorkspaceId ? 'active' : ''}`}
              title={ws.title}
              onClick={() => onSelectWorkspace(ws.id)}
            >
              {ws.label}
            </button>
          ))}
        </div>
      </div>

      <div className="pictures-strip">
        {pictures.map((pic) => {
          const isActive = pic.id === activePictureId;
          const ev = evalResults[pic.id];
          return (
            <div
              key={pic.id}
              className={`picture-card ${isActive ? 'active' : ''}`}
              onClick={() => onSelectPicture(pic.id)}
            >
              <div className="picture-thumb-frame">
                <MiniCanvas
                  shapes={ev?.finalShapes ?? []}
                  canvasWidth={pic.width}
                  canvasHeight={pic.height}
                  displayWidth={112}
                  displayHeight={84}
                  showGuides={false}
                />
                <div className="picture-card-actions">
                  <button
                    className="pic-mini-btn"
                    title="Duplicate picture"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDuplicatePicture(pic.id);
                    }}
                  >
                    <DuplicateIcon size={10} />
                  </button>
                  {pictures.length > 1 && (
                    <button
                      className="pic-mini-btn danger"
                      title="Delete picture"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeletePicture(pic.id);
                      }}
                    >
                      <CloseIcon size={10} />
                    </button>
                  )}
                </div>
              </div>
              {renamingId === pic.id ? (
                <input
                  className="picture-name-input"
                  value={renameDraft}
                  autoFocus
                  onFocus={(e) => e.currentTarget.select()}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => {
                    if (renameDraft.trim()) onRenamePicture(pic.id, renameDraft.trim());
                    setRenamingId(null);
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      if (renameDraft.trim()) onRenamePicture(pic.id, renameDraft.trim());
                      setRenamingId(null);
                    }
                    if (e.key === 'Escape') setRenamingId(null);
                  }}
                />
              ) : (
                <div
                  className="picture-name"
                  title="Double-click to rename"
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setRenameDraft(pic.name);
                    setRenamingId(pic.id);
                  }}
                >
                  {pic.name}
                </div>
              )}
            </div>
          );
        })}

        <button className="add-picture-btn" title="Create new blank picture" onClick={onAddPicture}>
          <PlusIcon size={16} />
        </button>
      </div>
    </header>
  );
};
