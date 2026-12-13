import React, { useEffect, useRef, useState } from 'react';
import { describeStep } from '../engine/describe';
import { buildKnownIdentifiers } from '../engine/expr';
import type { EvalResult, Picture, Shape, Step } from '../engine/types';
import { ExprPillInput, startPillDrag } from './ExprPillInput';
import { ChevronDownIcon, ChevronRightIcon, LoopIcon, TrashIcon } from './Icons';
import { MiniCanvas } from './MiniCanvas';

interface StepsPanelProps {
  picture: Picture;
  pictureNames: Record<string, string>;
  evalResult: EvalResult;
  selectedStepIds: Set<string>;
  activeStepId: string | null; // null = final view, '__start__' = empty state
  onSelectStep: (stepId: string | null, multi?: boolean, range?: boolean) => void;
  onUpdateStepSlot: (stepId: string, slotKey: string, nextExpr: string) => void;
  onDeleteSelectedSteps: () => void;
  onWrapSelectedSteps: (kind: 'loop' | 'if') => void;
  onUnwrapContainer: (containerId: string) => void;
}

export const StepsPanel: React.FC<StepsPanelProps> = ({
  picture,
  pictureNames,
  evalResult,
  selectedStepIds,
  activeStepId,
  onSelectStep,
  onUpdateStepSlot,
  onDeleteSelectedSteps,
  onWrapSelectedSteps,
  onUnwrapContainer,
}) => {
  const [measurementsOpen, setMeasurementsOpen] = useState(false);
  const stepsScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!activeStepId || activeStepId === '__start__') return;
    const container = stepsScrollRef.current;
    if (!container) return;
    const el = container.querySelector(`[data-step-id="${CSS.escape(activeStepId)}"]`);
    if (el) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeStepId]);

  const knownIdents = buildKnownIdentifiers({
    scalarNames: picture.scalars.map((s) => s.name),
    arrayNames: picture.arrays.map((a) => a.name),
    measurementNames: Object.keys(evalResult.measurements),
  });

  const renderStepNode = (step: Step, depth: number) => {
    const isSelected = selectedStepIds.has(step.id) || activeStepId === step.id;
    const desc = describeStep(step, pictureNames);
    const snap: Shape[] = evalResult.stepSnapshots[step.id] ?? [];

    if (step.type === 'loop' || step.type === 'if') {
      return (
        <div key={step.id} data-step-id={step.id} className={`step-container-block ${isSelected ? 'selected' : ''}`}>
          <div
            className="step-container-header"
            style={{ paddingLeft: 10 + depth * 12 }}
            onClick={(e) => onSelectStep(step.id, e.metaKey || e.ctrlKey, e.shiftKey)}
          >
            <div className="step-container-title">
              {desc.parts.map((part, idx) => {
                if (part.kind === 'text') return <span key={idx}>{part.text}</span>;
                if (part.kind === 'object') return <span key={idx}>{part.name}</span>;
                return (
                  <ExprPillInput
                    key={idx}
                    expr={part.slot.expr}
                    knownIdents={knownIdents}
                    isPercent={part.slot.isPercent}
                    unit={part.slot.unit}
                    compact
                    onChange={(next) => onUpdateStepSlot(step.id, part.slot.key, next)}
                  />
                );
              })}
            </div>
            <button
              className="unwrap-btn"
              title="Unwrap loop/if block"
              onClick={(e) => {
                e.stopPropagation();
                onUnwrapContainer(step.id);
              }}
            >
              unwrap
            </button>
          </div>
          <div className="step-container-body">
            {step.steps.map((child) => renderStepNode(child, depth + 1))}
          </div>
        </div>
      );
    }

    return (
      <div
        key={step.id}
        data-step-id={step.id}
        className={`step-card ${isSelected ? 'selected' : ''}`}
        style={{ paddingLeft: 10 + depth * 16 }}
        onClick={(e) => onSelectStep(step.id, e.metaKey || e.ctrlKey, e.shiftKey)}
      >
        <div className="step-thumb-wrap">
          <MiniCanvas
            shapes={snap}
            canvasWidth={picture.width}
            canvasHeight={picture.height}
            displayWidth={62}
            displayHeight={46}
            showGuides={true}
          />
        </div>
        <div className="step-desc-text">
          {desc.parts.map((part, idx) => {
            if (part.kind === 'text') return <span key={idx}>{part.text}</span>;
            if (part.kind === 'object') return <span key={idx} className="step-obj-word">{part.name}</span>;
            return (
              <ExprPillInput
                key={idx}
                expr={part.slot.expr}
                knownIdents={knownIdents}
                isPercent={part.slot.isPercent}
                unit={part.slot.unit}
                compact
                onChange={(next) => onUpdateStepSlot(step.id, part.slot.key, next)}
              />
            );
          })}
        </div>
      </div>
    );
  };

  const measurementEntries = Object.entries(evalResult.measurements);

  return (
    <>
      <section className="panel steps-panel">
        <div className="panel-header">
          <span>Steps</span>
          <div className="panel-header-actions">
            {selectedStepIds.size > 0 && (
              <>
                <button
                  className="panel-hdr-btn"
                  title="Wrap selected steps in a Loop (L)"
                  onClick={() => onWrapSelectedSteps('loop')}
                >
                  <LoopIcon size={10} />
                  <span>Loop</span>
                </button>
                <button
                  className="panel-hdr-btn"
                  title="Wrap selected steps in an If (I)"
                  onClick={() => onWrapSelectedSteps('if')}
                >
                  If
                </button>
                <button
                  className="panel-hdr-btn danger"
                  title="Delete selected step(s)"
                  onClick={onDeleteSelectedSteps}
                >
                  <TrashIcon size={10} />
                </button>
              </>
            )}
          </div>
        </div>

        <div className="steps-scroll" ref={stepsScrollRef}>
          {/* Initial blank state card */}
          <div
            className={`step-card start-card ${activeStepId === '__start__' ? 'selected' : ''}`}
            onClick={() => onSelectStep('__start__')}
            title="Start of picture (click to insert steps at beginning)"
          >
            <div className="step-thumb-wrap">
              <MiniCanvas
                shapes={[]}
                canvasWidth={picture.width}
                canvasHeight={picture.height}
                displayWidth={62}
                displayHeight={46}
              />
            </div>
            <div className="step-desc-text muted">Start</div>
          </div>

          {picture.steps.map((s) => renderStepNode(s, 0))}

          {/* Final rendered output card */}
          <div
            className={`step-card final-card ${activeStepId === null ? 'selected' : ''}`}
            onClick={() => onSelectStep(null)}
            title="Final rendered picture (guides hidden)"
          >
            <div className="step-thumb-wrap">
              <MiniCanvas
                shapes={evalResult.finalShapes}
                canvasWidth={picture.width}
                canvasHeight={picture.height}
                displayWidth={62}
                displayHeight={46}
                showGuides={false}
              />
            </div>
            <div className="step-desc-text muted">Final picture</div>
          </div>
        </div>
      </section>

      <section className={`panel measurements-panel ${measurementsOpen ? 'open' : ''}`}>
        <div className="panel-header clickable" onClick={() => setMeasurementsOpen((o) => !o)}>
          <span className="meas-hdr-title">
            {measurementsOpen ? <ChevronDownIcon size={10} /> : <ChevronRightIcon size={10} />}
            <span>Measurements</span>
          </span>
          <span className="meas-count-badge">{measurementEntries.length}</span>
        </div>
        {measurementsOpen && (
          <div className="measurements-body">
            {measurementEntries.length === 0 ? (
              <div className="empty-hint">Draw shapes to inspect &amp; drag measurements.</div>
            ) : (
              measurementEntries.map(([name, val]) => (
                <div key={name} className="measurement-row">
                  <span
                    className="var-pill"
                    draggable
                    onDragStart={(e) => startPillDrag(e, name)}
                    title={`${name} — drag into any formula`}
                  >
                    <span className="pill-label">{name}</span>
                  </span>
                  <span className="measurement-val">{Number(val.toFixed(3))}</span>
                </div>
              ))
            )}
          </div>
        )}
      </section>
    </>
  );
};
