// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useCallback } from 'react';
import { GridResultModel } from '../../../../observable-plot-generator/gridModel';
import { GRID_DIVIDER_COLOR } from '../../../../config/chartLayoutConfig';
import { renderWithBreaks } from '../utils/labelUtils';
import { useVisualizationContext } from '../../../../contexts/VisualizationContext';
import {
  FacetHeaderLabelStyle,
  FacetLabelAlign,
  FacetLeftValuesLabelStyle,
} from '../../../../contexts/VisualizationContext/types';
import type { CategoryAxisActions } from '../../../../utils/categoryAxisActions';
import FacetStylePopover from './FacetStylePopover';
import FacetValueLevel from './FacetValueLevel';
import { useHeaderStyleState } from './useHeaderStyleState';
import { useFacetValueMenu } from './useFacetValueMenu';
import { useValuesDepthHandlers } from './useValuesDepthHandlers';
import { useValuesStyleState } from './useValuesStyleState';
import {
  formatFacetAxisTitle,
  getOrientationStyles,
  getEffectiveFacetLabelStyles,
  resolveFlexAlignment,
  resolveTextAlignment,
} from '../utils/facetLabelUtils';

interface LeftFacetLabelsProps {
  grid: GridResultModel;
  plotRowsSpec: string;
  baseRows: number;
  facetLeftHeaderPx: number;
  facetLeftValueWidthsPx: number[];
  /** Width (px) of each Y-axis measure value column (Tableau "Measure Values"). */
  yMeasureBandWidthsPx?: number[];
  /** Filters by and sorts the facets; without it (dashboards) the headers have no menu. */
  categoryAxisActions?: CategoryAxisActions;
}

const LeftFacetLabelsComponent: React.FC<LeftFacetLabelsProps> = ({
  grid,
  plotRowsSpec,
  baseRows,
  facetLeftHeaderPx,
  facetLeftValueWidthsPx,
  yMeasureBandWidthsPx = [],
  categoryAxisActions,
}) => {
  const { state, dispatch } = useVisualizationContext();
  const effectiveFacetLabelStyles = getEffectiveFacetLabelStyles(state.facetLabelStyles, state.globalChartType);

  const handleHeaderStyleChange = useCallback((updates: Partial<FacetHeaderLabelStyle & { widthPx: number | null }>) => {
    dispatch({ type: 'SET_FACET_LEFT_HEADER_STYLE', payload: updates });
  }, [dispatch]);

  const handleHeaderSizeReset = useCallback(() => {
    handleHeaderStyleChange({ widthPx: null });
  }, [handleHeaderStyleChange]);

  const handleValuesStyleChange = useCallback((updates: Partial<FacetLeftValuesLabelStyle>) => {
    dispatch({ type: 'SET_FACET_LEFT_VALUES_STYLE', payload: updates });
  }, [dispatch]);

  const headerStyle = effectiveFacetLabelStyles?.leftHeader ?? state.facetLabelStyles.leftHeader;
  const valuesStyle = effectiveFacetLabelStyles?.leftValues ?? state.facetLabelStyles.leftValues;
  const {
    anchorEl: headerAnchor,
    activeDepth: activeHeaderDepth,
    activeFontSize: activeHeaderFontSize,
    activeOrientation: activeHeaderOrientation,
    activeHorizontalAlign: activeHeaderHorizontalAlign,
    activeVerticalAlign: activeHeaderVerticalAlign,
    handleClick: handleHeaderClick,
    handleClose: handleHeaderClose,
  } = useHeaderStyleState(headerStyle, {
    defaultOrientation: 'vertical',
    defaultHorizontalAlign: 'center',
    defaultVerticalAlign: 'center',
    useDepthOverrides: false,
  });
  const valuesStyleState = useValuesStyleState(valuesStyle, {
    defaultOrientation: 'vertical',
    defaultHorizontalAlign: 'center',
    defaultVerticalAlign: 'center',
    defaultWrapMode: 'wrap',
  });
  const {
    anchorEl: valuesAnchor,
    activeDepth: activeValuesDepth,
    activeOrientation: activeValuesOrientation,
    activeHorizontalAlign: activeValuesHorizontalAlign,
    activeVerticalAlign: activeValuesVerticalAlign,
    activeWrapMode: activeValuesWrapMode,
    handleClick: handleValuesClick,
    handleClose: handleValuesClose,
  } = valuesStyleState;
  const rowLevels = grid.headers?.rows?.levels || [];
  const valueMenu = useFacetValueMenu({ levels: rowLevels, actions: categoryAxisActions, styleState: valuesStyleState });

  const handleHeaderDepthAlignChange = useCallback((axis: 'horizontal' | 'vertical', alignment: FacetLabelAlign) => {
    if (axis === 'horizontal') {
      handleHeaderStyleChange({ horizontalAlign: alignment });
      return;
    }

    handleHeaderStyleChange({ verticalAlign: alignment });
  }, [handleHeaderStyleChange]);

  const handleHeaderDepthOrientationChange = useCallback((orientation: 'horizontal' | 'vertical') => {
    handleHeaderStyleChange({ orientation });
  }, [handleHeaderStyleChange]);

  const handleHeaderDepthFontSizeChange = useCallback((fontSize: number) => {
    handleHeaderStyleChange({ fontSize: Math.max(8, Math.min(26, fontSize)) });
  }, [handleHeaderStyleChange]);

  const {
    handleAlignChange: handleValuesDepthAlignChange,
    handleOrientationChange: handleValuesDepthOrientationChange,
    handleWrapModeChange: handleValuesDepthWrapModeChange,
  } = useValuesDepthHandlers(valuesStyle, activeValuesDepth, handleValuesStyleChange);

  const rowTuples = grid.headers?.rows?.orderedValueTuples ?? [];
  const measureBands = grid.measureBands?.rows ?? [];
  const bandCount = Math.min(yMeasureBandWidthsPx.length, measureBands.length);
  const bodyRowCount = grid.layout?.rows || 1;

  if (rowLevels.length === 0 && bandCount === 0) return null;

  // Track layout: optional dimension header column + one column per hierarchy
  // level, then one value column per Y-axis measure band.
  const dimTrackCount = rowLevels.length > 0 ? 1 + rowLevels.length : 0;
  const dimTrackSizes = rowLevels.length > 0
    ? [`${facetLeftHeaderPx}px`, ...facetLeftValueWidthsPx.map((width) => `${width}px`)]
    : [];
  const bandTrackSizes = yMeasureBandWidthsPx
    .slice(0, bandCount)
    .map((width) => `${width}px`);
  const gridTemplateColumns = [...dimTrackSizes, ...bandTrackSizes].join(' ') || '0px';

  const facetAxisTitle = formatFacetAxisTitle(rowLevels);
  const headerFontSize = headerStyle.fontSize;
  const headerOrientation = headerStyle.orientation;
  const headerHorizontalAlign = headerStyle.horizontalAlign ?? 'center';
  const headerVerticalAlign = headerStyle.verticalAlign ?? 'center';
  const headerOrientationStyles = getOrientationStyles(headerOrientation, headerFontSize);

  return (
    <div
      style={{
        gridColumn: 1,
        gridRow: '1 / span ' + (grid.layout?.rows || 1),
        display: 'grid',
        gridTemplateColumns,
        gridTemplateRows: plotRowsSpec,
        alignItems: 'stretch',
      }}
    >
      {rowLevels.length > 0 && (
        <div
          style={{
            gridColumn: 1,
            gridRow: '1 / -1',
            position: 'sticky',
            top: 0,
            bottom: 0,
            margin: 'auto 0',
            height: 'fit-content',
            display: 'flex',
            alignItems: resolveFlexAlignment(headerVerticalAlign),
            justifyContent: resolveFlexAlignment(headerHorizontalAlign),
            zIndex: 2,
            width: '100%',
            textAlign: resolveTextAlignment(headerHorizontalAlign),
          }}
        >
          <div
            onClick={(event) => handleHeaderClick(event, 0, facetAxisTitle)}
            title={`Click to edit style: ${facetAxisTitle}`}
            style={{
              display: 'flex',
              width: '100%',
              fontWeight: 600,
              padding: '4px 2px',
              cursor: 'pointer',
              justifyContent: resolveFlexAlignment(headerHorizontalAlign),
              alignItems: resolveFlexAlignment(headerVerticalAlign),
              textAlign: resolveTextAlignment(headerHorizontalAlign),
              ...headerOrientationStyles,
            }}
          >
            {renderWithBreaks(facetAxisTitle)}
          </div>
        </div>
      )}

      {Array.from({ length: bandCount }).map((_, bandIdx) => {
        const band = measureBands[bandIdx];
        const colTrack = dimTrackCount + bandIdx + 1;
        return (
          <React.Fragment key={`ymeasure-band-${bandIdx}`}>
            {Array.from({ length: bodyRowCount }).map((__, rowIdx) => {
              const value = band.values[rowIdx] ?? '';
              return (
                <div
                  key={`ymeasure-band-${bandIdx}-row-${rowIdx}`}
                  title={value ? `${band.label}: ${value}` : band.label}
                  style={{
                    gridColumn: colTrack,
                    gridRow: rowIdx + 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    padding: '2px 6px',
                    borderLeft: `1px solid ${GRID_DIVIDER_COLOR}`,
                    borderBottom: `1px solid ${GRID_DIVIDER_COLOR}`,
                    fontVariantNumeric: 'tabular-nums',
                    fontSize: `${valuesStyle.fontSize}px`,
                    overflow: 'hidden',
                    whiteSpace: 'nowrap',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {value}
                </div>
              );
            })}
          </React.Fragment>
        );
      })}

      {rowLevels.map((_, levelIdx) => (
        <FacetValueLevel
          key={`yval-level-${levelIdx}`}
          axis="rows"
          levelIdx={levelIdx}
          orderedTuples={rowTuples}
          baseSpan={baseRows}
          valuesStyle={valuesStyle}
          defaultOrientation="vertical"
          cellStyle={{
            borderRight: levelIdx === rowLevels.length - 1 ? `1px solid ${GRID_DIVIDER_COLOR}` : undefined,
            borderLeft: levelIdx > 0 ? `1px solid ${GRID_DIVIDER_COLOR}` : undefined,
            borderBottom: `1px solid ${GRID_DIVIDER_COLOR}`,
          }}
          onValueClick={handleValuesClick}
          onValueContextMenu={valueMenu.onValueContextMenu}
          markedKey={valueMenu.markedKey(levelIdx)}
        />
      ))}

      <FacetStylePopover
        anchorEl={headerAnchor}
        onClose={handleHeaderClose}
        title="Left Facet Header Style"
        scopeLabel={activeHeaderDepth ? `Facet names: ${activeHeaderDepth.label}` : undefined}
        fontSize={activeHeaderFontSize}
        orientation={activeHeaderOrientation}
        horizontalAlign={activeHeaderHorizontalAlign}
        verticalAlign={activeHeaderVerticalAlign}
        onFontSizeChange={handleHeaderDepthFontSizeChange}
        onOrientationChange={(orientation) => handleHeaderDepthOrientationChange(orientation as 'horizontal' | 'vertical')}
        onHorizontalAlignChange={(alignment) => handleHeaderDepthAlignChange('horizontal', alignment)}
        onVerticalAlignChange={(alignment) => handleHeaderDepthAlignChange('vertical', alignment)}
        onResetSize={handleHeaderSizeReset}
        orientationOptions={['horizontal', 'vertical']}
      />

      <FacetStylePopover
        anchorEl={valuesAnchor}
        onClose={handleValuesClose}
        title="Left Facet Values Style"
        scopeLabel={activeValuesDepth ? `Hierarchy ${activeValuesDepth.depthIndex + 1}: ${activeValuesDepth.label}` : undefined}
        fontSize={valuesStyle.fontSize}
        orientation={activeValuesOrientation}
        horizontalAlign={activeValuesHorizontalAlign}
        verticalAlign={activeValuesVerticalAlign}
        wrapMode={activeValuesWrapMode}
        onFontSizeChange={(fontSize) => handleValuesStyleChange({ fontSize })}
        onOrientationChange={(orientation) => handleValuesDepthOrientationChange(orientation as 'horizontal' | 'vertical')}
        onHorizontalAlignChange={(alignment) => handleValuesDepthAlignChange('horizontal', alignment)}
        onVerticalAlignChange={(alignment) => handleValuesDepthAlignChange('vertical', alignment)}
        onWrapModeChange={(mode) => handleValuesDepthWrapModeChange(mode)}
        onOpenMenu={valueMenu.onOpenMenu}
        orientationOptions={['horizontal', 'vertical']}
      />

      {valueMenu.menu}
    </div>
  );
};

export const LeftFacetLabels = React.memo(LeftFacetLabelsComponent, (prevProps, nextProps) => {
  return (
    prevProps.plotRowsSpec === nextProps.plotRowsSpec &&
    prevProps.baseRows === nextProps.baseRows &&
    prevProps.facetLeftHeaderPx === nextProps.facetLeftHeaderPx &&
    prevProps.facetLeftValueWidthsPx === nextProps.facetLeftValueWidthsPx &&
    prevProps.yMeasureBandWidthsPx === nextProps.yMeasureBandWidthsPx &&
    prevProps.categoryAxisActions === nextProps.categoryAxisActions &&
    prevProps.grid.headers === nextProps.grid.headers &&
    prevProps.grid.layout === nextProps.grid.layout &&
    prevProps.grid.measureBands === nextProps.grid.measureBands
  );
});
