// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useCallback, useMemo } from 'react';
import { Box, Typography } from '@mui/material';
import { Field, QueryResult } from '../../../types';
import { getFieldDisplayName } from '../../../utils/fieldUtils';
import {
  deriveSizeLegendInfo,
  HEATMAP_MANUAL_SIZE_MAX,
  normalizeHeatmapCellScale,
  SizeLegendGlyph,
  SizeLegendInfo,
} from '../../../observable-plot-generator/utils/sizeUtils';
import DiscreteEncodingLegendPanel from './DiscreteEncodingLegendPanel';
import type { LegendFilterAction } from './LegendPanel';
import { formatPercent } from '../../../utils/valueFormat';
import { dateCategoryFormatOf } from '../../../observable-plot-generator/utils/dateFormatUtils';
import styles from './LegendPanel.module.css';

interface SizeLegendPanelProps {
  sizeField: Field | null;
  queryResult: QueryResult | null;
  glyph: SizeLegendGlyph;
  sizeRange: [number, number];
  manualSize: number;
  onFilterAction?: (action: LegendFilterAction, values: any[], allDomainValues: any[]) => void;
}

/** Side of the reference cell a heatmap square is drawn in; real heatmap cells vary in size. */
const HEATMAP_CELL_PX = 28;
const STROKE_GLYPH_LENGTH_PX = 24;

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });

function glyphBox(glyph: SizeLegendGlyph, size: number): { width: number; height: number } {
  switch (glyph) {
    case 'circle':
      return { width: 2 * size + 1, height: 2 * size + 1 };
    case 'stroke':
      return { width: STROKE_GLYPH_LENGTH_PX, height: size };
    case 'square':
      return { width: HEATMAP_CELL_PX, height: HEATMAP_CELL_PX };
  }
}

function glyphShape(glyph: SizeLegendGlyph, size: number, width: number, height: number): React.ReactNode {
  switch (glyph) {
    case 'circle':
      return <circle cx={width / 2} cy={height / 2} r={size} fill="currentColor" fillOpacity={0.25} stroke="currentColor" />;
    case 'stroke':
      return <line x1={0} x2={width} y1={height / 2} y2={height / 2} stroke="currentColor" strokeWidth={size} />;
    case 'square': {
      const side = width * normalizeHeatmapCellScale(size, HEATMAP_MANUAL_SIZE_MAX);
      const offset = (width - side) / 2;
      return (
        <>
          <rect x={0.5} y={0.5} width={width - 1} height={height - 1} fill="none" stroke="currentColor" strokeOpacity={0.35} strokeDasharray="2 2" />
          <rect x={offset} y={offset} width={side} height={side} fill="currentColor" fillOpacity={0.25} stroke="currentColor" />
        </>
      );
    }
  }
}

/** One size drawn at the pixel size the chart uses for it. */
const SizeGlyph: React.FC<{ glyph: SizeLegendGlyph; size: number }> = ({ glyph, size }) => {
  const { width, height } = glyphBox(glyph, size);
  return (
    <svg width={width} height={height} aria-hidden="true" className={styles.sizeGlyph}>
      {glyphShape(glyph, size, width, height)}
    </svg>
  );
};

/**
 * Legend for the size channel. A discrete field lists every value with its
 * glyph (and supports Keep only / Exclude); a continuous field shows a strip
 * of glyphs sampled from the data minimum to maximum.
 */
const SizeLegendPanel: React.FC<SizeLegendPanelProps> = ({
  sizeField,
  queryResult,
  glyph,
  sizeRange,
  manualSize,
  onFilterAction,
}) => {
  const info = useMemo<SizeLegendInfo | null>(() => {
    if (!sizeField || !queryResult?.rows?.length) return null;
    return deriveSizeLegendInfo(queryResult.rows, sizeField, sizeRange, manualSize);
  }, [sizeField, queryResult, sizeRange, manualSize]);

  const discreteInfo = info?.kind === 'discrete' ? info : null;

  /** Width of the widest glyph, so every label starts at the same x. */
  const glyphColumnWidth = useMemo(
    () => Math.max(0, ...(discreteInfo?.legendEntries ?? []).map((entry) => glyphBox(glyph, entry.item).width)),
    [discreteInfo, glyph],
  );

  const renderSizeSwatch = useCallback(
    (size: number) => (
      <Box className={styles.sizeGlyphCell} sx={{ width: glyphColumnWidth }}>
        <SizeGlyph glyph={glyph} size={size} />
      </Box>
    ),
    [glyph, glyphColumnWidth],
  );

  if (!sizeField || !info) return null;

  if (info.kind === 'discrete') {
    return (
      <DiscreteEncodingLegendPanel
        title="Size"
        field={sizeField}
        scale={info}
        renderSwatch={renderSizeSwatch}
        onFilterAction={onFilterAction}
      />
    );
  }

  /** An end of the range as the rows hold it: a date is written as on the axes, both ends alike. */
  const formatDate = dateCategoryFormatOf([info.rawMin, info.rawMax], sizeField);
  const formatSize = (value: any): string => {
    if (value instanceof Date) return formatDate(value);
    if (typeof value !== 'number') return String(value);
    return sizeField.valueFormat === 'percent' ? formatPercent(value) : numberFormat.format(value);
  };

  return (
    <Box className={styles.container}>
      <Box className={styles.header}>
        <Typography variant="subtitle2" className={styles.title}>
          Size: {getFieldDisplayName(sizeField)}
        </Typography>
      </Box>
      <Box className={styles.content}>
        <Box className={styles.sizeStrip}>
          <Box className={styles.sizeStripGlyphs} sx={{ alignItems: glyph === 'circle' ? 'flex-end' : 'center' }}>
            {info.sizes.map((size, index) => (
              <SizeGlyph key={index} glyph={glyph} size={size} />
            ))}
          </Box>
          <Box className={styles.gradientLabels}>
            <Typography className={styles.gradientLabel}>{formatSize(info.rawMin)}</Typography>
            {info.sizes.length > 1 && (
              <Typography className={styles.gradientLabel}>{formatSize(info.rawMax)}</Typography>
            )}
          </Box>
        </Box>
      </Box>
    </Box>
  );
};

export default SizeLegendPanel;
