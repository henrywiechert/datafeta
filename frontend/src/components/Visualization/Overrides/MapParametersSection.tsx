// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * MapParametersSection
 *
 * Inline controls shown when the map chart type is active: what the map draws
 * underneath (when the server offers raster tiles), then either the point
 * map's grouping (lon/lat squares and their width) or, for a choropleth (a
 * region field instead of lon/lat), which field names the regions and whether
 * they are countries or states/provinces.
 */

import React, { useEffect, useState } from 'react';
import { Box, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useVisualizationContext } from '../../../contexts/VisualizationContext';
import { useAppConfig } from '../../../contexts/AppConfigContext';
import { useDataSource } from '../../../contexts/DataSourceContext/useDataSource';
import { DEFAULT_MAP_PARAMS } from '../../../types';
import { getFieldDisplayName } from '../../../utils/fieldUtils';
import { mapRegionFieldCandidates, pickMapAxisFields, pickMapRegionField } from '../../../utils/mapUtils';

const toggleSx = { '& .MuiToggleButton-root': { py: 0.25, px: 1, fontSize: '0.75rem', textTransform: 'none' } };

const MapParametersSection: React.FC = () => {
  const { state, dispatch } = useVisualizationContext();
  const { virtualColumns } = useDataSource().dataSource;
  const params = { ...DEFAULT_MAP_PARAMS, ...state.chartTypeParams?.map };
  const tilesAvailable = !!useAppConfig().appConfig.mapTiles;
  const [widthText, setWidthText] = useState(params.binWidth === null ? '' : String(params.binWidth));

  useEffect(() => {
    setWidthText(params.binWidth === null ? '' : String(params.binWidth));
  }, [params.binWidth]);

  const commitWidth = () => {
    const parsed = Number(widthText);
    const binWidth = widthText.trim() !== '' && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    dispatch({ type: 'UPDATE_MAP_PARAMS', payload: { binWidth } });
    if (binWidth === null) setWidthText('');
  };

  // Same pick as the chart: lon/lat first, else a region field.
  const isPointMap = !!pickMapAxisFields(state.xAxisFields, state.yAxisFields, virtualColumns);
  const regionCandidates = isPointMap ? [] : mapRegionFieldCandidates(state.xAxisFields, state.yAxisFields, virtualColumns);
  const regionField = isPointMap
    ? null
    : pickMapRegionField(state.xAxisFields, state.yAxisFields, params.regionField, virtualColumns);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      {tilesAvailable && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="caption" sx={{ minWidth: 72 }}>Background</Typography>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={params.basemap}
            onChange={(_, value) => value && dispatch({ type: 'UPDATE_MAP_PARAMS', payload: { basemap: value } })}
            sx={toggleSx}
          >
            <ToggleButton value="tiles">Tiles</ToggleButton>
            <ToggleButton value="outlines">Outlines</ToggleButton>
          </ToggleButtonGroup>
        </Box>
      )}
      {regionField ? (
        <>
          {regionCandidates.length > 1 && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="caption" sx={{ minWidth: 72 }}>Regions from</Typography>
              <ToggleButtonGroup
                size="small"
                exclusive
                value={regionField.columnName}
                onChange={(_, value) => value && dispatch({ type: 'UPDATE_MAP_PARAMS', payload: { regionField: value } })}
                sx={toggleSx}
              >
                {regionCandidates.map((field) => (
                  <ToggleButton key={field.id} value={field.columnName}>{getFieldDisplayName(field)}</ToggleButton>
                ))}
              </ToggleButtonGroup>
            </Box>
          )}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="caption" sx={{ minWidth: 72 }}>Regions</Typography>
            <ToggleButtonGroup
              size="small"
              exclusive
              value={params.regionLevel}
              onChange={(_, value) => value && dispatch({ type: 'UPDATE_MAP_PARAMS', payload: { regionLevel: value } })}
              sx={toggleSx}
            >
              <ToggleButton value="auto">Auto</ToggleButton>
              <ToggleButton value="countries">Countries</ToggleButton>
              <ToggleButton value="admin1">States</ToggleButton>
            </ToggleButtonGroup>
          </Box>
          <Typography variant="caption" color="text.secondary">
            {getFieldDisplayName(regionField)} values name the regions (names or ISO codes);
            {params.regionLevel === 'auto'
              ? ' countries, or states and provinces when more of them match.'
              : params.regionLevel === 'countries'
                ? ' matched as countries.'
                : ' matched as states and provinces.'}
          </Typography>
        </>
      ) : (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="caption" sx={{ minWidth: 72 }}>Group by</Typography>
            <ToggleButtonGroup
              size="small"
              exclusive
              value={params.binning}
              onChange={(_, value) => value && dispatch({ type: 'UPDATE_MAP_PARAMS', payload: { binning: value } })}
              sx={toggleSx}
            >
              <ToggleButton value="auto">Bins</ToggleButton>
              <ToggleButton value="points">Points</ToggleButton>
            </ToggleButtonGroup>
          </Box>
          {params.binning === 'auto' && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="caption" sx={{ minWidth: 72 }}>Bin width</Typography>
              <TextField
                size="small"
                variant="standard"
                value={widthText}
                placeholder="auto"
                onChange={(e) => setWidthText(e.target.value)}
                onBlur={commitWidth}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                inputProps={{ inputMode: 'decimal', style: { fontSize: '0.75rem' } }}
                sx={{ width: 64 }}
              />
              <Typography variant="caption" color="text.secondary">degrees</Typography>
            </Box>
          )}
          <Typography variant="caption" color="text.secondary">
            {params.binning === 'auto'
              ? 'With a measure, rows are grouped into squares and drawn at their centres.'
              : 'Each distinct coordinate is its own point.'}
          </Typography>
        </>
      )}
    </Box>
  );
};

export default MapParametersSection;
