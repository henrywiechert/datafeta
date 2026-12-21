// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { ChartGenerationContext } from '../types';
import { buildCellDomains, buildSampleDomains } from './facetDomainContext';
import type { FacetDataIndex } from './facetDataIndex';
import type { FacetDomainContext } from './facetDomainContext';
import type { FacetPlan } from './facetPlanner';
import type { FacetSpace } from './facetSpace';
import type { FacetTrackSizes } from './facetGrid';
import type { CellGenerator, FacetCellContext, PositionedPlot } from './facetTypes';

interface FacetBackgroundHelper {
  getBackgroundForData: (facetData: any[]) => {
    backgroundColor: string | null;
    isMixed: boolean;
  };
}

export interface SampleLayout {
  baseCols: number;
  baseRows: number;
}

export interface FacetCellsResult {
  plots: PositionedPlot[];
  /** Track sizes per facet column, from that column's first-row cell. */
  colFacetTracks: FacetTrackSizes[];
  /** Track sizes per facet row, from that row's first-column cell. */
  rowFacetTracks: FacetTrackSizes[];
}

export interface FacetCellGenerationConfig {
  context: ChartGenerationContext;
  plan: FacetPlan;
  facetSpace: FacetSpace;
  dataIndex: FacetDataIndex;
  domainContext: FacetDomainContext;
  cellGenerator: CellGenerator;
  backgroundHelper: FacetBackgroundHelper | null;
  baseCols: number;
  baseRows: number;
}

export function generateSampleCellLayout(
  context: ChartGenerationContext,
  facetSpace: FacetSpace,
  dataIndex: FacetDataIndex,
  domainContext: FacetDomainContext,
  cellGenerator: CellGenerator
): SampleLayout {
  const sampleRows = dataIndex.getCellRows(
    facetSpace.safeRowCombos[0],
    facetSpace.safeColCombos[0]
  );
  const sampleDomains = buildSampleDomains(context, domainContext);
  const result = cellGenerator(sampleRows, context, sampleDomains, { row: 0, col: 0 });

  return {
    baseCols: result.columns,
    baseRows: result.rows,
  };
}

export function generateFacetCells(config: FacetCellGenerationConfig): FacetCellsResult {
  const {
    context,
    plan,
    facetSpace,
    dataIndex,
    domainContext,
    cellGenerator,
    backgroundHelper,
    baseCols,
    baseRows,
  } = config;
  const { rowFacetFields, colFacetFields } = plan;
  const allPlots: PositionedPlot[] = [];
  const colFacetTracks: FacetTrackSizes[] = [];
  const rowFacetTracks: FacetTrackSizes[] = [];

  for (let r = 0; r < facetSpace.safeRowCombos.length; r++) {
    for (let c = 0; c < facetSpace.safeColCombos.length; c++) {
      const rowValues = facetSpace.safeRowCombos[r];
      const colValues = facetSpace.safeColCombos[c];
      const cellData = dataIndex.getCellRows(
        rowValues,
        colValues
      );
      const cellDomains = buildCellDomains(context, domainContext, r, c);
      const facetCellContext: FacetCellContext = {
        rowFacetFields,
        colFacetFields,
        rowValues,
        colValues,
      };
      const cellResult = cellGenerator(cellData, context, cellDomains, { row: r, col: c }, facetCellContext);
      if (r === 0) {
        colFacetTracks.push({ sizes: cellResult.columnSizes, minSizes: cellResult.minColumnSizes });
      }
      if (c === 0) {
        rowFacetTracks.push({ sizes: cellResult.rowSizes, minSizes: cellResult.minRowSizes });
      }
      const facetBackground = backgroundHelper
        ? backgroundHelper.getBackgroundForData(cellData)
        : undefined;

      cellResult.plots.forEach((p) => {
        allPlots.push({
          ...p,
          id: `${p.id}-r${r}-c${c}`,
          position: {
            row: r * baseRows + p.position.row,
            col: c * baseCols + p.position.col,
          },
          facetBackground: facetBackground ? {
            backgroundColor: facetBackground.backgroundColor,
            isMixed: facetBackground.isMixed,
          } : undefined,
        });
      });
    }
  }

  return { plots: allPlots, colFacetTracks, rowFacetTracks };
}
