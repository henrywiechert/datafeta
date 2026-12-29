// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { VisualizationState, VisualizationAction } from '../types';
import { getChartTypeDescriptor } from '../../../observable-plot-generator/chartTypeRegistry';
import { withAllOverlays } from '../../../observable-plot-generator/overlays/types';
import { isEffectiveLineChart } from '../../../utils/effectiveChartType';

/**
 * Handles field overrides and global chart type actions.
 */
export function overridesReducer(state: VisualizationState, action: VisualizationAction): VisualizationState | null {
  switch (action.type) {
    case 'SET_FIELD_OVERRIDES':
      return { ...state, fieldOverrides: action.payload };
    case 'UPDATE_FIELD_OVERRIDE': {
      const { fieldId, override } = action.payload;
      const existing = state.fieldOverrides[fieldId] || {};
      const affectsQuery = 
        'colorField' in override || 
        'colorFieldId' in override || 
        'sizeField' in override || 
        'sizeFieldId' in override || 
        'labelFields' in override;
      
      return {
        ...state,
        fieldOverrides: {
          ...state.fieldOverrides,
          [fieldId]: { ...existing, ...override },
        },
        queryVersion: affectsQuery ? state.queryVersion + 1 : state.queryVersion,
      };
    }
    case 'CLEAR_FIELD_OVERRIDE': {
      const existingOverride = state.fieldOverrides[action.payload.fieldId];
      const affectsQuery = existingOverride && (
        existingOverride.colorField || 
        existingOverride.colorFieldId || 
        existingOverride.sizeField || 
        existingOverride.sizeFieldId || 
        existingOverride.labelFields
      );
      
      const next = { ...state.fieldOverrides };
      delete next[action.payload.fieldId];
      return {
        ...state,
        fieldOverrides: next,
        queryVersion: affectsQuery ? state.queryVersion + 1 : state.queryVersion,
      };
    }
    case 'SET_SHOW_TABLE_ROWS':
      return { ...state, showTableRows: action.payload, queryVersion: state.queryVersion + 1 };
    case 'SET_GLOBAL_CHART_TYPE': {
      const prev = state.globalChartType;
      const next = action.payload;
      // Re-run the query when transitioning into or out of a chart type whose
      // data path differs (cdf/density/pie); the registry flags these via
      // `bumpsQueryVersion`.
      const prevBumps = getChartTypeDescriptor(prev)?.bumpsQueryVersion ?? false;
      const nextBumps = getChartTypeDescriptor(next)?.bumpsQueryVersion ?? false;
      // A line-style field is only queried on line charts, so entering or
      // leaving one changes the query's grouping.
      const lineStyleToggles = !!state.lineStyleField
        && isEffectiveLineChart(state) !== isEffectiveLineChart({ ...state, globalChartType: next });
      const requiresRequery = prev !== next && (prevBumps || nextBumps || lineStyleToggles);
      return {
        ...state,
        globalChartType: next,
        queryVersion: requiresRequery ? state.queryVersion + 1 : state.queryVersion,
      };
    }
    case 'SET_LINE_VARIANT': {
      return {
        ...state,
        chartTypeParams: {
          ...state.chartTypeParams,
          line: { ...state.chartTypeParams.line, variant: action.payload },
        },
      };
    }
    case 'SET_STACK_PERCENT': {
      return {
        ...state,
        chartTypeParams: { ...state.chartTypeParams, stack: { percent: action.payload } },
      };
    }
    case 'SET_AREA_FILL_OPACITY': {
      return {
        ...state,
        chartTypeParams: {
          ...state.chartTypeParams,
          line: { ...state.chartTypeParams.line, areaFillOpacity: action.payload },
        },
      };
    }
    case 'SET_LINE_COLOR_MODE': {
      return {
        ...state,
        chartTypeParams: {
          ...state.chartTypeParams,
          line: { ...state.chartTypeParams.line, colorMode: action.payload },
        },
      };
    }
    case 'SET_LINE_SERIES_LABELS': {
      return {
        ...state,
        chartTypeParams: {
          ...state.chartTypeParams,
          line: { ...state.chartTypeParams.line, seriesLabels: action.payload },
        },
      };
    }
    case 'SET_DISTRIBUTION_VARIANT': {
      const variantChanged = state.chartTypeParams.distribution.variant !== action.payload;
      return {
        ...state,
        chartTypeParams: {
          ...state.chartTypeParams,
          distribution: { ...state.chartTypeParams.distribution, variant: action.payload },
        },
        queryVersion: variantChanged ? state.queryVersion + 1 : state.queryVersion,
      };
    }
    case 'SET_TABLE_PAGE': {
      // Pager navigation does not bump queryVersion; the chart pipeline reacts to
      // the changed page index via cache key + generator slicing.
      const next = Math.max(0, Math.floor(action.payload));
      if (next === state.chartTypeParams.table.page) return state;
      return {
        ...state,
        chartTypeParams: {
          ...state.chartTypeParams,
          table: { ...state.chartTypeParams.table, page: next },
        },
      };
    }
    // --- Overlay actions (no query version bump: useQueryExecution sees when one needs other rows) ---
    case 'SET_OVERLAYS':
      return { ...state, overlays: action.payload };
    case 'TOGGLE_OVERLAY':
      return {
        ...state,
        overlays: withAllOverlays(state.overlays).map(o =>
          o.type === action.payload.type ? { ...o, enabled: action.payload.enabled } : o
        ),
      };
    case 'UPDATE_OVERLAY_PARAMS':
      return {
        ...state,
        overlays: withAllOverlays(state.overlays).map(o =>
          o.type === action.payload.type
            ? { ...o, params: { ...o.params, ...action.payload.params } }
            : o
        ),
      };
    case 'UPDATE_OVERLAY':
      return {
        ...state,
        overlays: withAllOverlays(state.overlays).map(o =>
          o.type === action.payload.type ? { ...o, ...action.payload.config } : o
        ),
      };
    case 'SET_DENSITY_PARAMS':
      return {
        ...state,
        chartTypeParams: { ...state.chartTypeParams, density: action.payload },
      };
    case 'UPDATE_DENSITY_PARAMS':
      return {
        ...state,
        chartTypeParams: {
          ...state.chartTypeParams,
          density: { ...state.chartTypeParams.density, ...action.payload },
        },
      };
    case 'UPDATE_MAP_PARAMS': {
      const previous = state.chartTypeParams.map;
      const map = { ...previous, ...action.payload };
      const binningChanged = map.binning !== previous.binning || map.binWidth !== previous.binWidth;
      const drawingChanged =
        map.basemap !== previous.basemap ||
        map.regionLevel !== previous.regionLevel ||
        map.shapeSetId !== previous.shapeSetId;
      if (!binningChanged && !drawingChanged) return state;
      return {
        ...state,
        chartTypeParams: { ...state.chartTypeParams, map },
        // Binning changes the map's query; the basemap and the region setting only its drawing.
        queryVersion: binningChanged ? state.queryVersion + 1 : state.queryVersion,
      };
    }
    default:
      return null; // Not handled by this reducer
  }
}

