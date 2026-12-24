// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Box } from '@mui/material';
import { SIZE_DEFAULTS_BY_CHART_TYPE, SIZE_DEFAULT_FALLBACK } from '../../../config/chartLayoutConfig';
import { Field, FieldOverrideState, LineVariant, UserChartType, ValueAxisStart } from '../../../types';
import { T } from '../../../theme/tokens';
import ColorPalettePopover from '../Color/ColorPalettePopover';
import ChartTypeControl from './ChartTypeControl';
import FixedSettingLabel from './FixedSettingLabel';
import LabelFieldControl from './LabelFieldControl';
import LineFillControl from './LineFillControl';
import LineStyleFieldControl from './LineStyleFieldControl';
import SizeFieldControl from './SizeFieldControl';
import { FieldValueAxisStartControl } from './ValueAxisStartControl';

/** What the marks of a measure group look like: the sheet's settings, then the group's, then a member's. */
export interface LayerLook {
  chartType: UserChartType;
  lineVariant: LineVariant;
  areaFillOpacity: number;
  manualLineStyle: string;
  manualSize: number;
  sizeRange: [number, number];
  labelFontSize: number;
}

/** `base` with the settings of the group or of a member applied, as the chart generator does (measureLayers). */
export function layerLookWith(base: LayerLook, override: FieldOverrideState = {}): LayerLook {
  const chartType = override.chartType ?? base.chartType;
  return {
    chartType,
    lineVariant: override.lineVariant ?? base.lineVariant,
    areaFillOpacity: override.areaFillOpacity ?? base.areaFillOpacity,
    manualLineStyle: override.manualLineStyle ?? base.manualLineStyle,
    manualSize: override.manualSize
      ?? (chartType === base.chartType ? base.manualSize : SIZE_DEFAULTS_BY_CHART_TYPE[chartType] ?? SIZE_DEFAULT_FALLBACK),
    sizeRange: override.sizeRange ?? base.sizeRange,
    labelFontSize: override.dataLabelFontSize ?? base.labelFontSize,
  };
}

interface MeasureLayerControlsProps {
  override: FieldOverrideState;
  /** The look without these settings. */
  base: LayerLook;
  /** The sheet's fields: they stay in charge of their channel. */
  sizeField: Field | null;
  lineStyleField: Field | null;
  /** The fixed color; undefined where a color has no effect. */
  color?: string;
  /** The sheet's value axis setting; undefined for members, which share one axis. */
  sheetValueAxisStart?: ValueAxisStart;
  onUpdate: (patch: Partial<FieldOverrideState>) => void;
}

/**
 * Settings of a measure group on an axis, or of one of its members. All
 * members come from one query, so there are only fixed settings here: a field
 * would split the rows of every member.
 */
const MeasureLayerControls: React.FC<MeasureLayerControlsProps> = ({
  override,
  base,
  sizeField,
  lineStyleField,
  color,
  sheetValueAxisStart,
  onUpdate,
}) => {
  const look = layerLookWith(base, override);
  const isLine = look.chartType === 'line';
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        '& > * + *': { borderTop: `1px solid ${T.borderAlpha}`, pt: 0.75, mt: 0.75 },
      }}
    >
      <ChartTypeControl
        marksOnly
        chartType={override.chartType}
        autoSelectedType={base.chartType}
        onChange={(chartType) => onUpdate({ chartType })}
        lineVariant={look.lineVariant}
        onLineVariantChange={(lineVariant) => onUpdate({ lineVariant })}
      />

      {isLine && (
        <LineStyleFieldControl
          field={lineStyleField}
          manualLineStyle={look.manualLineStyle}
          onManualLineStyleChange={(manualLineStyle) => onUpdate({ manualLineStyle })}
          trailing={(
            <LineFillControl
              variant={look.lineVariant}
              opacity={look.areaFillOpacity}
              onVariantChange={(lineVariant) => onUpdate({ lineVariant })}
              onOpacityChange={(areaFillOpacity) => onUpdate({ areaFillOpacity })}
            />
          )}
        />
      )}

      {sheetValueAxisStart && (
        <FieldValueAxisStartControl
          value={override.valueAxisStart}
          sheetValue={sheetValueAxisStart}
          onChange={(valueAxisStart) => onUpdate({ valueAxisStart })}
        />
      )}

      {color !== undefined && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <ColorPalettePopover
            fieldFlavour={null}
            manualColor={color}
            onManualColorChange={(manualColor) => onUpdate({ manualColor })}
          />
          <FixedSettingLabel>Color</FixedSettingLabel>
        </Box>
      )}

      <SizeFieldControl
        field={sizeField}
        sizeRange={look.sizeRange}
        manualSize={look.manualSize}
        onSizeRangeChange={(sizeRange) => onUpdate({ sizeRange })}
        onManualSizeChange={(manualSize) => onUpdate({ manualSize })}
      />

      <LabelFieldControl
        dataLabelMode={override.dataLabelMode}
        labelFontSize={look.labelFontSize}
        showDataLabelMode
        onDataLabelModeChange={(dataLabelMode) => onUpdate({ dataLabelMode })}
        onLabelFontSizeChange={(dataLabelFontSize) => onUpdate({ dataLabelFontSize })}
      />
    </Box>
  );
};

export default MeasureLayerControls;
