// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { VisualizationState, VisualizationAction } from '../types';
import { axisReducer } from './axisReducer';
import { filterReducer } from './filterReducer';
import { encodingReducer } from './encodingReducer';
import { overridesReducer } from './overridesReducer';
import { undoRedoReducer } from './undoRedoReducer';
import { optimizationReducer } from './optimizationReducer';
import { measureGroupReducer } from './measureGroupReducer';
import { fieldValidationReducer } from './fieldValidationReducer';
import { captionReducer } from './captionReducer';
import { SIZE_DEFAULTS_BY_CHART_TYPE, SIZE_DEFAULT_FALLBACK } from '../../../config/chartLayoutConfig';
import { detectDefaultUserChartType } from '../../../observable-plot-generator/helpers/chartTypeResolver';

/** The chart type chosen for the shelves while the user has picked none. */
function autoChartType(state: VisualizationState) {
  return state.globalChartType
    ? null
    : detectDefaultUserChartType(state.xAxisFields, state.yAxisFields, state.colorField);
}

/**
 * When an action changes the automatically chosen chart type, the mark size
 * becomes that type's default in the same step. As a separate action after the
 * render it generated and drew the chart once more.
 */
function withAutoChartTypeMarkSize(previous: VisualizationState, next: VisualizationState): VisualizationState {
  if (
    next.xAxisFields === previous.xAxisFields &&
    next.yAxisFields === previous.yAxisFields &&
    next.colorField === previous.colorField &&
    next.globalChartType === previous.globalChartType
  ) {
    return next;
  }
  const chartType = autoChartType(next);
  if (!chartType || chartType === autoChartType(previous)) return next;
  const manualSize = SIZE_DEFAULTS_BY_CHART_TYPE[chartType] ?? SIZE_DEFAULT_FALLBACK;
  return next.manualSize === manualSize ? next : { ...next, manualSize };
}

/**
 * Combined reducer that delegates to domain-specific reducers.
 * Each sub-reducer returns null if it doesn't handle the action.
 */
export function visualizationReducer(state: VisualizationState, action: VisualizationAction): VisualizationState {
  const next = reduceByDomain(state, action);
  // Undo/redo brings back the mark size that belongs to the restored shelves.
  return action.type === 'RESTORE_UNDOABLE_STATE' ? next : withAutoChartTypeMarkSize(state, next);
}

function reduceByDomain(state: VisualizationState, action: VisualizationAction): VisualizationState {
  // Try each reducer in order - first one to handle wins
  const reducers = [
    axisReducer,
    filterReducer,
    encodingReducer,
    overridesReducer,
    undoRedoReducer,
    optimizationReducer,
    measureGroupReducer,
    fieldValidationReducer,
    captionReducer,
  ];

  for (const reducer of reducers) {
    const result = reducer(state, action);
    if (result !== null) {
      return result;
    }
  }

  // No reducer handled this action - return state unchanged
  return state;
}

