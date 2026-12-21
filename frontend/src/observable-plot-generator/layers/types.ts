// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Layer Types
 *
 * Layers are marks drawn from rows of their own side query (not the chart's
 * main query), on the chart's scales. Today: the event layer, which draws the
 * values of the Events field at their position on the chart's continuous axis.
 */

import { DEFAULT_REFERENCE_LINE_COLOR } from '../../config/colorSchemes';
import type { EventLayerSpec } from '../../viewPlanner/eventLayer';

/** A line at each event, or a band from each event to the next (phases). */
export type EventLayerMode = 'lines' | 'bands';

export interface EventLayerParams {
  mode: EventLayerMode;
  color: string;
  strokeWidth: number;
  dashed: boolean;
  showLabels: boolean;
}

export const DEFAULT_EVENT_LAYER_PARAMS: EventLayerParams = {
  mode: 'lines',
  color: DEFAULT_REFERENCE_LINE_COLOR,
  strokeWidth: 1.5,
  dashed: true,
  showLabels: true,
};

export type LayerRows =
  | { status: 'loading' }
  | { status: 'ready'; rows: any[] }
  | { status: 'failed' };

/** What the generator needs to draw the event layer. */
export interface EventLayerContext {
  spec: EventLayerSpec;
  params: EventLayerParams;
  rows: LayerRows;
  /** The query hit its limit: only the first events are drawn. */
  truncated?: boolean;
}
