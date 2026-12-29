// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * What the "Chart controls" dialog lists. The manual has the same list
 * (docs/reference/keyboard-shortcuts.md): change both together.
 */

export interface ChartControl {
  action: string;
  how: string;
  note?: string;
}

export interface ChartControlGroup {
  title: string;
  note?: string;
  controls: ChartControl[];
}

export function chartControls(isMac: boolean): ChartControlGroup[] {
  const ctrl = isMac ? '⌘' : 'Ctrl';
  return [
    {
      title: 'Zoom and move',
      note: 'On charts with a number or time axis, such as scatter plots, lines and maps.',
      controls: [
        {
          action: 'Zoom',
          how: isMac ? '⌘ or ⌥ + scroll' : 'Alt + scroll',
          note: 'Over an axis, only that axis zooms. A single map zooms by scrolling alone.',
        },
        { action: 'Move', how: 'Drag', note: 'Once zoomed in.' },
        { action: 'Back to the full view', how: 'Double-click' },
        {
          action: 'Zoom to a range',
          how: `${ctrl} + drag`,
          note: 'Adds a filter. Hold Shift when you let go to apply it to all sheets.',
        },
        {
          action: 'Zoom to an area',
          how: `${ctrl} + drag`,
          note: 'On maps, and on scatter plots with a Dimension on both axes. Along a border of the chart, the drag selects one direction.',
        },
        { action: 'By keyboard', how: 'W S zoom, A D move, R reset', note: 'With the pointer over the chart.' },
        { action: 'Measure a time span', how: `${isMac ? '⌥' : 'Alt'} + drag`, note: 'Gantt charts only.' },
      ],
    },
    {
      title: 'Details and filters',
      controls: [
        {
          action: 'Keep the details of a point open',
          how: 'Click it',
          note: 'The buttons beside the values filter by them.',
        },
        {
          action: 'Highlight a legend entry',
          how: 'Click it',
          note: `${ctrl} + click adds more. Right-click to keep only or exclude them.`,
        },
        {
          action: 'Select a category or facet header',
          how: 'Click it',
          note: `${ctrl} or Shift + click selects several. Right-click to filter or sort, drag to reorder.`,
        },
        { action: 'Enlarge one facet', how: 'Right-click it, then Zoom facet' },
      ],
    },
    {
      title: 'Fields',
      controls: [
        {
          action: 'Bins, rename and more',
          how: 'Right-click a field',
        },
        { action: 'Place several fields at once', how: `${ctrl} or Shift + click, then drag` },
      ],
    },
    {
      title: 'Workspace',
      controls: [
        { action: 'Undo and redo', how: isMac ? '⌘ Z and ⌘ Shift Z' : 'Ctrl + Z and Ctrl + Shift + Z' },
        { action: 'Hide or show the Fields panel', how: isMac ? '⌘ B' : 'Ctrl + B' },
        { action: 'Hide or show the middle panel', how: isMac ? '⌘ J' : 'Ctrl + J' },
      ],
    },
  ];
}

/** By touch there is no hovering, scrolling or right-click, so the list is its own. */
export const TABLET_CHART_CONTROLS: ChartControlGroup[] = [
  {
    title: 'Fields',
    controls: [
      { action: 'Place a field', how: 'Tap it, then choose where it goes' },
      { action: 'Bins, rename and more', how: 'Double-tap a field' },
    ],
  },
  {
    title: 'Charts',
    controls: [
      { action: 'Show the details of a point', how: 'Tap it', note: 'The buttons beside the values filter by them.' },
      {
        action: 'Select categories or facet headers',
        how: 'Tap them',
        note: 'The actions appear beside them. More… has the sort order.',
      },
      { action: 'Enlarge one facet', how: 'Double-tap it' },
    ],
  },
];
