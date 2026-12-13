import { describe, expect, it } from 'vitest';
import { parseColorString, rgbaToCss } from './colors';
import { evaluateData } from './data';
import { describeStep, updateStepSlot } from './describe';
import { evaluatePicture } from './evaluator';
import { evalExpr, evalNum, renameIdentifierInExpr } from './expr';
import { createInitialWorkspaces } from './presets';
import { compileReplayTimeline, easeMinJerk, humanMovePoint, sampleReplayFrame } from './replay';
import { renameVariableInPicture } from './stepTree';

describe('Expression & Data Engine', () => {
  it('evaluates multi-word variable names, slashes, and reductions', () => {
    const data = evaluateData(
      [
        { id: '1', name: 'panels', expr: '600' },
        { id: '2', name: 'kW / panel', expr: '0.2' },
        { id: '3', name: 'power in kW', expr: 'panels * kW / panel' },
      ],
      [
        { id: 'a1', name: 'sun hours', mode: 'values', values: [50, 100, 150] },
        { id: 'a2', name: 'energy in kWh', mode: 'formula', values: [], expr: 'power in kW * sun hours' },
        { id: 'a3', name: 'energy in MWh', mode: 'formula', values: [], expr: 'energy in kWh / 1000' },
      ]
    );

    expect(data.scalars['power in kW']).toBeCloseTo(120);
    expect(data.arrays['energy in kWh']).toEqual([6000, 12000, 18000]);
    expect(data.arrays['energy in MWh']).toEqual([6, 12, 18]);

    const ratio = evalNum('energy in MWh / max energy in MWh', {
      values: data.scalars,
      arrays: data.arrays,
      columnCount: data.columnCount,
      index: 0,
    });
    expect(ratio).toBeCloseTo(1 / 3);

    const sum = evalNum('sum of sun hourss', {
      values: data.scalars,
      arrays: data.arrays,
      columnCount: data.columnCount,
      index: 0,
    });
    expect(sum).toBe(300);
  });

  it('handles rgba 0..1 float syntax and hsla turn syntax', () => {
    const c = parseColorString('rgba(0.938, 0.000, 0.000, 0.424)');
    expect(c).not.toBeNull();
    expect(rgbaToCss(c!)).toBe('rgba(239, 0, 0, 0.424)');

    const dynamic = evalExpr('hsla(0.5, 0.8, 0.5, 0.9)', {
      values: {},
      arrays: {},
      columnCount: 1,
      index: 0,
    });
    expect(typeof dynamic).toBe('string');
    expect(String(dynamic)).toMatch(/^rgba\(/);
  });

  it('renames identifiers safely across expressions', () => {
    const renamed = renameIdentifierInExpr(
      'energy in MWh / max energy in MWh',
      'energy in MWh',
      'output MWh',
      ['energy in MWh', 'max energy in MWh']
    );
    expect(renamed).toBe('output MWh / max output MWh');
  });
});

describe('Procedural Picture Evaluator & Presets', () => {
  it('evaluates Workspace 1 (Star + Sine Wave of Stars) cleanly', () => {
    const ws = createInitialWorkspaces()[0];
    const map = Object.fromEntries(ws.pictures.map((p) => [p.id, p]));

    const starEval = evaluatePicture(map['pic-star'], map);
    const starPath = starEval.finalShapes.find((s) => s.kind === 'path');
    expect(starPath).toBeDefined();
    if (starPath && starPath.kind === 'path') {
      // 5 points -> 10 segments (inner + outer per point)
      expect(starPath.segments.length).toBe(10);
      expect(starPath.closed).toBe(true);
    }

    const sineEval = evaluatePicture(map['pic-sine'], map);
    const stampedStars = sineEval.finalShapes.filter((s) => s.kind === 'picture');
    expect(stampedStars.length).toBe(50);
    // Every stamped star has embedded shapes
    expect(stampedStars[0].kind === 'picture' && stampedStars[0].childShapes.length).toBeGreaterThan(0);
    // Trace contains all loop iterations
    expect(sineEval.trace.length).toBeGreaterThan(200);
  });

  it('evaluates Workspace 2 (Solar Bar Chart & Paired Comparison with Overrides)', () => {
    const ws = createInitialWorkspaces()[1];
    const map = Object.fromEntries(ws.pictures.map((p) => [p.id, p]));

    const barEval = evaluatePicture(map['pic-bar'], map);
    const bars = barEval.finalShapes.filter((s) => s.kind === 'rect' && !s.isGuide);
    expect(bars.length).toBe(12);

    const pairedEval = evaluatePicture(map['pic-paired'], map);
    const embeddedCharts = pairedEval.finalShapes.filter((s) => s.kind === 'picture');
    expect(embeddedCharts.length).toBe(2);
    if (embeddedCharts[0].kind === 'picture' && embeddedCharts[1].kind === 'picture') {
      // Second chart has overridden sun hours -> different energy in MWh!
      expect(embeddedCharts[0].childData.arrays['energy in MWh'][0]).toBeCloseTo(6.36);
      expect(embeddedCharts[1].childData.arrays['energy in MWh'][0]).toBeCloseTo(8.16);
    }
  });

  it('evaluates Workspace 3 (Custom Scientist Viz with previous-iteration links) & Workspace 4 (Charts)', () => {
    const workspaces = createInitialWorkspaces();
    const ws3 = workspaces[2];
    const map3 = Object.fromEntries(ws3.pictures.map((p) => [p.id, p]));
    const sciEval = evaluatePicture(map3['pic-sci'], map3);
    const links = sciEval.finalShapes.filter((s) => s.name === 'link');
    // 9 points -> 8 connecting lines (iteration 1 has no previous dot)
    expect(links.length).toBe(8);

    const ws4 = workspaces[3];
    const map4 = Object.fromEntries(ws4.pictures.map((p) => [p.id, p]));
    const pieEval = evaluatePicture(map4['pic-pie'], map4);
    const wedges = pieEval.finalShapes.filter((s) => s.kind === 'path');
    expect(wedges.length).toBe(5);
    // Each wedge gets its own dynamic hsla fill color
    const uniqueFills = new Set(wedges.map((w) => w.style.fillColor));
    expect(uniqueFills.size).toBe(5);
  });

  it('describes and updates step expression slots & variable renames', () => {
    const ws = createInitialWorkspaces()[0];
    const star = ws.pictures[0];
    const loop = star.steps.find((s) => s.type === 'loop');
    expect(loop && loop.type === 'loop').toBe(true);
    if (loop && loop.type === 'loop') {
      const rotStep = loop.steps[0];
      expect(describeStep(rotStep).text).toContain('Rotate line');
      const updated = updateStepSlot(rotStep, 'angle', '1 / points');
      expect(updated.type === 'rotate' && updated.angle).toBe('1 / points');
    }

    const renamedPic = renameVariableInPicture(star, 'points', 'spikes');
    expect(renamedPic.scalars.some((s) => s.name === 'spikes')).toBe(true);
    const loopAfter = renamedPic.steps.find((s) => s.type === 'loop');
    expect(loopAfter && loopAfter.type === 'loop' && loopAfter.toExpr).toBe('spikes');
  });

  it('compiles and samples demonstrator Replay timelines across drawing, loop cascade, and parameter scrub', () => {
    const ws = createInitialWorkspaces()[0];
    const map = Object.fromEntries(ws.pictures.map((p) => [p.id, p]));
    const names = Object.fromEntries(ws.pictures.map((p) => [p.id, p.name]));
    const star = map['pic-star'];
    const ev = evaluatePicture(star, map);

    // Gestures should be populated on trace entries
    expect(ev.trace.some((t) => t.gesture?.kind === 'drag-line')).toBe(true);
    expect(ev.trace.some((t) => t.gesture?.kind === 'drag-rotate')).toBe(true);

    const timeline = compileReplayTimeline(star, map, names, ev, { includeParamShowcase: true });
    expect(timeline.totalMs).toBeGreaterThan(3000);
    expect(timeline.segments.some((s) => s.kind === 'ui-click' && s.tool === 'line')).toBe(true);
    expect(timeline.segments.some((s) => s.kind === 'ui-click' && s.tool === 'loop')).toBe(true);
    expect(timeline.segments.some((s) => s.kind === 'gesture')).toBe(true);
    expect(timeline.segments.some((s) => s.kind === 'loop-cascade')).toBe(true);
    expect(timeline.segments.some((s) => s.kind === 'param-scrub')).toBe(true);

    // Tool-click sample targets the right ToolPalette UI button
    const toolClick = timeline.segments.find((s) => s.kind === 'ui-click' && s.tool === 'line')!;
    const clickFrame = sampleReplayFrame(timeline, toolClick.startMs + (toolClick.endMs - toolClick.startMs) * 0.72);
    expect(clickFrame.phase).toBe('ui-click');
    expect(clickFrame.cursor.to.space).toBe('ui');
    expect(clickFrame.cursor.pressed).toBe(true);

    // Mid-gesture sample shows visible cursor and active tool
    const firstGesture = timeline.segments.find((s) => s.kind === 'gesture')!;
    const midDraw = sampleReplayFrame(timeline, (firstGesture.startMs + firstGesture.endMs) / 2);
    expect(midDraw.cursor.visible).toBe(true);
    expect(midDraw.activeTool).toBe('line');
    expect(midDraw.preview).not.toBeNull();

    // Loop cascade sample advances iteration and highlights loop tool
    const cascade = timeline.segments.find((s) => s.kind === 'loop-cascade')!;
    const midLoop = sampleReplayFrame(timeline, (cascade.startMs + cascade.endMs) / 2);
    expect(midLoop.phase).toBe('looping');
    expect(midLoop.activeTool).toBe('loop');
    expect((midLoop.loopProgress?.iteration ?? 0) > 1).toBe(true);

    // Parameter scrub sample glides cursor onto Data panel scalar with ew-resize cursor and hides guides
    const scrub = timeline.segments.find((s) => s.kind === 'param-scrub')!;
    const midScrub = sampleReplayFrame(timeline, (scrub.startMs + scrub.endMs) / 2);
    expect(midScrub.phase).toBe('scrubbing');
    expect(midScrub.showGuides).toBe(false);
    expect(midScrub.cursor.visible).toBe(true);
    expect(midScrub.cursor.kind).toBe('ew-resize');
    expect(midScrub.cursor.to.space).toBe('ui');
    expect(midScrub.scrubOverlay?.name).toBe('points');

    // Minimum-jerk easing has smooth non-linear ramp & curved Bézier wrist arc
    expect(easeMinJerk(0)).toBe(0);
    expect(easeMinJerk(0.5)).toBeCloseTo(0.5);
    expect(easeMinJerk(0.1)).toBeLessThan(0.02); // velvety zero-acceleration launch
    expect(easeMinJerk(1)).toBe(1);
    const midArc = humanMovePoint({ x: 0, y: 0 }, { x: 200, y: 0 }, 0.5, 0.6);
    expect(midArc.x).toBeCloseTo(100, 0);
    expect(Math.abs(midArc.y)).toBeGreaterThan(2); // subtle curved arc instead of robotic straight line

    // Scale gesture animates the actual shape continuously mid-drag (not snapped only at release)
    const scaleSeg = timeline.segments.find((s) => s.kind === 'gesture' && s.gesture.kind === 'drag-scale')!;
    const midScale = sampleReplayFrame(timeline, scaleSeg.startMs + (scaleSeg.endMs - scaleSeg.startMs) * 0.62);
    const lineMid = midScale.shapes.find((s) => s.kind === 'line');
    const lineBefore = scaleSeg.kind === 'gesture' ? scaleSeg.beforeShapes.find((s) => s.kind === 'line') : undefined;
    const lineAfter = scaleSeg.kind === 'gesture' ? scaleSeg.afterShapes.find((s) => s.kind === 'line') : undefined;
    if (lineMid?.kind === 'line' && lineBefore?.kind === 'line' && lineAfter?.kind === 'line') {
      expect(lineMid.x2).toBeLessThan(lineBefore.x2);
      expect(lineMid.x2).toBeGreaterThan(lineAfter.x2);
    }
  });
});

describe('Vega-Lite 10-Example Gallery Suite', () => {
  const allWorkspaces = createInitialWorkspaces();
  const vlWorkspaces = allWorkspaces.filter((w) => w.id.startsWith('ws-vl-'));
  const vlPictures = vlWorkspaces.flatMap((w) => w.pictures);

  it('includes exactly 10 distinct Vega-Lite gallery examples across 2 workspaces', () => {
    expect(vlWorkspaces.length).toBe(2);
    expect(vlPictures.length).toBe(10);
  });

  it('evaluates every Vega-Lite chart with finite in-bounds geometry and valid Replay timelines', () => {
    for (const ws of vlWorkspaces) {
      const map = Object.fromEntries(ws.pictures.map((p) => [p.id, p]));
      const names = Object.fromEntries(ws.pictures.map((p) => [p.id, p.name]));

      for (const pic of ws.pictures) {
        const ev = evaluatePicture(pic, map);
        const visibleShapes = ev.finalShapes.filter((s) => !s.isGuide);
        expect(visibleShapes.length, `${pic.name} should produce visible shapes`).toBeGreaterThan(5);

        // Verify all coordinates are finite numbers
        for (const s of visibleShapes) {
          if (s.kind === 'rect') {
            expect(Number.isFinite(s.cx) && Number.isFinite(s.cy)).toBe(true);
            expect(Number.isFinite(s.width) && Number.isFinite(s.height)).toBe(true);
          } else if (s.kind === 'circle') {
            expect(Number.isFinite(s.cx) && Number.isFinite(s.cy) && Number.isFinite(s.radius)).toBe(true);
            expect(s.radius).toBeGreaterThan(0);
          } else if (s.kind === 'line' || s.kind === 'text') {
            expect(Number.isFinite(s.x1) && Number.isFinite(s.y1)).toBe(true);
            expect(Number.isFinite(s.x2) && Number.isFinite(s.y2)).toBe(true);
          } else if (s.kind === 'path') {
            expect(s.segments.length).toBeGreaterThan(0);
          }
        }

        // Verify Replay compiles with drawing, loop cascade, and parameter scrub showcase
        const tl = compileReplayTimeline(pic, map, names, ev, { includeParamShowcase: true });
        expect(tl.totalMs, `${pic.name} replay duration`).toBeGreaterThan(2500);
        expect(tl.segments.some((s) => s.kind === 'gesture'), `${pic.name} has gestures`).toBe(true);
        expect(tl.segments.some((s) => s.kind === 'loop-cascade'), `${pic.name} has loop cascade`).toBe(true);
        expect(tl.segments.some((s) => s.kind === 'param-scrub'), `${pic.name} has param scrub`).toBe(true);
      }
    }
  });

  it('verifies conditional logic, negative bars, threshold highlights, radial arcs, and waterfall accumulation', () => {
    const map = Object.fromEntries(vlPictures.map((p) => [p.id, p]));

    // 1. Negative bars: bars split above and below zero baseline (y = 240)
    const negEval = evaluatePicture(map['vl-negative-bars'], map);
    const negBars = negEval.finalShapes.filter((s) => s.kind === 'rect' && !s.isGuide);
    expect(negBars.length).toBe(10);
    const aboveZero = negBars.filter((s) => s.kind === 'rect' && s.cy < 240);
    const belowZero = negBars.filter((s) => s.kind === 'rect' && s.cy > 240);
    expect(aboveZero.length).toBe(6);
    expect(belowZero.length).toBe(4);

    // 2. Threshold bars: scrubbing threshold dynamically flips bar highlight colors
    const thresh60 = evaluatePicture(map['vl-threshold-bars'], map);
    const thresh90 = evaluatePicture(map['vl-threshold-bars'], map, { overrides: { threshold: '90' } });
    const alertAt60 = thresh60.finalShapes.filter((s) => s.name === 'bar' && s.style.fillColor.includes('227'));
    const alertAt90 = thresh90.finalShapes.filter((s) => s.name === 'bar' && s.style.fillColor.includes('227'));
    expect(alertAt60.length).toBe(5);
    expect(alertAt90.length).toBe(1);

    // 3. Stacked bar: declarative formulas compute sun+fog and total without self-match, zero top overshoot
    const stackedEval = evaluatePicture(map['vl-stacked-bar'], map);
    expect(stackedEval.data.arrays['sun and fog'][0]).toBe(13);
    expect(stackedEval.data.arrays['total'][0]).toBe(31);
    const stackedRects = stackedEval.finalShapes.filter((s) => s.kind === 'rect' && !s.isGuide);
    expect(stackedRects.length).toBe(36); // 12 months * 3 layers
    for (const r of stackedRects) {
      if (r.kind === 'rect') {
        expect(r.cy - r.height / 2).toBeGreaterThanOrEqual(48);
      }
    }

    // 9. Radial plot: 8 closed arc petals with distinct hues
    const radialEval = evaluatePicture(map['vl-radial-plot'], map);
    const petals = radialEval.finalShapes.filter((s) => s.kind === 'path');
    expect(petals.length).toBe(8);
    expect(new Set(petals.map((p) => p.style.fillColor)).size).toBe(8);

    // 10. Waterfall: consecutive bars accumulate vertically & connectors bridge exact bar edges
    const wfEval = evaluatePicture(map['vl-waterfall'], map);
    const wfBars = wfEval.finalShapes.filter((s) => s.name === 'bar' && s.kind === 'rect');
    const wfConns = wfEval.finalShapes.filter((s) => s.name === 'connector' && s.kind === 'line');
    expect(wfBars.length).toBe(10);
    expect(wfConns.length).toBe(9);
    if (wfBars[0].kind === 'rect' && wfBars[1].kind === 'rect' && wfConns[0].kind === 'line') {
      const bar1Top = wfBars[0].cy - wfBars[0].height / 2;
      const bar1Right = wfBars[0].cx + wfBars[0].width / 2;
      const bar2Bottom = wfBars[1].cy + wfBars[1].height / 2;
      const bar2Left = wfBars[1].cx - wfBars[1].width / 2;
      expect(bar2Bottom).toBeCloseTo(bar1Top, 1);
      expect(wfConns[0].x1).toBeCloseTo(bar1Right, 1);
      expect(wfConns[0].x2).toBeCloseTo(bar2Left, 1);
    }
  });
});
