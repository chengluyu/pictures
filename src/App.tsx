import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CanvasStage } from './components/CanvasStage';
import { DataPanel } from './components/DataPanel';
import { StepsPanel } from './components/StepsPanel';
import { ToolPalette } from './components/ToolPalette';
import { TopBar } from './components/TopBar';
import { WorkspaceReplayOverlay } from './components/WorkspaceReplayOverlay';
import { updateStepSlot as applyStepSlotUpdate } from './engine/describe';
import { evaluatePicture } from './engine/evaluator';
import { createBlankPicture, createInitialWorkspaces } from './engine/presets';
import { compileReplayTimeline, sampleReplayFrame, type ReplayTimeline } from './engine/replay';
import {
  collectStepIds,
  deleteStepsByIds,
  findCreationStepByName,
  findStepById,
  genId,
  insertStepAfter,
  nextUniqueName,
  renameVariableInPicture,
  unwrapContainer,
  updateStepById,
  wrapStepsInContainer,
} from './engine/stepTree';
import type {
  ArrayVar,
  EvalResult,
  Picture,
  ScalarVar,
  Shape,
  ShapeStyle,
  Step,
  ToolMode,
  TraceEntry,
  Workspace,
} from './engine/types';

const STORAGE_KEY = 'pictures-dynamic-viz-workspaces-v2';

function loadInitialWorkspaces(): Workspace[] {
  const defaults = createInitialWorkspaces();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0 && parsed[0].pictures) {
        // Merge in any newly added preset workspaces (e.g. Vega-Lite Gallery tabs)
        const existingIds = new Set(parsed.map((w: Workspace) => w.id));
        const missing = defaults.filter((d) => !existingIds.has(d.id));
        return [...parsed, ...missing];
      }
    }
  } catch {
    // ignore corrupted localStorage
  }
  return defaults;
}

export const App: React.FC = () => {
  const [workspaces, setWorkspaces] = useState<Workspace[]>(loadInitialWorkspaces);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(() => workspaces[0]?.id ?? 'ws-1');
  const [undoStack, setUndoStack] = useState<Workspace[][]>([]);
  const [redoStack, setRedoStack] = useState<Workspace[][]>([]);

  const [tool, setTool] = useState<ToolMode>('move');
  const [activeStepId, setActiveStepId] = useState<string | null>(null);
  const [selectedStepIds, setSelectedStepIds] = useState<Set<string>>(new Set());
  const [activeTraceIndex, setActiveTraceIndex] = useState<number | null>(null);
  const [selectedShapeName, setSelectedShapeName] = useState<string | null>(null);
  const [activeColumnIndex, setActiveColumnIndex] = useState<number>(0);

  // Path & Picture tool sub-state
  const [pathMode, setPathMode] = useState<'line' | 'arc'>('line');
  const [activePathName, setActivePathName] = useState<string | null>(null);
  const [stampPictureId, setStampPictureId] = useState<string | null>(null);
  const [stampPlacement, setStampPlacement] = useState<'around' | 'box'>('box');

  // Demonstrator Cursor & Gesture Replay state
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const [replayTimeline, setReplayTimeline] = useState<ReplayTimeline | null>(null);
  const [replayTimeMs, setReplayTimeMs] = useState<number>(0);
  const [replayPlaying, setReplayPlaying] = useState<boolean>(false);
  const [replaySpeed, setReplaySpeed] = useState<number>(1);

  // Persist to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(workspaces));
    } catch {
      // ignore quota errors
    }
  }, [workspaces]);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0],
    [workspaces, activeWorkspaceId]
  );

  const activePicture = useMemo(
    () =>
      activeWorkspace.pictures.find((p) => p.id === activeWorkspace.activePictureId) ??
      activeWorkspace.pictures[0],
    [activeWorkspace]
  );

  const allPicturesMap = useMemo(() => {
    const map: Record<string, Picture> = {};
    for (const p of activeWorkspace.pictures) map[p.id] = p;
    return map;
  }, [activeWorkspace.pictures]);

  const pictureNamesMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of activeWorkspace.pictures) map[p.id] = p.name;
    return map;
  }, [activeWorkspace.pictures]);

  // Evaluate every picture in the active workspace
  const evalResults = useMemo(() => {
    const out: Record<string, EvalResult> = {};
    for (const p of activeWorkspace.pictures) {
      out[p.id] = evaluatePicture(p, allPicturesMap, {
        recordTrace: p.id === activePicture.id,
      });
    }
    return out;
  }, [activeWorkspace.pictures, allPicturesMap, activePicture.id]);

  const activeEval = evalResults[activePicture.id];

  // Stop replay cleanly if active picture changes
  useEffect(() => {
    if (replayTimeline && replayTimeline.pictureId !== activePicture.id) {
      setReplayTimeline(null);
      setReplayPlaying(false);
      setReplayTimeMs(0);
    }
  }, [activePicture.id, replayTimeline]);

  // 60 FPS Replay animation loop
  useEffect(() => {
    if (!replayTimeline || !replayPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(64, now - lastTs);
      lastTs = now;
      setReplayTimeMs((prev) => {
        const next = prev + dt * replaySpeed;
        if (next >= replayTimeline.totalMs) {
          setReplayPlaying(false);
          return replayTimeline.totalMs;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [replayTimeline, replayPlaying, replaySpeed]);

  const replayFrame = useMemo(
    () => (replayTimeline ? sampleReplayFrame(replayTimeline, replayTimeMs) : null),
    [replayTimeline, replayTimeMs]
  );

  const handleStartReplay = useCallback(() => {
    if (activePicture.steps.length === 0) return;
    const timeline = compileReplayTimeline(activePicture, allPicturesMap, pictureNamesMap, activeEval, {
      includeParamShowcase: true,
    });
    setReplayTimeline(timeline);
    setReplayTimeMs(0);
    setReplayPlaying(true);
    setSelectedShapeName(null);
  }, [activePicture, allPicturesMap, pictureNamesMap, activeEval]);

  const handleToggleReplayPlay = useCallback(() => {
    if (!replayTimeline) return;
    setReplayPlaying((p) => {
      if (!p && replayTimeMs >= replayTimeline.totalMs - 10) {
        setReplayTimeMs(0);
      }
      return !p;
    });
  }, [replayTimeline, replayTimeMs]);

  const handleRestartReplay = useCallback(() => {
    if (!replayTimeline) return;
    setReplayTimeMs(0);
    setReplayPlaying(true);
  }, [replayTimeline]);

  const handleSeekReplay = useCallback((ms: number) => {
    setReplayTimeMs(ms);
  }, []);

  const handleExitReplay = useCallback(() => {
    setReplayTimeline(null);
    setReplayPlaying(false);
    setReplayTimeMs(0);
  }, []);

  // Keep stampPictureId pointing to a valid other picture when available
  const otherPictures = useMemo(
    () => activeWorkspace.pictures.filter((p) => p.id !== activePicture.id),
    [activeWorkspace.pictures, activePicture.id]
  );

  useEffect(() => {
    if (!stampPictureId || !otherPictures.some((p) => p.id === stampPictureId)) {
      setStampPictureId(otherPictures[0]?.id ?? null);
    }
  }, [otherPictures, stampPictureId]);

  // Helper to mutate workspaces with Undo support
  const commitWorkspaces = useCallback((updater: (prev: Workspace[]) => Workspace[], recordUndo = true) => {
    setWorkspaces((prev) => {
      const next = updater(prev);
      if (recordUndo) {
        setUndoStack((u) => [...u.slice(-40), prev]);
        setRedoStack([]);
      }
      return next;
    });
  }, []);

  const updateActivePicture = useCallback(
    (updater: (p: Picture) => Picture, recordUndo = true) => {
      commitWorkspaces(
        (prev) =>
          prev.map((ws) =>
            ws.id !== activeWorkspace.id
              ? ws
              : {
                  ...ws,
                  pictures: ws.pictures.map((p) => (p.id === activePicture.id ? updater(p) : p)),
                }
          ),
        recordUndo
      );
    },
    [commitWorkspaces, activeWorkspace.id, activePicture.id]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      const previous = u[u.length - 1];
      setWorkspaces((cur) => {
        setRedoStack((r) => [...r, cur]);
        return previous;
      });
      return u.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const next = r[r.length - 1];
      setWorkspaces((cur) => {
        setUndoStack((u) => [...u, cur]);
        return next;
      });
      return r.slice(0, -1);
    });
  }, []);

  // Resolve current trace entry and displayed shapes
  const activeTraceEntry: TraceEntry | null = useMemo(() => {
    if (activeStepId === '__start__') return null;
    if (activeTraceIndex !== null && activeEval.trace[activeTraceIndex]) {
      return activeEval.trace[activeTraceIndex];
    }
    if (activeStepId) {
      // Find entry matching activeStepId and activeColumnIndex if possible, else last matching entry
      const matching = activeEval.trace.filter((t) => t.stepId === activeStepId);
      if (matching.length > 0) {
        const iterMatch = matching.find(
          (t) => t.loopStack.length > 0 && t.loopStack[t.loopStack.length - 1].iteration - 1 === activeColumnIndex
        );
        return iterMatch ?? matching[matching.length - 1];
      }
    }
    return null;
  }, [activeStepId, activeTraceIndex, activeEval.trace, activeColumnIndex]);

  const displayedShapes: Shape[] = useMemo(() => {
    if (activeStepId === '__start__') return [];
    if (activeTraceEntry) return activeTraceEntry.shapes;
    if (activeStepId && activeEval.stepSnapshots[activeStepId]) {
      return activeEval.stepSnapshots[activeStepId];
    }
    return activeEval.finalShapes;
  }, [activeStepId, activeTraceEntry, activeEval]);

  const showGuides = activeStepId !== null || tool !== 'move' || selectedShapeName !== null;

  const activeStep: Step | null = useMemo(() => {
    const id = activeTraceEntry?.stepId ?? activeStepId;
    if (!id || id === '__start__') return null;
    return findStepById(activePicture.steps, id);
  }, [activeTraceEntry, activeStepId, activePicture.steps]);

  // Keep activeColumnIndex synced when stepping through trace inside a loop
  useEffect(() => {
    if (activeTraceEntry && activeTraceEntry.loopStack.length > 0) {
      const iter = activeTraceEntry.loopStack[activeTraceEntry.loopStack.length - 1].iteration - 1;
      setActiveColumnIndex(iter);
    }
  }, [activeTraceEntry]);

  // Step selection handler
  const handleSelectStep = useCallback(
    (stepId: string | null, multi = false, range = false) => {
      setActiveTraceIndex(null);
      if (stepId === null || stepId === '__start__') {
        setActiveStepId(stepId);
        setSelectedStepIds(new Set());
        if (stepId === null) setSelectedShapeName(null);
        return;
      }

      setActiveStepId(stepId);
      setSelectedStepIds((prev) => {
        if (range && activeStepId && activeStepId !== '__start__') {
          const allIds = collectStepIds(activePicture.steps);
          const i1 = allIds.indexOf(activeStepId);
          const i2 = allIds.indexOf(stepId);
          if (i1 !== -1 && i2 !== -1) {
            const next = new Set(prev);
            const [lo, hi] = i1 < i2 ? [i1, i2] : [i2, i1];
            for (let k = lo; k <= hi; k++) next.add(allIds[k]);
            return next;
          }
        }
        if (multi) {
          const next = new Set(prev);
          if (next.has(stepId)) next.delete(stepId);
          else next.add(stepId);
          return next;
        }
        return new Set([stepId]);
      });

      const s = findStepById(activePicture.steps, stepId);
      if (s && 'name' in s) {
        setSelectedShapeName(s.name);
      } else if (s && 'target' in s) {
        setSelectedShapeName(s.target);
      }
    },
    [activeStepId, activePicture.steps]
  );

  // Execution trace stepping (Up / Down)
  const handleStepTrace = useCallback(
    (delta: number) => {
      const trace = activeEval.trace;
      if (trace.length === 0) return;

      let curIdx = activeTraceIndex;
      if (curIdx === null) {
        if (activeStepId === '__start__') curIdx = -1;
        else if (activeTraceEntry) curIdx = activeTraceEntry.index;
        else curIdx = trace.length;
      }

      const nextIdx = curIdx + delta;
      if (nextIdx < 0) {
        setActiveTraceIndex(null);
        setActiveStepId('__start__');
        setSelectedStepIds(new Set());
        return;
      }
      if (nextIdx >= trace.length) {
        setActiveTraceIndex(null);
        setActiveStepId(null);
        setSelectedStepIds(new Set());
        return;
      }
      const entry = trace[nextIdx];
      setActiveTraceIndex(nextIdx);
      setActiveStepId(entry.stepId);
      setSelectedStepIds(new Set([entry.stepId]));
      if (entry.activeObjectName) setSelectedShapeName(entry.activeObjectName);
    },
    [activeEval.trace, activeTraceIndex, activeStepId, activeTraceEntry]
  );

  // Iteration stepping (Left / Right) staying on the same step
  const handleStepIteration = useCallback(
    (delta: number) => {
      const trace = activeEval.trace;
      const targetStepId = activeTraceEntry?.stepId ?? activeStepId;
      if (!targetStepId || targetStepId === '__start__') return;
      const matching = trace.filter((t) => t.stepId === targetStepId);
      if (matching.length <= 1) return;
      const curPos = activeTraceEntry ? matching.findIndex((t) => t.index === activeTraceEntry.index) : matching.length - 1;
      const nextPos = Math.max(0, Math.min(matching.length - 1, curPos + delta));
      const entry = matching[nextPos];
      setActiveTraceIndex(entry.index);
      setActiveStepId(entry.stepId);
      setSelectedStepIds(new Set([entry.stepId]));
      if (entry.activeObjectName) setSelectedShapeName(entry.activeObjectName);
    },
    [activeEval.trace, activeTraceEntry, activeStepId]
  );

  const handleAddStep = useCallback(
    (newStep: Step) => {
      updateActivePicture((pic) => {
        const res = insertStepAfter(pic.steps, activeStepId, newStep);
        return { ...pic, steps: res.steps };
      });
      setActiveStepId(newStep.id);
      setSelectedStepIds(new Set([newStep.id]));
      setActiveTraceIndex(null);
    },
    [updateActivePicture, activeStepId]
  );

  const handleUpdateStepSlot = useCallback(
    (stepId: string, slotKey: string, nextExpr: string) => {
      updateActivePicture((pic) => ({
        ...pic,
        steps: updateStepById(pic.steps, stepId, (s) => applyStepSlotUpdate(s, slotKey, nextExpr)),
      }));
    },
    [updateActivePicture]
  );

  const handleDeleteSelectedSteps = useCallback(() => {
    const toDelete = new Set(selectedStepIds);
    if (toDelete.size === 0 && activeStepId && activeStepId !== '__start__') {
      toDelete.add(activeStepId);
    }
    if (toDelete.size === 0) return;
    updateActivePicture((pic) => ({
      ...pic,
      steps: deleteStepsByIds(pic.steps, toDelete),
    }));
    setSelectedStepIds(new Set());
    setActiveStepId(null);
    setActiveTraceIndex(null);
  }, [selectedStepIds, activeStepId, updateActivePicture]);

  const handleWrapSelectedSteps = useCallback(
    (kind: 'loop' | 'if') => {
      const targets = new Set(selectedStepIds);
      if (targets.size === 0 && activeStepId && activeStepId !== '__start__') {
        targets.add(activeStepId);
      }
      if (targets.size === 0) return;
      const defaultTo = activeEval.data.columnCount > 0 ? '# of columns' : '5';
      let wrapped: string | null = null;
      updateActivePicture((pic) => {
        const res = wrapStepsInContainer(pic.steps, targets, kind, defaultTo);
        wrapped = res.wrappedId;
        return { ...pic, steps: res.steps };
      });
      if (wrapped) {
        setActiveStepId(wrapped);
        setSelectedStepIds(new Set([wrapped]));
        setActiveTraceIndex(null);
      }
    },
    [selectedStepIds, activeStepId, activeEval.data.columnCount, updateActivePicture]
  );

  const handleUnwrapContainer = useCallback(
    (containerId: string) => {
      updateActivePicture((pic) => ({
        ...pic,
        steps: unwrapContainer(pic.steps, containerId),
      }));
      setActiveStepId(null);
      setSelectedStepIds(new Set());
      setActiveTraceIndex(null);
    },
    [updateActivePicture]
  );

  const handleUpdateStyle = useCallback(
    (stepId: string, patch: Partial<ShapeStyle>) => {
      updateActivePicture((pic) => ({
        ...pic,
        steps: updateStepById(pic.steps, stepId, (s) => {
          if ('style' in s) {
            return { ...s, style: { ...(s.style ?? {}), ...patch } };
          }
          return s;
        }),
      }));
    },
    [updateActivePicture]
  );

  const handleUpdatePictureOverrides = useCallback(
    (stepId: string, overrides: Record<string, string>, arrayOverrides: Record<string, number[]>) => {
      updateActivePicture((pic) => ({
        ...pic,
        steps: updateStepById(pic.steps, stepId, (s) => {
          if (s.type === 'draw-picture') {
            return { ...s, overrides, arrayOverrides };
          }
          return s;
        }),
      }));
    },
    [updateActivePicture]
  );

  const handleToggleGuideByStep = useCallback(
    (stepId: string) => {
      updateActivePicture((pic) => ({
        ...pic,
        steps: updateStepById(pic.steps, stepId, (s) => {
          if ('isGuide' in s) {
            return { ...s, isGuide: !s.isGuide };
          }
          return s;
        }),
      }));
    },
    [updateActivePicture]
  );

  const handleToggleClipByStep = useCallback(
    (stepId: string) => {
      updateActivePicture((pic) => ({
        ...pic,
        steps: updateStepById(pic.steps, stepId, (s) => {
          if ('isClip' in s) {
            return { ...s, isClip: !s.isClip };
          }
          return s;
        }),
      }));
    },
    [updateActivePicture]
  );

  const selectedShapeCreationStep = useMemo(() => {
    if (!selectedShapeName) return null;
    return findCreationStepByName(activePicture.steps, selectedShapeName);
  }, [activePicture.steps, selectedShapeName]);

  const handleToggleGuideSelected = useCallback(() => {
    if (selectedShapeCreationStep) {
      handleToggleGuideByStep(selectedShapeCreationStep.id);
    }
  }, [selectedShapeCreationStep, handleToggleGuideByStep]);

  const handleToggleClipSelected = useCallback(() => {
    if (selectedShapeCreationStep) {
      handleToggleClipByStep(selectedShapeCreationStep.id);
    }
  }, [selectedShapeCreationStep, handleToggleClipByStep]);

  const handleDuplicateSelected = useCallback(() => {
    if (!selectedShapeName) return;
    const name = nextUniqueName(activePicture.steps, selectedShapeName);
    handleAddStep({
      id: genId('step'),
      type: 'duplicate',
      source: selectedShapeName,
      name,
    });
    setSelectedShapeName(name);
  }, [selectedShapeName, activePicture.steps, handleAddStep]);

  // Global keyboard shortcuts matching Bret Victor's right-side cheat sheet
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (replayTimeline) {
        if (e.key === ' ') {
          e.preventDefault();
          handleToggleReplayPlay();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          handleExitReplay();
          return;
        }
      }

      const k = e.key.toLowerCase();
      switch (k) {
        case 'x':
          setTool('line');
          break;
        case 'a':
          setTool('path');
          break;
        case 'r':
          setTool('rect');
          break;
        case 'c':
          setTool('circle');
          break;
        case 't':
          setTool('text');
          break;
        case 'u':
          setTool('magnet');
          break;
        case 'p':
          setTool('picture');
          break;
        case 'v':
          setTool('move');
          break;
        case 's':
          setTool('scale');
          break;
        case 'e':
          setTool('rotate');
          break;
        case 'd':
          e.preventDefault();
          handleDuplicateSelected();
          break;
        case 'l':
          e.preventDefault();
          handleWrapSelectedSteps('loop');
          break;
        case 'i':
          e.preventDefault();
          handleWrapSelectedSteps('if');
          break;
        case 'g':
          e.preventDefault();
          handleToggleGuideSelected();
          break;
        case 'k':
          e.preventDefault();
          handleToggleClipSelected();
          break;
        case 'escape':
          setTool('move');
          setActivePathName(null);
          break;
        case 'backspace':
        case 'delete':
          e.preventDefault();
          handleDeleteSelectedSteps();
          break;
        case 'arrowup':
          e.preventDefault();
          handleStepTrace(-1);
          break;
        case 'arrowdown':
          e.preventDefault();
          handleStepTrace(1);
          break;
        case 'arrowleft':
          e.preventDefault();
          handleStepIteration(-1);
          break;
        case 'arrowright':
          e.preventDefault();
          handleStepIteration(1);
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    handleDuplicateSelected,
    handleWrapSelectedSteps,
    handleToggleGuideSelected,
    handleToggleClipSelected,
    handleDeleteSelectedSteps,
    handleStepTrace,
    handleStepIteration,
    replayTimeline,
    handleToggleReplayPlay,
    handleExitReplay,
  ]);

  // Workspace & Picture CRUD
  const handleSelectWorkspace = (wsId: string) => {
    setActiveWorkspaceId(wsId);
    setActiveStepId(null);
    setSelectedStepIds(new Set());
    setActiveTraceIndex(null);
    setSelectedShapeName(null);
    setActivePathName(null);
    setTool('move');
  };

  const handleSelectPicture = (picId: string) => {
    commitWorkspaces(
      (prev) => prev.map((w) => (w.id === activeWorkspace.id ? { ...w, activePictureId: picId } : w)),
      false
    );
    setActiveStepId(null);
    setSelectedStepIds(new Set());
    setActiveTraceIndex(null);
    setSelectedShapeName(null);
    setActivePathName(null);
  };

  const handleAddPicture = () => {
    const newId = genId('pic');
    const existingNames = new Set(activeWorkspace.pictures.map((p) => p.name));
    let name = 'picture';
    let idx = 2;
    while (existingNames.has(name)) {
      name = `picture ${idx++}`;
    }
    const blank = createBlankPicture(newId, name);
    commitWorkspaces((prev) =>
      prev.map((w) =>
        w.id === activeWorkspace.id
          ? { ...w, pictures: [...w.pictures, blank], activePictureId: newId }
          : w
      )
    );
    setActiveStepId(null);
    setSelectedStepIds(new Set());
    setActiveTraceIndex(null);
    setSelectedShapeName(null);
  };

  const handleDuplicatePicture = (picId: string) => {
    const src = activeWorkspace.pictures.find((p) => p.id === picId);
    if (!src) return;
    const copy: Picture = JSON.parse(JSON.stringify(src));
    copy.id = genId('pic');
    copy.name = `${src.name} copy`;
    commitWorkspaces((prev) =>
      prev.map((w) =>
        w.id === activeWorkspace.id
          ? { ...w, pictures: [...w.pictures, copy], activePictureId: copy.id }
          : w
      )
    );
  };

  const handleDeletePicture = (picId: string) => {
    if (activeWorkspace.pictures.length <= 1) return;
    commitWorkspaces((prev) =>
      prev.map((w) => {
        if (w.id !== activeWorkspace.id) return w;
        const remaining = w.pictures.filter((p) => p.id !== picId);
        return {
          ...w,
          pictures: remaining,
          activePictureId: w.activePictureId === picId ? remaining[0].id : w.activePictureId,
        };
      })
    );
  };

  const handleRenamePicture = (picId: string, name: string) => {
    commitWorkspaces((prev) =>
      prev.map((w) =>
        w.id === activeWorkspace.id
          ? { ...w, pictures: w.pictures.map((p) => (p.id === picId ? { ...p, name } : p)) }
          : w
      )
    );
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(activeWorkspace, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeWorkspace.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (json: string) => {
    try {
      const parsed = JSON.parse(json) as Workspace;
      if (parsed && Array.isArray(parsed.pictures) && parsed.pictures.length > 0) {
        commitWorkspaces((prev) =>
          prev.map((w) =>
            w.id === activeWorkspace.id
              ? {
                  ...w,
                  pictures: parsed.pictures,
                  activePictureId: parsed.activePictureId || parsed.pictures[0].id,
                }
              : w
          )
        );
      }
    } catch {
      alert('Invalid workspace JSON file.');
    }
  };

  const handleResetWorkspace = () => {
    const fresh = createInitialWorkspaces().find((w) => w.id === activeWorkspace.id);
    if (!fresh) return;
    commitWorkspaces((prev) => prev.map((w) => (w.id === activeWorkspace.id ? fresh : w)));
    setActiveStepId(null);
    setSelectedStepIds(new Set());
    setActiveTraceIndex(null);
    setSelectedShapeName(null);
  };

  // Data Panel CRUD
  const handleAddScalar = (kind: 'number' | 'color' = 'number') => {
    updateActivePicture((pic) => {
      const existing = new Set(pic.scalars.map((s) => s.name));
      const base = kind === 'color' ? 'color' : 'param';
      let name = base;
      let k = 2;
      while (existing.has(name)) name = `${base} ${k++}`;
      const next: ScalarVar = {
        id: genId('sc'),
        name,
        expr: kind === 'color' ? 'rgba(0.95, 0.35, 0.65, 0.9)' : '1',
        kind,
      };
      return { ...pic, scalars: [...pic.scalars, next] };
    });
  };

  const handleUpdateScalar = (id: string, patch: Partial<ScalarVar>) => {
    updateActivePicture(
      (pic) => ({
        ...pic,
        scalars: pic.scalars.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      }),
      false
    );
  };

  const handleDeleteScalar = (id: string) => {
    updateActivePicture((pic) => ({
      ...pic,
      scalars: pic.scalars.filter((s) => s.id !== id),
    }));
  };

  const handleRenameVariable = (oldName: string, newName: string) => {
    updateActivePicture((pic) => renameVariableInPicture(pic, oldName, newName));
  };

  const handleAddArray = (mode: 'values' | 'formula' = 'values') => {
    updateActivePicture((pic) => {
      const existing = new Set(pic.arrays.map((a) => a.name));
      const base = mode === 'formula' ? 'computed' : 'series';
      let name = base;
      let k = 2;
      while (existing.has(name)) name = `${base} ${k++}`;
      const len = Math.max(activeEval.data.columnCount, 5);
      const next: ArrayVar =
        mode === 'values'
          ? { id: genId('arr'), name, mode: 'values', values: Array.from({ length: len }, (_, i) => i + 1) }
          : {
              id: genId('arr'),
              name,
              mode: 'formula',
              values: [],
              expr: pic.arrays[0] ? `${pic.arrays[0].name} * 2` : 'i',
            };
      return { ...pic, arrays: [...pic.arrays, next] };
    });
  };

  const handleUpdateArray = (id: string, patch: Partial<ArrayVar>) => {
    updateActivePicture(
      (pic) => ({
        ...pic,
        arrays: pic.arrays.map((a) => (a.id === id ? { ...a, ...patch } : a)),
      }),
      false
    );
  };

  const handleDeleteArray = (id: string) => {
    updateActivePicture((pic) => ({
      ...pic,
      arrays: pic.arrays.filter((a) => a.id !== id),
    }));
  };

  const handleAddColumn = () => {
    updateActivePicture((pic) => ({
      ...pic,
      arrays: pic.arrays.map((a) =>
        a.mode === 'values'
          ? { ...a, values: [...a.values, a.values[a.values.length - 1] ?? 1] }
          : a
      ),
    }));
  };

  const handleRemoveColumn = (colIdx: number) => {
    updateActivePicture((pic) => ({
      ...pic,
      arrays: pic.arrays.map((a) =>
        a.mode === 'values' && a.values.length > 1
          ? { ...a, values: a.values.filter((_, idx) => idx !== colIdx) }
          : a
      ),
    }));
  };

  const handlePasteDataset = (rows: { name: string; values: number[] }[]) => {
    updateActivePicture((pic) => {
      const nextArrays = [...pic.arrays];
      for (const r of rows) {
        const existingIdx = nextArrays.findIndex((a) => a.name === r.name);
        if (existingIdx !== -1) {
          nextArrays[existingIdx] = { ...nextArrays[existingIdx], mode: 'values', values: r.values };
        } else {
          nextArrays.push({ id: genId('arr'), name: r.name, mode: 'values', values: r.values });
        }
      }
      return { ...pic, arrays: nextArrays };
    });
  };

  const handleSelectColumn = (colIdx: number) => {
    setActiveColumnIndex(colIdx);
    // If currently inspecting a step inside a loop, jump trace to that iteration!
    const targetStepId = activeTraceEntry?.stepId ?? activeStepId;
    if (targetStepId && targetStepId !== '__start__') {
      const match = activeEval.trace.find(
        (t) =>
          t.stepId === targetStepId &&
          t.loopStack.length > 0 &&
          t.loopStack[t.loopStack.length - 1].iteration - 1 === colIdx
      );
      if (match) {
        setActiveTraceIndex(match.index);
      }
    }
  };

  return (
    <div className="app-root">
      <TopBar
        workspaces={workspaces}
        activeWorkspaceId={activeWorkspace.id}
        onSelectWorkspace={handleSelectWorkspace}
        pictures={activeWorkspace.pictures}
        activePictureId={activePicture.id}
        evalResults={evalResults}
        onSelectPicture={handleSelectPicture}
        onAddPicture={handleAddPicture}
        onRenamePicture={handleRenamePicture}
        onDuplicatePicture={handleDuplicatePicture}
        onDeletePicture={handleDeletePicture}
        onExportJson={handleExportJson}
        onImportJson={handleImportJson}
        onResetWorkspace={handleResetWorkspace}
        canReplay={activePicture.steps.length > 0}
        isReplaying={replayTimeline !== null}
        onStartReplay={replayTimeline ? handleExitReplay : handleStartReplay}
      />

      <div className="main-workspace" ref={workspaceRef}>
        <aside className="left-sidebar">
          <DataPanel
            picture={activePicture}
            evalData={activeEval.data}
            activeColumnIndex={replayFrame?.activeColumnIndex ?? activeColumnIndex}
            replayScrub={replayFrame?.scrubOverlay ? { name: replayFrame.scrubOverlay.name, display: replayFrame.scrubOverlay.display } : null}
            onSelectColumn={handleSelectColumn}
            onAddScalar={handleAddScalar}
            onUpdateScalar={handleUpdateScalar}
            onDeleteScalar={handleDeleteScalar}
            onRenameVariable={handleRenameVariable}
            onAddArray={handleAddArray}
            onUpdateArray={handleUpdateArray}
            onDeleteArray={handleDeleteArray}
            onAddColumn={handleAddColumn}
            onRemoveColumn={handleRemoveColumn}
            onPasteDataset={handlePasteDataset}
          />

          <StepsPanel
            picture={activePicture}
            pictureNames={pictureNamesMap}
            evalResult={activeEval}
            selectedStepIds={replayFrame?.activeStepId ? new Set([replayFrame.activeStepId]) : selectedStepIds}
            activeStepId={replayFrame ? replayFrame.activeStepId : activeStepId}
            onSelectStep={handleSelectStep}
            onUpdateStepSlot={handleUpdateStepSlot}
            onDeleteSelectedSteps={handleDeleteSelectedSteps}
            onWrapSelectedSteps={handleWrapSelectedSteps}
            onUnwrapContainer={handleUnwrapContainer}
          />
        </aside>

        <CanvasStage
          picture={activePicture}
          allPictures={allPicturesMap}
          pictureNames={pictureNamesMap}
          evalResult={activeEval}
          displayedShapes={displayedShapes}
          showGuides={showGuides}
          activeStep={activeStep}
          activeTraceEntry={activeTraceEntry}
          tool={tool}
          selectedShapeName={selectedShapeName}
          onSelectShapeName={setSelectedShapeName}
          pathMode={pathMode}
          activePathName={activePathName}
          onSetActivePathName={setActivePathName}
          stampPictureId={stampPictureId}
          stampPlacement={stampPlacement}
          onAddStep={handleAddStep}
          onUpdateStepSlot={handleUpdateStepSlot}
          onUpdateStyle={handleUpdateStyle}
          onUpdatePictureOverrides={handleUpdatePictureOverrides}
          onToggleGuide={handleToggleGuideByStep}
          onToggleClip={handleToggleClipByStep}
          onStepTrace={handleStepTrace}
          onStepIteration={handleStepIteration}
          replayFrame={replayFrame}
          onStartReplay={handleStartReplay}
        />

        <ToolPalette
          tool={tool}
          replayActiveTool={replayFrame?.activeTool ?? null}
          onSelectTool={(t) => {
            setTool(t);
            if (t !== 'path') setActivePathName(null);
          }}
          onDuplicate={handleDuplicateSelected}
          onWrapLoop={() => handleWrapSelectedSteps('loop')}
          onWrapIf={() => handleWrapSelectedSteps('if')}
          onToggleGuide={handleToggleGuideSelected}
          onToggleClip={handleToggleClipSelected}
          selectedObjectIsGuide={Boolean(selectedShapeCreationStep && 'isGuide' in selectedShapeCreationStep && selectedShapeCreationStep.isGuide)}
          selectedObjectIsClip={Boolean(selectedShapeCreationStep && 'isClip' in selectedShapeCreationStep && selectedShapeCreationStep.isClip)}
          pathMode={pathMode}
          onChangePathMode={setPathMode}
          activePathName={activePathName}
          onCloseActivePath={() => {
            if (!activePathName) return;
            handleAddStep({ id: genId('step'), type: 'close-path', target: activePathName });
            setActivePathName(null);
          }}
          onFinishActivePath={() => setActivePathName(null)}
          availablePictures={otherPictures}
          stampPictureId={stampPictureId}
          onSelectStampPicture={setStampPictureId}
          stampPlacement={stampPlacement}
          onChangeStampPlacement={setStampPlacement}
        />

        {replayTimeline && replayFrame && (
          <WorkspaceReplayOverlay
            workspaceRef={workspaceRef}
            canvasWidth={activePicture.width}
            canvasHeight={activePicture.height}
            timeline={replayTimeline}
            frame={replayFrame}
            playing={replayPlaying}
            speed={replaySpeed}
            onTogglePlay={handleToggleReplayPlay}
            onRestart={handleRestartReplay}
            onSeek={handleSeekReplay}
            onChangeSpeed={setReplaySpeed}
            onExit={handleExitReplay}
          />
        )}
      </div>
    </div>
  );
};

export default App;
