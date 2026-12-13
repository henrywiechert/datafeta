// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * MapParametersSection
 *
 * Inline controls shown when the map chart type is active: whether a map with
 * a measure groups rows into lon/lat squares, the square width, and (when the
 * server offers raster tiles) what the map draws underneath.
 */

import React, { useEffect, useState } from 'react';
import { Box, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useVisualizationContext } from '../../../contexts/VisualizationContext';
import { useAppConfig } from '../../../contexts/AppConfigContext';
import { DEFAULT_MAP_PARAMS } from '../../../types';

const MapParametersSection: React.FC = () => {
  const { state, dispatch } = useVisualizationContext();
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

  const toggleSx = { '& .MuiToggleButton-root': { py: 0.25, px: 1, fontSize: '0.75rem', textTransform: 'none' } };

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
    </Box>
  );
};

export default MapParametersSection;
