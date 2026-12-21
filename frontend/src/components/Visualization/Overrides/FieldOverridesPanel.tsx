// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, IconButton, Popover, Slider, SvgIcon, SvgIconProps, Tooltip, Typography } from '@mui/material';
import TuneIcon from '@mui/icons-material/Tune';
import { PropertySection } from '../Properties';
import { useVisualizationContext } from '../../../contexts/VisualizationContext';
import { useDataSource } from '../../../contexts/DataSourceContext';
import { useRecordUndoPoint } from '../../../hooks/useRecordUndoPoint';
import { useShelfActions } from '../../../hooks/useShelfActions';
import { Field } from '../../../types';
import { computeOverrideTargets } from '../../../observable-plot-generator/utils/fieldOverrides';
import { detectDefaultUserChartType } from '../../../observable-plot-generator/helpers/chartTypeResolver';
import {
  DEFAULT_AREA_FILL_OPACITY,
  MAX_AREA_FILL_OPACITY,
  MIN_AREA_FILL_OPACITY,
  SIZE_DEFAULTS_BY_CHART_TYPE,
  SIZE_DEFAULT_FALLBACK,
} from '../../../config/chartLayoutConfig';
import { DEFAULT_CATEGORICAL_SCHEME, DEFAULT_SEQUENTIAL_SCHEME, categoricalSchemes } from '../../../config/colorSchemes';
import { useFieldOverrides } from './useFieldOverrides';
import ColorFieldControl from './ColorFieldControl';
import CategoryColorsDialog from '../Color/CategoryColorsDialog';
import BackgroundFieldControl from './BackgroundFieldControl';
import SizeFieldControl from './SizeFieldControl';
import ShapeFieldControl from './ShapeFieldControl';
import LineStyleFieldControl from './LineStyleFieldControl';
import EventFieldControl from './EventFieldControl';
import ValueAxisStartControl, { FieldValueAxisStartControl } from './ValueAxisStartControl';
import LabelFieldControl from './LabelFieldControl';
import TooltipFieldControl from './TooltipFieldControl';
import ChartTypeControl from './ChartTypeControl';
import DensityParametersSection from './DensityParametersSection';
import MapParametersSection from './MapParametersSection';
import FieldOverrideRow from './FieldOverrideRow';
import LineColorModeControl from './LineColorModeControl';
import SeriesLabelControl from './SeriesLabelControl';
import { shouldShowLineColorModeControl, shouldShowSeriesLabelControl } from '../../../utils/lineColorEncoding';
import { resolveColorChannel } from '../../../utils/colorChannel';
import { isEffectiveEventLayerChart, isEffectiveLineChart, isEffectiveValueAxisChart } from '../../../utils/effectiveChartType';
import { getMeasureMemberLabel } from '../../../utils/syntheticFields';
import { T } from '../../../theme/tokens';

interface AreaFillOpacityControlProps {
  value: number;
  onChange: (value: number) => void;
}

const AreaOpacityIcon: React.FC<SvgIconProps> = (props) => (
  <SvgIcon {...props} viewBox="0 0 24 24">
    <path
      d="M4 18 L4 15 C 7 15, 8 13, 10 11 C 12 9, 14 10, 16 7 C 18 4, 20 5, 21 4 L21 18 Z"
      fill="currentColor"
      opacity="0.32"
    />
    <path
      d="M4 15 C 7 15, 8 13, 10 11 C 12 9, 14 10, 16 7 C 18 4, 20 5, 21 4"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="7" cy="7" r="2.4" fill="currentColor" opacity="0.45" />
  </SvgIcon>
);

const AreaFillOpacityControl: React.FC<AreaFillOpacityControlProps> = ({ value, onChange }) => {
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const normalizedValue = Number.isFinite(value) ? value : DEFAULT_AREA_FILL_OPACITY;
  const popoverOpen = Boolean(anchorEl);

  return (
    <>
      <Tooltip title={`Area opacity: ${Math.round(normalizedValue * 100)}%`} placement="top" arrow enterDelay={500} leaveDelay={100}>
        <IconButton
          size="small"
          sx={{ width: 28, height: 28 }}
          onClick={(event) => setAnchorEl(event.currentTarget)}
          aria-label="area fill opacity"
        >
          <AreaOpacityIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Tooltip>
      <Popover
        open={popoverOpen}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        PaperProps={{ sx: { p: 1, width: 260 } }}
      >
        <Box sx={{ px: 0.5 }}>
          <Typography variant="body2" sx={{ mb: 0.25 }}>
            Fill opacity: {Math.round(normalizedValue * 100)}%
          </Typography>
          <Slider
            size="small"
            value={normalizedValue}
            min={MIN_AREA_FILL_OPACITY}
            max={MAX_AREA_FILL_OPACITY}
            step={0.05}
            onChange={(_, nextValue) => onChange(nextValue as number)}
            marks={[
              { value: MIN_AREA_FILL_OPACITY, label: `${Math.round(MIN_AREA_FILL_OPACITY * 100)}%` },
              { value: DEFAULT_AREA_FILL_OPACITY, label: `${Math.round(DEFAULT_AREA_FILL_OPACITY * 100)}%` },
              { value: MAX_AREA_FILL_OPACITY, label: `${Math.round(MAX_AREA_FILL_OPACITY * 100)}%` },
            ]}
            sx={{ mx: 0.5 }}
          />
        </Box>
      </Popover>
    </>
  );
};

const FieldOverridesPanel: React.FC = () => {
  const { state, dispatch } = useVisualizationContext();
  const { dataSource } = useDataSource();
  const recordUndoPoint = useRecordUndoPoint();
  const shelfActions = useShelfActions();
  const [valueColorsOpen, setValueColorsOpen] = useState(false);

  // Get availableFields from DataSourceContext (session-scoped)
  const { availableFields } = dataSource;

  const {
    xAxisFields,
    yAxisFields,
    filterFields,
    fieldOverrides,
    colorField,
    colorScheme,
    colorBias,
    colorReversed,
    manualColor,
    sizeField,
    sizeRange,
    manualSize,
    labelFields,
    labelsEnabled,
    labelFontSize,
    labelSamplingStrategy,
    labelSamplingThreshold,
    tooltipFields,
    globalChartType,
    chartTypeParams,
    measureValuesSourceFields,
    facetBackgroundField,
    facetBackgroundScheme,
    facetBackgroundOpacity,
    shapeField,
    manualShape,
    lineStyleField,
    manualLineStyle,
    eventField,
    eventLayerParams,
    valueAxisStart,
  } = state;

  const { variant: lineVariant, areaFillOpacity, colorMode: lineColorMode, seriesLabels: lineSeriesLabels } = chartTypeParams.line;
  const distributionVariant = chartTypeParams.distribution.variant;

  const [expandedId, setExpandedId] = useState<string | null>('__all__');

  const targets = useMemo(
    () => computeOverrideTargets(
      xAxisFields as Field[], 
      yAxisFields as Field[],
      measureValuesSourceFields as Field[]
    ),
    [xAxisFields, yAxisFields, measureValuesSourceFields]
  );

  const {
    handleUpdateOverride,
    handleClearOverride,
    clearColorOverridesForAllFields,
    clearSizeOverridesForAllFields,
    clearLabelOverridesForAllFields,
    clearChartTypeOverridesForAllFields,
    clearValueAxisStartOverridesForAllFields,
    resolveColorField,
    resolveSizeField,
  } = useFieldOverrides({
    xAxisFields: xAxisFields as Field[],
    yAxisFields: yAxisFields as Field[],
    filterFields: filterFields as Field[],
    availableFields: availableFields as Field[],
    colorField: colorField as Field | null,
    sizeField: sizeField as Field | null,
    fieldOverrides,
    colorScheme: colorScheme || 'tableau10',
    colorBias: colorBias ?? 0,
    dispatch,
  });

  const rows = useMemo(
    () => {
      const fieldRows = targets.map((t) => ({
        id: t.field.id,
        label: t.isMeasureValuesMember
          ? getMeasureMemberLabel(t.field, measureValuesSourceFields as Field[])
          : t.field.columnName,
        axis: t.axis as 'x' | 'y',
        field: t.field as Field,
      }));
      return [
        { id: '__all__', label: '', axis: undefined as 'x' | 'y' | undefined, field: undefined as unknown as Field },
        ...fieldRows,
      ];
    },
    [targets, measureValuesSourceFields]
  );

  const autoSelectedType = useMemo(() => {
    if (globalChartType) return undefined;
    return detectDefaultUserChartType(
      xAxisFields as Field[],
      yAxisFields as Field[],
      colorField as Field | null,
    ) ?? undefined;
  }, [globalChartType, xAxisFields, yAxisFields, colorField]);

  const effectiveChartTypeInput = {
    globalChartType,
    xAxisFields: xAxisFields as Field[],
    yAxisFields: yAxisFields as Field[],
    colorField: colorField as Field | null,
  };
  const isLineChart = isEffectiveLineChart(effectiveChartTypeInput);
  const isEventLayerChart = isEffectiveEventLayerChart(effectiveChartTypeInput);
  const isValueAxisChart = isEffectiveValueAxisChart(effectiveChartTypeInput);
  const showLineColorMode = shouldShowLineColorModeControl(
    colorField as Field | null,
    isLineChart,
  );
  const showSeriesLabels = shouldShowSeriesLabelControl(
    colorField as Field | null,
    isLineChart,
    lineColorMode,
  );

  // Track previous auto-selected type to detect changes
  const prevAutoSelectedTypeRef = useRef<string | undefined>(autoSelectedType);

  const applyGlobalActions = React.useCallback((
    actions: any[],
    options?: { clearOverrides?: () => void },
  ) => {
    recordUndoPoint();
    options?.clearOverrides?.();
    actions.forEach(action => dispatch(action));
  }, [recordUndoPoint, dispatch]);

  const applyGlobalAction = React.useCallback((
    action: any,
    options?: { clearOverrides?: () => void },
  ) => {
    applyGlobalActions([action], options);
  }, [applyGlobalActions]);
  
  // Update manualSize when auto-detected chart type changes (only in auto-detect mode)
  useEffect(() => {
    // Only react when in auto-detect mode (globalChartType is null)
    if (globalChartType !== null) {
      prevAutoSelectedTypeRef.current = autoSelectedType;
      return;
    }
    
    // Check if auto-selected type actually changed
    if (prevAutoSelectedTypeRef.current !== autoSelectedType && autoSelectedType !== undefined) {
      const newDefaultSize = SIZE_DEFAULTS_BY_CHART_TYPE[autoSelectedType] ?? SIZE_DEFAULT_FALLBACK;
      dispatch({ type: 'SET_MANUAL_SIZE', payload: newDefaultSize });
    }
    
    prevAutoSelectedTypeRef.current = autoSelectedType;
  }, [autoSelectedType, globalChartType, dispatch]);

  // Per-field override rendering
  const renderFieldControls = (targetField: Field) => {
    const override = fieldOverrides[targetField.id] || {};
    const resolvedColorField = resolveColorField(override);
    const resolvedSizeField = resolveSizeField(override);

    const effectiveColor = resolveColorChannel(
      { field: colorField, scheme: colorScheme, bias: colorBias, reversed: colorReversed, manual: manualColor },
      override,
      resolvedColorField,
    );
    const effectiveManualColor = effectiveColor.manual;
    const effectiveColorScheme = effectiveColor.scheme;
    const effectiveColorBias = effectiveColor.bias;
    const effectiveColorReversed = effectiveColor.reversed;
    const effectiveSizeRange: [number, number] = override.sizeRange || sizeRange || [4, 20];
    const effectiveManualSize = override.manualSize ?? manualSize ?? 10;
    // Measure Values members share one axis, so they follow the sheet setting.
    const hasOwnValueAxis = targetField.type === 'measure'
      && !targets.some((t) => t.isMeasureValuesMember && t.fieldId === targetField.id)
      && isEffectiveValueAxisChart({
        ...effectiveChartTypeInput,
        globalChartType: override.chartType ?? globalChartType,
      });

    return (
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          // Visible separation between sections without boxy cards
          '& > * + *': {
            borderTop: `1px solid ${T.borderAlpha}`,
            pt: 0.75,
            mt: 0.75,
          },
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, minWidth: 0 }}>
          <ChartTypeControl
            chartType={override.chartType}
            onChange={(chartType) => handleUpdateOverride(targetField.id, { chartType })}
            lineVariant={override.lineVariant ?? 'line'}
            onLineVariantChange={(variant) => handleUpdateOverride(targetField.id, { lineVariant: variant })}
          />

          {override.chartType === 'line' && (override.lineVariant ?? 'line') === 'area' && (
            <AreaFillOpacityControl
              value={override.areaFillOpacity ?? areaFillOpacity ?? DEFAULT_AREA_FILL_OPACITY}
              onChange={(opacity) => handleUpdateOverride(targetField.id, { areaFillOpacity: opacity })}
            />
          )}
        </Box>

        {hasOwnValueAxis && (
          <FieldValueAxisStartControl
            value={override.valueAxisStart}
            sheetValue={valueAxisStart}
            onChange={(value) => handleUpdateOverride(targetField.id, { valueAxisStart: value })}
          />
        )}

        <ColorFieldControl
          field={resolvedColorField}
          colorScheme={effectiveColorScheme}
          colorBias={effectiveColorBias}
          colorReversed={effectiveColorReversed}
          manualColor={effectiveManualColor}
          onDrop={(field) => {
            // Auto-select appropriate color scheme based on field flavour
            const isCategoricalScheme = categoricalSchemes.some(s => s.id === effectiveColorScheme);
            const updates: any = { colorFieldId: field.id, colorField: field };
            if (field.flavour === 'continuous' && isCategoricalScheme) {
              updates.colorScheme = DEFAULT_SEQUENTIAL_SCHEME;
            } else if (field.flavour === 'discrete' && !isCategoricalScheme) {
              updates.colorScheme = DEFAULT_CATEGORICAL_SCHEME;
            }
            handleUpdateOverride(targetField.id, updates);
          }}
          onRemove={(_fieldIds) => handleUpdateOverride(targetField.id, { 
            colorFieldId: null, 
            colorField: null 
          })}
          onSchemeChange={(schemeId) => handleUpdateOverride(targetField.id, { 
            colorScheme: schemeId 
          })}
          onColorChange={(color) => handleUpdateOverride(targetField.id, { 
            manualColor: color 
          })}
          onBiasChange={(bias) => handleUpdateOverride(targetField.id, { 
            colorBias: bias 
          })}
          onReverseChange={(reversed) => handleUpdateOverride(targetField.id, {
            colorReversed: reversed,
          })}
        />

        <SizeFieldControl
          field={resolvedSizeField}
          sizeRange={effectiveSizeRange}
          manualSize={effectiveManualSize}
          onDrop={(field) => handleUpdateOverride(targetField.id, { 
            sizeFieldId: field.id,
            sizeField: field
          })}
          onRemove={(_fieldIds) => handleUpdateOverride(targetField.id, { 
            sizeFieldId: null, 
            sizeField: null 
          })}
          onSizeRangeChange={(range) => handleUpdateOverride(targetField.id, { 
            sizeRange: range 
          })}
          onManualSizeChange={(size) => handleUpdateOverride(targetField.id, { 
            manualSize: size 
          })}
          forceSingleSlider={globalChartType === 'tick' || globalChartType === 'gantt'}
        />

        <LabelFieldControl
          labelFields={override.labelFields || []}
          dataLabelMode={override.dataLabelMode}
          labelFontSize={override.dataLabelFontSize ?? labelFontSize}
          showDataLabelMode={true}
          onLabelDrop={(field) => {
            const currentLabelFields = override.labelFields || [];
            if (!currentLabelFields.some((f: Field) => f.id === field.id)) {
              handleUpdateOverride(targetField.id, {
                labelFields: [...currentLabelFields, field],
              });
            }
          }}
          onLabelUpdate={(field) => {
            const currentLabelFields = override.labelFields || [];
            handleUpdateOverride(targetField.id, {
              labelFields: currentLabelFields.map((f: Field) => (f.id === field.id ? field : f)),
            });
          }}
          onLabelRemove={(fieldId) => {
            const currentLabelFields = override.labelFields || [];
            const updatedLabelFields = currentLabelFields.filter((f: Field) => f.id !== fieldId);
            handleUpdateOverride(targetField.id, {
              labelFields: updatedLabelFields.length > 0 ? updatedLabelFields : undefined,
            });
          }}
          onDataLabelModeChange={(mode) => handleUpdateOverride(targetField.id, { 
            dataLabelMode: mode 
          })}
          onLabelFontSizeChange={(fontSize) => handleUpdateOverride(targetField.id, {
            dataLabelFontSize: fontSize,
          })}
        />
      </Box>
    );
  };

  // Global override rendering
  const renderGlobalControls = () => {
    const resolvedGlobalColorField = colorField as Field | null;
    const resolvedGlobalSizeField = sizeField as Field | null;
    const effectiveDistributionMode = globalChartType === 'tick' || (!globalChartType && autoSelectedType === 'tick');

    const effectiveColor = resolveColorChannel({
      field: colorField, scheme: colorScheme, bias: colorBias, reversed: colorReversed, manual: manualColor,
    });
    const effectiveManualColor = effectiveColor.manual;
    const effectiveColorScheme = effectiveColor.scheme;
    const effectiveColorBias = effectiveColor.bias;
    const effectiveColorReversed = effectiveColor.reversed;

    return (
      <Box
        sx={{
          p: 0.75,
          pt: 0.5,
          pb: 0.5,
          display: 'flex',
          flexDirection: 'column',
          // Visible separation between sections without boxy cards
          '& > * + *': {
            borderTop: `1px solid ${T.borderAlpha}`,
            pt: 0.75,
            mt: 0.75,
          },
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, minWidth: 0 }}>
          <ChartTypeControl
            chartType={globalChartType ?? undefined}
            onChange={(chartType) => {
              // Set chart-appropriate default size
              // When switching to auto-detect (chartType is null/undefined), use autoSelectedType
              const effectiveChartType = chartType ?? autoSelectedType;
              const newDefaultSize = effectiveChartType 
                ? (SIZE_DEFAULTS_BY_CHART_TYPE[effectiveChartType] ?? SIZE_DEFAULT_FALLBACK)
                : SIZE_DEFAULT_FALLBACK;

              applyGlobalActions(
                [
                  { type: 'SET_GLOBAL_CHART_TYPE', payload: chartType ?? null },
                  { type: 'SET_MANUAL_SIZE', payload: newDefaultSize },
                ],
                { clearOverrides: clearChartTypeOverridesForAllFields },
              );
            }}
            autoSelectedType={autoSelectedType}
            lineVariant={lineVariant}
            onLineVariantChange={(variant) => {
              applyGlobalAction({ type: 'SET_LINE_VARIANT', payload: variant });
            }}
            distributionVariant={distributionVariant}
            onDistributionVariantChange={(variant) => {
              applyGlobalAction({ type: 'SET_DISTRIBUTION_VARIANT', payload: variant });
            }}
          />

          {globalChartType === 'line' && lineVariant === 'area' && (
            <AreaFillOpacityControl
              value={areaFillOpacity ?? DEFAULT_AREA_FILL_OPACITY}
              onChange={(opacity) => {
                applyGlobalAction({ type: 'SET_AREA_FILL_OPACITY', payload: opacity });
              }}
            />
          )}
        </Box>

        {isValueAxisChart && (
          <ValueAxisStartControl
            value={valueAxisStart}
            onChange={(value) => {
              applyGlobalAction(
                { type: 'SET_VALUE_AXIS_START', payload: value },
                { clearOverrides: clearValueAxisStartOverridesForAllFields },
              );
            }}
          />
        )}

        {globalChartType === 'density' && <DensityParametersSection />}
        {globalChartType === 'map' && <MapParametersSection />}

        <ColorFieldControl
          field={resolvedGlobalColorField}
          colorScheme={effectiveColorScheme}
          colorBias={effectiveColorBias}
          colorReversed={effectiveColorReversed}
          manualColor={effectiveManualColor}
          onDrop={(field) => shelfActions.setField('color', field)}
          onRemove={(_fieldIds) => {
            applyGlobalAction(
              { type: 'SET_COLOR_FIELD', payload: null },
              { clearOverrides: clearColorOverridesForAllFields },
            );
          }}
          onSchemeChange={(schemeId) => {
            applyGlobalAction(
              { type: 'SET_COLOR_SCHEME', payload: schemeId },
              { clearOverrides: clearColorOverridesForAllFields },
            );
          }}
          onColorChange={(color) => {
            applyGlobalAction(
              { type: 'SET_MANUAL_COLOR', payload: color },
              { clearOverrides: clearColorOverridesForAllFields },
            );
          }}
          onBiasChange={(bias) => {
            applyGlobalAction(
              { type: 'SET_COLOR_BIAS', payload: bias },
              { clearOverrides: clearColorOverridesForAllFields },
            );
          }}
          onReverseChange={(reversed) => {
            applyGlobalAction(
              { type: 'SET_COLOR_REVERSED', payload: reversed },
              { clearOverrides: clearColorOverridesForAllFields },
            );
          }}
          onEditValueColors={() => setValueColorsOpen(true)}
          trailing={showSeriesLabels ? (
            <SeriesLabelControl
              value={lineSeriesLabels}
              onChange={(mode) => {
                applyGlobalAction({ type: 'SET_LINE_SERIES_LABELS', payload: mode });
              }}
            />
          ) : undefined}
        />
        {valueColorsOpen && (
          <CategoryColorsDialog open onClose={() => setValueColorsOpen(false)} />
        )}

        {showLineColorMode && (
          <LineColorModeControl
            value={lineColorMode}
            onChange={(mode) => {
              applyGlobalAction({ type: 'SET_LINE_COLOR_MODE', payload: mode });
            }}
          />
        )}

        <BackgroundFieldControl
          field={facetBackgroundField as Field | null}
          colorScheme={facetBackgroundScheme || 'tableau10'}
          opacity={facetBackgroundOpacity ?? 0.12}
          onDrop={(field) => shelfActions.setField('background', field)}
          onRemove={(_fieldIds) => {
            applyGlobalAction({ type: 'SET_FACET_BACKGROUND_FIELD', payload: null });
          }}
          onSchemeChange={(schemeId) => {
            applyGlobalAction({ type: 'SET_FACET_BACKGROUND_SCHEME', payload: schemeId });
          }}
          onOpacityChange={(opacity) => {
            applyGlobalAction({ type: 'SET_FACET_BACKGROUND_OPACITY', payload: opacity });
          }}
        />

        <SizeFieldControl
          field={resolvedGlobalSizeField}
          sizeRange={sizeRange}
          manualSize={manualSize}
          onDrop={(field) => shelfActions.setField('size', field)}
          onRemove={(_fieldIds) => {
            applyGlobalAction(
              { type: 'SET_SIZE_FIELD', payload: null },
              { clearOverrides: clearSizeOverridesForAllFields },
            );
          }}
          onSizeRangeChange={(range) => {
            applyGlobalAction({ type: 'SET_SIZE_RANGE', payload: range });
          }}
          onManualSizeChange={(size) => {
            applyGlobalAction({ type: 'SET_MANUAL_SIZE', payload: size });
          }}
          forceSingleSlider={effectiveDistributionMode || globalChartType === 'gantt'}
        />

        <ShapeFieldControl
          field={shapeField}
          manualShape={manualShape}
          onDrop={(field) => shelfActions.setField('shape', field)}
          onManualShapeChange={(shape) => {
            applyGlobalAction({ type: 'SET_MANUAL_SHAPE', payload: shape });
          }}
          onRemove={(_fieldIds) => {
            applyGlobalAction({ type: 'REMOVE_SHAPE_FIELD' });
          }}
        />

        {isLineChart && (
          <LineStyleFieldControl
            field={lineStyleField}
            manualLineStyle={manualLineStyle}
            onDrop={(field) => shelfActions.setField('lineStyle', field)}
            onManualLineStyleChange={(style) => {
              applyGlobalAction({ type: 'SET_MANUAL_LINE_STYLE', payload: style });
            }}
            onRemove={(_fieldIds) => {
              applyGlobalAction({ type: 'REMOVE_LINE_STYLE_FIELD' });
            }}
          />
        )}

        {isEventLayerChart && (
          <EventFieldControl
            field={eventField}
            params={eventLayerParams}
            onDrop={(field) => shelfActions.setField('event', field)}
            onRemove={(_fieldIds) => {
              applyGlobalAction({ type: 'REMOVE_EVENT_FIELD' });
            }}
            onParamsChange={(params) => {
              applyGlobalAction({ type: 'UPDATE_EVENT_LAYER_PARAMS', payload: params });
            }}
          />
        )}

        <LabelFieldControl
          labelFields={labelFields as Field[] || []}
          showLabelsEnabled={true}
          labelsEnabled={labelsEnabled}
          labelFontSize={labelFontSize}
          labelSamplingStrategy={labelSamplingStrategy}
          labelSamplingThreshold={labelSamplingThreshold}
          onLabelDrop={shelfActions.addLabelField}
          onLabelUpdate={(field) => {
            applyGlobalAction({ type: 'UPDATE_FIELD', payload: field });
          }}
          onLabelRemove={(fieldId) => {
            const currentLabelFields = labelFields as Field[] || [];
            const updatedLabelFields = currentLabelFields.filter((f: Field) => f.id !== fieldId);
            applyGlobalAction(
              { type: 'SET_LABEL_FIELDS', payload: updatedLabelFields },
              { clearOverrides: clearLabelOverridesForAllFields },
            );
          }}
          onLabelsEnabledChange={(enabled) => {
            applyGlobalAction({ type: 'SET_LABELS_ENABLED', payload: enabled });
          }}
          onLabelFontSizeChange={(fontSize) => {
            applyGlobalAction({ type: 'SET_LABEL_FONT_SIZE', payload: fontSize });
          }}
          onLabelDensityChange={(strategy, threshold) => {
            applyGlobalActions([
              { type: 'SET_LABEL_SAMPLING_STRATEGY', payload: strategy },
              { type: 'SET_LABEL_SAMPLING_THRESHOLD', payload: threshold },
            ]);
          }}
        />

        <TooltipFieldControl
          tooltipFields={(tooltipFields as Field[]) || []}
          onTooltipDrop={shelfActions.addTooltipField}
          onTooltipRemove={(fieldId) => {
            applyGlobalAction({ type: 'REMOVE_TOOLTIP_FIELD', payload: fieldId });
          }}
          onUpdateField={(field) => {
            applyGlobalAction({ type: 'UPDATE_FIELD', payload: field });
          }}
        />
      </Box>
    );
  };

  return (
    <PropertySection
      title="Field Overrides"
      icon={<TuneIcon fontSize="small" />}
      defaultExpanded={false}
      storageKey="fieldOverridesPanel.expanded"
    >
      <Box sx={{ display: 'flex', flexDirection: 'column' }}>
        {rows.map((row) => {
          const isGlobal = row.id === '__all__';
          const isExpanded = expandedId === row.id;
          const hasOverride = !isGlobal && !!fieldOverrides[row.id];

          return (
            <FieldOverrideRow
              key={row.id}
              id={row.id}
              label={row.label}
              axis={row.axis}
              isGlobal={isGlobal}
              hasOverride={hasOverride}
              isExpanded={isExpanded}
              onToggle={() => setExpandedId(isExpanded ? null : row.id)}
              onClear={() => handleClearOverride(row.id)}
            >
              {isGlobal ? renderGlobalControls() : (row.field && renderFieldControls(row.field))}
            </FieldOverrideRow>
          );
        })}
      </Box>
    </PropertySection>
  );
};

export default FieldOverridesPanel;
