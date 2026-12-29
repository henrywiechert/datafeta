// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * MapParametersSection
 *
 * Inline controls shown when the map chart type is active: the Regions shelf
 * (a field whose values name the regions to fill) and, with points on the
 * regions, its Fill by shelf (Color then colours the points), what the map draws
 * underneath (when the server offers raster tiles), then the choropleth's
 * region level (countries, states/provinces, own shapes) when a region field
 * is set, and the point map's grouping (lon/lat squares and their width) when
 * lon/lat are on X/Y or no region field is set.
 */

import React, { Suspense, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Box, Button, MenuItem, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useVisualizationContext } from '../../../contexts/VisualizationContext';
import type { RegionFillStyle } from '../../../contexts/VisualizationContext/types';
import { useAppConfig } from '../../../contexts/AppConfigContext';
import { useDataSource } from '../../../contexts/DataSourceContext/useDataSource';
import { useShelfActions } from '../../../hooks/useShelfActions';
import { useRecordUndoPoint } from '../../../hooks/useRecordUndoPoint';
import { DEFAULT_MAP_PARAMS } from '../../../types';
import { getFieldDisplayName, getResultColumnName } from '../../../utils/fieldUtils';
import { listShapeSets, removeShapeSet, subscribeShapeSets, type ShapeSet } from '../../../utils/mapShapeSets';
import { distinctRegionValues } from '../../../utils/mapRegions';
import { pickMapAxisFields } from '../../../utils/mapUtils';
import { buildEffectiveFilterConfigurations } from '../../../utils/effectiveFilters';
import type { MapRegionLayerSpec } from '../../../viewPlanner/mapRegionLayer';
import { useMapRegionLayer } from '../ChartArea/hooks/useMapRegionLayer';
import RegionFieldControl from './RegionFieldControl';
import ColorFieldControl from './ColorFieldControl';

// The dialog brings the file reader and topojson-server with it: loaded on first use.
const ShapeSetDialog = React.lazy(() => import('./ShapeSetDialog'));

const toggleSx = { '& .MuiToggleButton-root': { py: 0.125, px: 0.75, fontSize: '0.7rem', textTransform: 'none' } };

const MapParametersSection: React.FC = () => {
  const { state, dispatch } = useVisualizationContext();
  const shelfActions = useShelfActions();
  const recordUndoPoint = useRecordUndoPoint();
  const { selectedTable, selectedDatabase, virtualTable, virtualColumns, sessionAppliedFilterConfigurations } =
    useDataSource().dataSource;
  const params = { ...DEFAULT_MAP_PARAMS, ...state.chartTypeParams?.map };
  const tilesAvailable = !!useAppConfig().appConfig.mapTiles;
  const shapeSets = useSyncExternalStore(subscribeShapeSets, listShapeSets);
  const [shapesDialogOpen, setShapesDialogOpen] = useState(false);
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

  const coordinates = pickMapAxisFields(state.xAxisFields, state.yAxisFields, virtualColumns);
  const isPointMap = !!coordinates;
  const lonColumn = coordinates?.lonField.columnName;
  const latColumn = coordinates?.latField.columnName;
  const regionField = state.regionField;
  const removeRegionField = () => {
    recordUndoPoint();
    dispatch({ type: 'REMOVE_REGION_FIELD' });
  };
  const removeRegionFillField = () => {
    recordUndoPoint();
    dispatch({ type: 'REMOVE_REGION_FILL_FIELD' });
  };
  const updateRegionFillStyle = (payload: RegionFillStyle) => {
    recordUndoPoint();
    dispatch({ type: 'UPDATE_REGION_FILL_STYLE', payload });
  };

  const activeShapeSet = shapeSets.find((set) => set.id === params.shapeSetId) ?? shapeSets[0] ?? null;
  const selectShapeSet = (set: ShapeSet) =>
    dispatch({ type: 'UPDATE_MAP_PARAMS', payload: { regionLevel: 'custom', shapeSetId: set.id } });
  const chooseLevel = (level: string) => {
    if (level !== 'custom') return dispatch({ type: 'UPDATE_MAP_PARAMS', payload: { regionLevel: level as any } });
    return activeShapeSet ? selectShapeSet(activeShapeSet) : setShapesDialogOpen(true);
  };
  const removeActiveShapeSet = () => {
    if (!activeShapeSet) return;
    removeShapeSet(activeShapeSet.id);
    const next = listShapeSets()[0];
    if (next) selectShapeSet(next);
    else dispatch({ type: 'UPDATE_MAP_PARAMS', payload: { regionLevel: 'auto', shapeSetId: null } });
  };
  // The dialog checks the shapes against the region column's values. On a
  // points map the main query does not hold that column (the region layer
  // queries it), so they come from that layer's query reduced to the region
  // field, with the sheet's filters, while the dialog is open.
  const filterConfigurations = useMemo(
    () => buildEffectiveFilterConfigurations({
      localConfigurations: state.appliedFilterConfigurations ?? {},
      sessionConfigurations: sessionAppliedFilterConfigurations ?? {},
      disabledFilterIds: state.disabledFilterIds,
    }),
    [state.appliedFilterConfigurations, sessionAppliedFilterConfigurations, state.disabledFilterIds],
  );
  const regionValuesLayer = useMemo<MapRegionLayerSpec | undefined>(
    () => (shapesDialogOpen && lonColumn && latColumn && regionField
      ? { coordinateColumns: [lonColumn, latColumn], regionField, colorField: null, xFacetFields: [], yFacetFields: [] }
      : undefined),
    [shapesDialogOpen, lonColumn, latColumn, regionField],
  );
  const regionValueRows = useMapRegionLayer({
    layer: regionValuesLayer,
    selectedTable: selectedTable ?? null,
    selectedDatabase: selectedDatabase ?? null,
    filterConfigurations,
    virtualTable: virtualTable ?? null,
    virtualColumns: virtualColumns ?? [],
  });
  const regionRows = isPointMap
    ? (regionValueRows?.status === 'ready' ? regionValueRows.rows : [])
    : state.queryResult?.rows ?? [];
  const regionValues = regionField ? distinctRegionValues(regionRows, getResultColumnName(regionField)) : [];

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      <RegionFieldControl field={regionField} onDrop={(field) => shelfActions.setField('region', field)} onRemove={removeRegionField} />
      {regionField && isPointMap && (
        <ColorFieldControl
          field={state.regionFillField}
          colorScheme={state.regionFillScheme}
          colorBias={state.regionFillBias}
          colorReversed={state.regionFillReversed}
          manualColor={state.manualRegionFill}
          onDrop={(field) => shelfActions.setField('regionFill', field)}
          onRemove={removeRegionFillField}
          onSchemeChange={(regionFillScheme) => updateRegionFillStyle({ regionFillScheme })}
          onColorChange={(manualRegionFill) => updateRegionFillStyle({ manualRegionFill })}
          onBiasChange={(regionFillBias) => updateRegionFillStyle({ regionFillBias })}
          onReverseChange={(regionFillReversed) => updateRegionFillStyle({ regionFillReversed })}
          zoneSource="REGION_FILL_ZONE"
          emptyMessage="Fill regions by"
        />
      )}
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
      {regionField && (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="caption" sx={{ minWidth: 72 }}>Regions</Typography>
            <ToggleButtonGroup
              size="small"
              exclusive
              value={params.regionLevel}
              onChange={(_, value) => value && chooseLevel(value)}
              sx={toggleSx}
            >
              <ToggleButton value="auto">Auto</ToggleButton>
              <ToggleButton value="countries">Countries</ToggleButton>
              <ToggleButton value="admin1">States</ToggleButton>
              <ToggleButton value="custom">Own</ToggleButton>
            </ToggleButtonGroup>
          </Box>
          {params.regionLevel === 'custom' && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="caption" sx={{ minWidth: 72 }}>Shapes</Typography>
              {shapeSets.length > 0 && (
                <TextField
                  select
                  size="small"
                  variant="standard"
                  value={activeShapeSet?.id ?? ''}
                  onChange={(e) => {
                    const set = shapeSets.find((candidate) => candidate.id === e.target.value);
                    if (set) selectShapeSet(set);
                  }}
                  InputProps={{ sx: { fontSize: '0.7rem' } }}
                  sx={{ minWidth: 96 }}
                >
                  {shapeSets.map((set) => (
                    <MenuItem key={set.id} value={set.id} sx={{ fontSize: '0.7rem' }}>{set.name}</MenuItem>
                  ))}
                </TextField>
              )}
              <Button size="small" sx={{ textTransform: 'none', fontSize: '0.7rem', minWidth: 0 }} onClick={() => setShapesDialogOpen(true)}>
                Load…
              </Button>
              {activeShapeSet && (
                <Button size="small" sx={{ textTransform: 'none', fontSize: '0.7rem', minWidth: 0 }} onClick={removeActiveShapeSet}>
                  Remove
                </Button>
              )}
            </Box>
          )}
          {shapesDialogOpen && (
            <Suspense fallback={null}>
              <ShapeSetDialog
                open
                onClose={() => setShapesDialogOpen(false)}
                values={regionValues}
                onLoaded={selectShapeSet}
              />
            </Suspense>
          )}
          <Typography variant="caption" color="text.secondary">
            {getFieldDisplayName(regionField)} values name the regions (names or ISO codes);
            {params.regionLevel === 'auto'
              ? ' countries, or states and provinces when more of them match.'
              : params.regionLevel === 'countries'
                ? ' matched as countries.'
                : params.regionLevel === 'custom'
                  ? ' matched to the codes or names of your shapes.'
                  : ' matched as states and provinces.'}
          </Typography>
        </>
      )}
      {(isPointMap || !regionField) && (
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
