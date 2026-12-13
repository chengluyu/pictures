import type { Picture, Workspace } from './types';
import { createVegaLiteWorkspaces } from './vegaLitePresets';

const W = 640;
const H = 480;

export function createBlankPicture(id: string, name = 'picture'): Picture {
  return {
    id,
    name,
    width: W,
    height: H,
    scalars: [{ id: `${id}-s1`, name: 'parameter', expr: '5', kind: 'number' }],
    arrays: [{ id: `${id}-a1`, name: 'item', mode: 'values', values: [1, 2, 3, 4, 5] }],
    steps: [],
    exposedMeasurements: [],
  };
}

function buildWorkspace1(): Workspace {
  // Exact recreation of Bret Victor's 00:15 - 02:00 interlude: Star + Sine Wave of Stars
  const star: Picture = {
    id: 'pic-star',
    name: 'star',
    width: W,
    height: H,
    scalars: [
      { id: 'st-points', name: 'points', expr: '5', kind: 'number' },
      { id: 'st-cut', name: 'cut', expr: '0.409', kind: 'number' },
    ],
    arrays: [{ id: 'st-item', name: 'item', mode: 'values', values: [1, 2, 3, 4, 5] }],
    steps: [
      {
        id: 'st-1',
        type: 'draw-line',
        name: 'line',
        from: { kind: 'anchor', target: 'canvas', anchor: 'center' },
        to: { kind: 'anchor', target: 'canvas', anchor: 'right' },
        isGuide: true,
      },
      {
        id: 'st-2',
        type: 'scale',
        target: 'line',
        around: { kind: 'anchor', target: 'line', anchor: 'start' },
        axis: 'both',
        factor: '0.58',
      },
      {
        id: 'st-3',
        type: 'start-path',
        name: 'path',
        at: { kind: 'anchor', target: 'line', anchor: 'end' },
        style: {
          fillColor: 'rgba(0.957, 0.251, 0.722, 0.92)',
          strokeColor: 'rgba(0.45, 0.08, 0.34, 0.85)',
          lineWidth: '1.2',
        },
      },
      {
        id: 'st-loop',
        type: 'loop',
        fromExpr: '1',
        toExpr: 'points',
        steps: [
          {
            id: 'st-4',
            type: 'rotate',
            target: 'line',
            around: { kind: 'anchor', target: 'line', anchor: 'start' },
            angle: '0.5 / points',
          },
          {
            id: 'st-5',
            type: 'extend-path',
            target: 'path',
            mode: 'line',
            to: { kind: 'along', target: 'line', t: 'cut' },
          },
          {
            id: 'st-6',
            type: 'rotate',
            target: 'line',
            around: { kind: 'anchor', target: 'line', anchor: 'start' },
            angle: '0.5 / points',
          },
          {
            id: 'st-7',
            type: 'extend-path',
            target: 'path',
            mode: 'line',
            to: { kind: 'anchor', target: 'line', anchor: 'end' },
          },
        ],
      },
      {
        id: 'st-8',
        type: 'close-path',
        target: 'path',
      },
    ],
    exposedMeasurements: [],
  };

  const sineWave: Picture = {
    id: 'pic-sine',
    name: 'sine wave',
    width: W,
    height: H,
    scalars: [
      { id: 'sw-rate', name: 'rate', expr: '-0.02', kind: 'number' },
      { id: 'sw-iter', name: 'iterations', expr: '50', kind: 'number' },
    ],
    arrays: [{ id: 'sw-item', name: 'item', mode: 'values', values: [1, 2, 3, 4, 5] }],
    steps: [
      {
        id: 'sw-1',
        type: 'draw-circle',
        name: 'circle',
        center: { kind: 'anchor', target: 'canvas', anchor: 'center' },
        radiusRef: { kind: 'anchor', target: 'canvas', anchor: 'top' },
        isGuide: true,
      },
      {
        id: 'sw-2',
        type: 'scale',
        target: 'circle',
        around: { kind: 'anchor', target: 'circle', anchor: 'center' },
        axis: 'both',
        factor: '0.842',
      },
      {
        id: 'sw-3',
        type: 'draw-circle',
        name: 'circle 2',
        center: { kind: 'offset', base: { kind: 'anchor', target: 'canvas', anchor: 'left' }, dx: '22', dy: '0' },
        radiusExpr: '10',
        isGuide: true,
      },
      {
        id: 'sw-4',
        type: 'draw-line',
        name: 'line',
        from: { kind: 'anchor', target: 'circle', anchor: 'center' },
        to: { kind: 'anchor', target: 'circle', anchor: 'radius' },
        isGuide: true,
      },
      {
        id: 'sw-loop',
        type: 'loop',
        fromExpr: '1',
        toExpr: 'iterations',
        steps: [
          {
            id: 'sw-5',
            type: 'rotate',
            target: 'line',
            around: { kind: 'anchor', target: 'line', anchor: 'start' },
            angle: 'rate',
          },
          {
            id: 'sw-6',
            type: 'draw-line',
            name: 'line 2',
            from: { kind: 'anchor', target: 'line', anchor: 'end' },
            to: {
              kind: 'projected',
              from: { kind: 'anchor', target: 'line', anchor: 'end' },
              to: { kind: 'anchor', target: 'circle', anchor: 'center' },
              axis: 'vertical',
            },
            style: {
              strokeColor: 'rgba(0.68, 0.22, 0.56, 0.42)',
              lineWidth: '1.2',
            },
          },
          {
            id: 'sw-7',
            type: 'move',
            target: 'line 2',
            mode: 'meet',
            fromAnchor: 'end',
            to: { kind: 'anchor', target: 'circle 2', anchor: 'center' },
          },
          {
            id: 'sw-8',
            type: 'draw-picture',
            name: 'star',
            pictureId: 'pic-star',
            placement: 'around',
            from: { kind: 'anchor', target: 'line 2', anchor: 'start' },
            scaleExpr: '0.052',
          },
          {
            id: 'sw-9',
            type: 'move',
            target: 'circle 2',
            mode: 'delta',
            dx: '12',
            dy: '0',
          },
        ],
      },
    ],
    exposedMeasurements: [],
  };

  return {
    id: 'ws-1',
    label: '1',
    title: 'Interlude: Star & Sine Wave',
    pictures: [star, sineWave],
    activePictureId: 'pic-sine',
  };
}

function buildWorkspace2(): Workspace {
  // Exact recreation of Bret Victor's 18:40 - 28:45 Solar Power Bar Chart + Paired Comparison
  const barChart: Picture = {
    id: 'pic-bar',
    name: 'bar chart',
    width: W,
    height: H,
    scalars: [
      { id: 'bc-panels', name: 'panels', expr: '600', kind: 'number' },
      { id: 'bc-kw', name: 'kW / panel', expr: '0.2', kind: 'number' },
      { id: 'bc-power', name: 'power in kW', expr: 'panels * kW / panel', kind: 'number' },
      { id: 'bc-top', name: 'top MWh', expr: '20', kind: 'number' },
      { id: 'bc-color', name: 'color', expr: 'rgba(0.54, 0.82, 0.99, 0.85)', kind: 'color' },
    ],
    arrays: [
      {
        id: 'bc-sun',
        name: 'sun hours',
        mode: 'values',
        values: [53, 86, 134, 155, 159, 155, 130, 143, 126, 112, 81, 65],
      },
      {
        id: 'bc-kwh',
        name: 'energy in kWh',
        mode: 'formula',
        values: [],
        expr: 'power in kW * sun hours',
      },
      {
        id: 'bc-mwh',
        name: 'energy in MWh',
        mode: 'formula',
        values: [],
        expr: 'energy in kWh / 1000',
      },
    ],
    steps: [
      {
        id: 'bc-1',
        type: 'draw-rect',
        name: 'rect',
        from: { kind: 'anchor', target: 'canvas', anchor: 'top-left' },
        to: { kind: 'anchor', target: 'canvas', anchor: 'bottom-right' },
        isGuide: true,
      },
      {
        id: 'bc-2',
        type: 'scale',
        target: 'rect',
        around: { kind: 'anchor', target: 'rect', anchor: 'left' },
        axis: 'x',
        factor: '1 / # of columns',
      },
      {
        id: 'bc-loop',
        type: 'loop',
        fromExpr: '1',
        toExpr: '# of columns',
        steps: [
          {
            id: 'bc-3',
            type: 'draw-rect',
            name: 'bar',
            from: { kind: 'anchor', target: 'rect', anchor: 'bottom-left' },
            to: { kind: 'anchor', target: 'rect', anchor: 'top-right' },
            style: {
              fillColor: 'color',
              strokeColor: 'rgba(0, 0, 0, 0.18)',
              lineWidth: '1',
            },
          },
          {
            id: 'bc-4',
            type: 'scale',
            target: 'bar',
            around: { kind: 'anchor', target: 'bar', anchor: 'bottom' },
            axis: 'y',
            factor: 'energy in MWh / top MWh',
          },
          {
            id: 'bc-5',
            type: 'move',
            target: 'rect',
            mode: 'meet',
            fromAnchor: 'bottom-left',
            to: { kind: 'anchor', target: 'bar', anchor: 'bottom-right' },
          },
          {
            id: 'bc-6',
            type: 'scale',
            target: 'bar',
            around: { kind: 'anchor', target: 'bar', anchor: 'left' },
            axis: 'x',
            factor: '0.44',
          },
          {
            id: 'bc-7',
            type: 'draw-text',
            name: 'text',
            from: { kind: 'anchor', target: 'bar', anchor: 'top-left' },
            to: { kind: 'anchor', target: 'bar', anchor: 'top-right' },
            style: {
              text: 'energy in MWh',
              fillColor: 'rgba(0, 0, 0, 0.62)',
              font: '600 10px Helvetica, Arial, sans-serif',
              align: 'center',
            },
          },
          {
            id: 'bc-8',
            type: 'move',
            target: 'text',
            mode: 'delta',
            dx: '0',
            dy: '14',
          },
        ],
      },
    ],
    exposedMeasurements: [],
  };

  const pairedComparison: Picture = {
    id: 'pic-paired',
    name: 'comparison',
    width: W,
    height: H,
    scalars: [{ id: 'pc-offset', name: 'bar gap', expr: '24', kind: 'number' }],
    arrays: [
      {
        id: 'pc-site2',
        name: 'site 2 sun hours',
        mode: 'values',
        values: [68, 96, 144, 162, 166, 160, 148, 152, 134, 120, 92, 74],
      },
    ],
    steps: [
      {
        id: 'pc-1',
        type: 'draw-picture',
        name: 'bar chart',
        pictureId: 'pic-bar',
        placement: 'box',
        from: { kind: 'anchor', target: 'canvas', anchor: 'top-left' },
        to: { kind: 'anchor', target: 'canvas', anchor: 'bottom-right' },
        overrides: {},
      },
      {
        id: 'pc-2',
        type: 'draw-picture',
        name: 'bar chart 2',
        pictureId: 'pic-bar',
        placement: 'box',
        from: { kind: 'anchor', target: 'bar chart', anchor: 'top-left' },
        to: { kind: 'anchor', target: 'bar chart', anchor: 'bottom-right' },
        overrides: {
          color: 'rgba(0.42, 0.56, 0.99, 0.85)',
          'sun hours': 'all site 2 sun hours',
        },
        arrayOverrides: {
          'sun hours': [68, 96, 144, 162, 166, 160, 148, 152, 134, 120, 92, 74],
        },
      },
      {
        id: 'pc-3',
        type: 'move',
        target: 'bar chart 2',
        mode: 'delta',
        dx: 'bar gap',
        dy: '0',
      },
    ],
    exposedMeasurements: [],
  };

  return {
    id: 'ws-2',
    label: '2',
    title: 'Solar Power Bar Charts',
    pictures: [barChart, pairedComparison],
    activePictureId: 'pic-paired',
  };
}

function buildWorkspace3(): Workspace {
  // Bret's 10:15 - 13:30 Scientist's Custom Visualization: Scatter + Connecting Path + Ranges + Coverage Bands + Marginals
  const scientistViz: Picture = {
    id: 'pic-sci',
    name: 'experiment',
    width: W,
    height: H,
    scalars: [
      { id: 'sc-max', name: 'domain max', expr: '100', kind: 'number' },
      { id: 'sc-band', name: 'band color', expr: 'rgba(0.95, 0.55, 0.16, 0.22)', kind: 'color' },
    ],
    arrays: [
      { id: 'sc-x', name: 'x', mode: 'values', values: [14, 28, 56, 44, 24, 38, 74, 88, 62] },
      { id: 'sc-y', name: 'y', mode: 'values', values: [22, 48, 62, 78, 36, 90, 82, 54, 28] },
      { id: 'sc-w', name: 'spread', mode: 'values', values: [10, 14, 12, 11, 13, 10, 14, 12, 9] },
    ],
    steps: [
      {
        id: 'sc-loop',
        type: 'loop',
        fromExpr: '1',
        toExpr: '# of columns',
        steps: [
          {
            id: 'sc-1',
            type: 'draw-rect',
            name: 'locator',
            from: { kind: 'anchor', target: 'canvas', anchor: 'bottom-left' },
            to: { kind: 'anchor', target: 'canvas', anchor: 'top-right' },
            isGuide: true,
          },
          {
            id: 'sc-2',
            type: 'scale',
            target: 'locator',
            around: { kind: 'anchor', target: 'locator', anchor: 'left' },
            axis: 'x',
            factor: 'x / domain max',
          },
          {
            id: 'sc-3',
            type: 'scale',
            target: 'locator',
            around: { kind: 'anchor', target: 'locator', anchor: 'bottom' },
            axis: 'y',
            factor: 'y / domain max',
          },
          {
            id: 'sc-4',
            type: 'draw-line',
            name: 'range',
            from: { kind: 'anchor', target: 'canvas', anchor: 'left' },
            to: { kind: 'anchor', target: 'canvas', anchor: 'right' },
            style: { strokeColor: 'rgba(0.25, 0.25, 0.25, 0.85)', lineWidth: '1.5' },
          },
          {
            id: 'sc-5',
            type: 'scale',
            target: 'range',
            around: { kind: 'anchor', target: 'range', anchor: 'center' },
            axis: 'both',
            factor: 'spread / domain max',
          },
          {
            id: 'sc-6',
            type: 'move',
            target: 'range',
            mode: 'meet',
            fromAnchor: 'center',
            to: { kind: 'anchor', target: 'locator', anchor: 'top-right' },
          },
          {
            id: 'sc-7',
            type: 'draw-rect',
            name: 'band',
            from: {
              kind: 'projected',
              from: { kind: 'anchor', target: 'range', anchor: 'start' },
              to: { kind: 'anchor', target: 'canvas', anchor: 'top' },
              axis: 'vertical',
            },
            to: {
              kind: 'projected',
              from: { kind: 'anchor', target: 'range', anchor: 'end' },
              to: { kind: 'anchor', target: 'canvas', anchor: 'bottom' },
              axis: 'vertical',
            },
            style: {
              fillColor: 'band color',
              strokeColor: 'rgba(0, 0, 0, 0)',
              lineWidth: '0',
            },
          },
          {
            id: 'sc-8',
            type: 'draw-circle',
            name: 'dot',
            center: { kind: 'anchor', target: 'locator', anchor: 'top-right' },
            radiusExpr: '4',
            style: {
              fillColor: 'rgba(0.92, 0.48, 0.08, 1)',
              strokeColor: 'rgba(1, 1, 1, 0.9)',
              lineWidth: '1.5',
            },
          },
          {
            id: 'sc-9',
            type: 'draw-line',
            name: 'link',
            from: { kind: 'anchor', target: 'dot', anchor: 'center', previous: true },
            to: { kind: 'anchor', target: 'dot', anchor: 'center' },
            style: {
              strokeColor: 'rgba(0.92, 0.48, 0.08, 0.9)',
              lineWidth: '2',
            },
          },
          {
            id: 'sc-10',
            type: 'draw-line',
            name: 'marginal x',
            from: {
              kind: 'projected',
              from: { kind: 'anchor', target: 'dot', anchor: 'center' },
              to: { kind: 'anchor', target: 'canvas', anchor: 'bottom' },
              axis: 'vertical',
            },
            to: {
              kind: 'offset',
              base: {
                kind: 'projected',
                from: { kind: 'anchor', target: 'dot', anchor: 'center' },
                to: { kind: 'anchor', target: 'canvas', anchor: 'bottom' },
                axis: 'vertical',
              },
              dx: '0',
              dy: '-12',
            },
            style: { strokeColor: 'rgba(0.2, 0.2, 0.2, 0.7)', lineWidth: '1.5' },
          },
          {
            id: 'sc-11',
            type: 'draw-line',
            name: 'marginal y',
            from: {
              kind: 'projected',
              from: { kind: 'anchor', target: 'dot', anchor: 'center' },
              to: { kind: 'anchor', target: 'canvas', anchor: 'left' },
              axis: 'horizontal',
            },
            to: {
              kind: 'offset',
              base: {
                kind: 'projected',
                from: { kind: 'anchor', target: 'dot', anchor: 'center' },
                to: { kind: 'anchor', target: 'canvas', anchor: 'left' },
                axis: 'horizontal',
              },
              dx: '12',
              dy: '0',
            },
            style: { strokeColor: 'rgba(0.2, 0.2, 0.2, 0.7)', lineWidth: '1.5' },
          },
        ],
      },
    ],
    exposedMeasurements: [],
  };

  return {
    id: 'ws-3',
    label: '3',
    title: 'Custom Scientific Visualization',
    pictures: [scientistViz],
    activePictureId: 'pic-sci',
  };
}

function buildWorkspace4(): Workspace {
  // Bret's 29:00 - 33:00 Chart Gallery: Line Chart, Area Chart, Pie Chart, Donut Chart
  const lineChart: Picture = {
    id: 'pic-line-chart',
    name: 'line chart',
    width: W,
    height: H,
    scalars: [{ id: 'lc-color', name: 'color', expr: 'rgba(0.18, 0.52, 0.92, 1)', kind: 'color' }],
    arrays: [{ id: 'lc-item', name: 'item', mode: 'values', values: [3, 7, 5, 11, 8, 14, 10, 12] }],
    steps: [
      {
        id: 'lc-1',
        type: 'draw-rect',
        name: 'rect',
        from: { kind: 'anchor', target: 'canvas', anchor: 'top-left' },
        to: { kind: 'anchor', target: 'canvas', anchor: 'bottom-right' },
        isGuide: true,
      },
      {
        id: 'lc-2',
        type: 'scale',
        target: 'rect',
        around: { kind: 'anchor', target: 'rect', anchor: 'left' },
        axis: 'x',
        factor: '1 / # of columns',
      },
      {
        id: 'lc-loop',
        type: 'loop',
        fromExpr: '1',
        toExpr: '# of columns',
        steps: [
          {
            id: 'lc-3',
            type: 'draw-rect',
            name: 'bar',
            from: { kind: 'anchor', target: 'rect', anchor: 'bottom-left' },
            to: { kind: 'anchor', target: 'rect', anchor: 'top-right' },
            isGuide: true,
          },
          {
            id: 'lc-4',
            type: 'scale',
            target: 'bar',
            around: { kind: 'anchor', target: 'bar', anchor: 'bottom' },
            axis: 'y',
            factor: 'item / max item * 0.85',
          },
          {
            id: 'lc-5',
            type: 'draw-line',
            name: 'seg',
            from: { kind: 'anchor', target: 'bar', anchor: 'top', previous: true },
            to: { kind: 'anchor', target: 'bar', anchor: 'top' },
            style: { strokeColor: 'color', lineWidth: '2.5' },
          },
          {
            id: 'lc-6',
            type: 'draw-circle',
            name: 'pt',
            center: { kind: 'anchor', target: 'bar', anchor: 'top' },
            radiusExpr: '4',
            style: { fillColor: 'color', strokeColor: 'rgba(1, 1, 1, 1)', lineWidth: '1.5' },
          },
          {
            id: 'lc-7',
            type: 'move',
            target: 'rect',
            mode: 'meet',
            fromAnchor: 'bottom-left',
            to: { kind: 'anchor', target: 'bar', anchor: 'bottom-right' },
          },
        ],
      },
    ],
    exposedMeasurements: [],
  };

  const pieChart: Picture = {
    id: 'pic-pie',
    name: 'pie chart',
    width: W,
    height: H,
    scalars: [{ id: 'pi-scale', name: 'radius', expr: '0.82', kind: 'number' }],
    arrays: [{ id: 'pi-item', name: 'item', mode: 'values', values: [2, 4, 2, 1, 3] }],
    steps: [
      {
        id: 'pi-1',
        type: 'draw-circle',
        name: 'circle',
        center: { kind: 'anchor', target: 'canvas', anchor: 'center' },
        radiusRef: { kind: 'anchor', target: 'canvas', anchor: 'top' },
        isGuide: true,
      },
      {
        id: 'pi-2',
        type: 'scale',
        target: 'circle',
        around: { kind: 'anchor', target: 'circle', anchor: 'center' },
        axis: 'both',
        factor: 'radius',
      },
      {
        id: 'pi-3',
        type: 'draw-line',
        name: 'line',
        from: { kind: 'anchor', target: 'circle', anchor: 'center' },
        to: { kind: 'anchor', target: 'circle', anchor: 'radius' },
        isGuide: true,
      },
      {
        id: 'pi-loop',
        type: 'loop',
        fromExpr: '1',
        toExpr: '# of items',
        steps: [
          {
            id: 'pi-4',
            type: 'start-path',
            name: 'wedge',
            at: { kind: 'anchor', target: 'line', anchor: 'start' },
            to: { kind: 'anchor', target: 'line', anchor: 'end' },
            style: {
              fillColor: 'hsla((i - 1) / # of items, 0.72, 0.62, 0.88)',
              strokeColor: 'rgba(1, 1, 1, 0.95)',
              lineWidth: '1.5',
            },
          },
          {
            id: 'pi-5',
            type: 'rotate',
            target: 'line',
            around: { kind: 'anchor', target: 'line', anchor: 'start' },
            angle: 'item / sum of items',
          },
          {
            id: 'pi-6',
            type: 'extend-path',
            target: 'wedge',
            mode: 'arc',
            to: { kind: 'anchor', target: 'line', anchor: 'end' },
            arcCenter: { kind: 'anchor', target: 'line', anchor: 'start' },
          },
          {
            id: 'pi-7',
            type: 'close-path',
            target: 'wedge',
          },
        ],
      },
    ],
    exposedMeasurements: [],
  };

  const donutChart: Picture = {
    id: 'pic-donut',
    name: 'donut chart',
    width: W,
    height: H,
    scalars: [
      { id: 'dn-radius', name: 'radius', expr: '0.82', kind: 'number' },
      { id: 'dn-hole', name: 'hole', expr: '0.48', kind: 'number' },
    ],
    arrays: [{ id: 'dn-item', name: 'item', mode: 'values', values: [3, 5, 2, 4, 2] }],
    steps: [
      {
        id: 'dn-1',
        type: 'draw-circle',
        name: 'circle',
        center: { kind: 'anchor', target: 'canvas', anchor: 'center' },
        radiusRef: { kind: 'anchor', target: 'canvas', anchor: 'top' },
        isGuide: true,
      },
      {
        id: 'dn-2',
        type: 'scale',
        target: 'circle',
        around: { kind: 'anchor', target: 'circle', anchor: 'center' },
        axis: 'both',
        factor: 'radius',
      },
      {
        id: 'dn-3',
        type: 'draw-line',
        name: 'line',
        from: { kind: 'anchor', target: 'circle', anchor: 'center' },
        to: { kind: 'anchor', target: 'circle', anchor: 'radius' },
        isGuide: true,
      },
      {
        id: 'dn-loop',
        type: 'loop',
        fromExpr: '1',
        toExpr: '# of items',
        steps: [
          {
            id: 'dn-4',
            type: 'start-path',
            name: 'wedge',
            at: { kind: 'along', target: 'line', t: 'hole' },
            to: { kind: 'anchor', target: 'line', anchor: 'end' },
            style: {
              fillColor: 'hsla((i - 1) / # of items + 0.08, 0.72, 0.60, 0.9)',
              strokeColor: 'rgba(1, 1, 1, 0.95)',
              lineWidth: '1.5',
            },
          },
          {
            id: 'dn-5',
            type: 'rotate',
            target: 'line',
            around: { kind: 'anchor', target: 'line', anchor: 'start' },
            angle: 'item / sum of items',
          },
          {
            id: 'dn-6',
            type: 'extend-path',
            target: 'wedge',
            mode: 'arc',
            to: { kind: 'anchor', target: 'line', anchor: 'end' },
            arcCenter: { kind: 'anchor', target: 'line', anchor: 'start' },
          },
          {
            id: 'dn-7',
            type: 'extend-path',
            target: 'wedge',
            mode: 'line',
            to: { kind: 'along', target: 'line', t: 'hole' },
          },
          {
            id: 'dn-8',
            type: 'extend-path',
            target: 'wedge',
            mode: 'arc',
            to: { kind: 'anchor', target: 'wedge', anchor: 'start' },
            arcCenter: { kind: 'anchor', target: 'line', anchor: 'start' },
            counterclockwise: true,
          },
          {
            id: 'dn-9',
            type: 'close-path',
            target: 'wedge',
          },
        ],
      },
    ],
    exposedMeasurements: [],
  };

  const gridPicture: Picture = {
    id: 'pic-grid',
    name: 'grid',
    width: W,
    height: H,
    scalars: [
      { id: 'gr-cols', name: 'columns', expr: '10', kind: 'number' },
      { id: 'gr-rows', name: 'rows', expr: '8', kind: 'number' },
    ],
    arrays: [{ id: 'gr-item', name: 'item', mode: 'values', values: [1, 2, 3, 4, 5] }],
    steps: [
      {
        id: 'gr-1',
        type: 'draw-rect',
        name: 'cell',
        from: { kind: 'anchor', target: 'canvas', anchor: 'top-left' },
        to: { kind: 'anchor', target: 'canvas', anchor: 'bottom-right' },
        isGuide: true,
      },
      {
        id: 'gr-2',
        type: 'scale',
        target: 'cell',
        around: { kind: 'anchor', target: 'cell', anchor: 'top-left' },
        axis: 'x',
        factor: '1 / columns',
      },
      {
        id: 'gr-3',
        type: 'scale',
        target: 'cell',
        around: { kind: 'anchor', target: 'cell', anchor: 'top-left' },
        axis: 'y',
        factor: '1 / rows',
      },
      {
        id: 'gr-loop-x',
        type: 'loop',
        fromExpr: '1',
        toExpr: 'columns',
        steps: [
          {
            id: 'gr-4',
            type: 'draw-line',
            name: 'vline',
            from: { kind: 'anchor', target: 'cell', anchor: 'top-right' },
            to: {
              kind: 'projected',
              from: { kind: 'anchor', target: 'cell', anchor: 'top-right' },
              to: { kind: 'anchor', target: 'canvas', anchor: 'bottom' },
              axis: 'vertical',
            },
            style: { strokeColor: 'rgba(0, 0, 0, 0.2)', lineWidth: '1' },
          },
          {
            id: 'gr-5',
            type: 'move',
            target: 'cell',
            mode: 'meet',
            fromAnchor: 'top-left',
            to: { kind: 'anchor', target: 'cell', anchor: 'top-right' },
          },
        ],
      },
      {
        id: 'gr-6',
        type: 'move',
        target: 'cell',
        mode: 'meet',
        fromAnchor: 'top-left',
        to: { kind: 'anchor', target: 'canvas', anchor: 'top-left' },
      },
      {
        id: 'gr-loop-y',
        type: 'loop',
        fromExpr: '1',
        toExpr: 'rows',
        steps: [
          {
            id: 'gr-7',
            type: 'draw-line',
            name: 'hline',
            from: { kind: 'anchor', target: 'cell', anchor: 'bottom-left' },
            to: {
              kind: 'projected',
              from: { kind: 'anchor', target: 'cell', anchor: 'bottom-left' },
              to: { kind: 'anchor', target: 'canvas', anchor: 'right' },
              axis: 'horizontal',
            },
            style: { strokeColor: 'rgba(0, 0, 0, 0.2)', lineWidth: '1' },
          },
          {
            id: 'gr-8',
            type: 'move',
            target: 'cell',
            mode: 'meet',
            fromAnchor: 'top-left',
            to: { kind: 'anchor', target: 'cell', anchor: 'bottom-left' },
          },
        ],
      },
    ],
    exposedMeasurements: [],
  };

  return {
    id: 'ws-4',
    label: '4',
    title: 'Charts Gallery',
    pictures: [lineChart, pieChart, donutChart, gridPicture],
    activePictureId: 'pic-pie',
  };
}

function buildWorkspace5(): Workspace {
  const blank = createBlankPicture('pic-blank-1', 'picture');
  return {
    id: 'ws-5',
    label: '5',
    title: 'Blank Canvas',
    pictures: [blank],
    activePictureId: blank.id,
  };
}

export function createInitialWorkspaces(): Workspace[] {
  return [
    buildWorkspace1(),
    buildWorkspace2(),
    buildWorkspace3(),
    buildWorkspace4(),
    buildWorkspace5(),
    ...createVegaLiteWorkspaces(),
  ];
}
