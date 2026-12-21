// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Box, IconButton, Popover, Switch, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import { PropertyDropZone } from '../Properties/PropertyDropZone';
import { Field } from '../../../types';
import FieldChip from '../FieldChip';
import { parseDragData } from './overrideUtils';
import { CommitSlider, InlineColorPicker } from './OverlaysSection';
import { resolveSingleEncodingDropField } from '../../../utils/singleEncodingZone';
import type { EventLayerMode, EventLayerParams } from '../../../observable-plot-generator/layers/types';
import { T } from '../../../theme/tokens';

interface EventFieldControlProps {
  field: Field | null;
  params: EventLayerParams;
  onDrop: (field: Field) => void;
  onRemove: (fieldIds: string[]) => void;
  onParamsChange: (params: Partial<EventLayerParams>) => void;
}

const settingRow = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 } as const;

/**
 * The Events shelf (line and scatter charts): a discrete field whose values
 * are drawn at their position on the continuous axis, as lines or as bands
 * from each event to the next. The button opens the layer's settings.
 */
const EventFieldControl: React.FC<EventFieldControlProps> = ({ field, params, onDrop, onRemove, onParamsChange }) => {
  const [anchorEl, setAnchorEl] = React.useState<HTMLElement | null>(null);
  const lines = params.mode === 'lines';

  const handleDrop = (e: React.DragEvent) => {
    const { field: droppedField, source } = parseDragData(e);
    if (!droppedField) return;
    const fieldToSet = resolveSingleEncodingDropField({
      field: droppedField,
      source,
      zoneSource: 'EVENT_ZONE',
      requiredFlavour: 'discrete',
    });
    if (!fieldToSet) {
      console.warn('Events field must be discrete (e.g. a phase name). Continuous fields are not supported.');
      return;
    }
    onDrop(fieldToSet);
  };

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', alignItems: 'center', gap: 0.5 }}>
      <Tooltip title="Event settings" placement="top" arrow enterDelay={500} leaveDelay={100}>
        <IconButton
          size="small"
          aria-label="event settings"
          onClick={(event) => setAnchorEl(event.currentTarget)}
          sx={{ width: 28, height: 28, color: 'text.secondary' }}
        >
          <FlagOutlinedIcon fontSize="small" />
        </IconButton>
      </Tooltip>

      <Popover
        open={Boolean(anchorEl)}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        PaperProps={{ sx: { p: 1, width: 240, display: 'flex', flexDirection: 'column', gap: 0.5 } }}
      >
        <Typography variant="caption" sx={{ fontWeight: 600, color: T.textMuted }}>
          Events
        </Typography>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={params.mode}
          onChange={(_, mode: EventLayerMode | null) => { if (mode) onParamsChange({ mode }); }}
          sx={{ '& .MuiToggleButton-root': { py: 0.1, px: 0.75, fontSize: 11, textTransform: 'none', flex: 1 } }}
        >
          <ToggleButton value="lines">Lines</ToggleButton>
          <ToggleButton value="bands">Bands (to next)</ToggleButton>
        </ToggleButtonGroup>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          {lines && (
            <>
              <Typography variant="caption" sx={{ minWidth: 18 }}>Px</Typography>
              <CommitSlider
                size="small"
                min={0.5}
                max={4}
                step={0.5}
                value={params.strokeWidth}
                onCommit={(strokeWidth) => onParamsChange({ strokeWidth })}
                valueLabelDisplay="auto"
                sx={{ flex: 1, minWidth: 60 }}
              />
            </>
          )}
          {!lines && <Typography variant="caption" sx={{ flex: 1 }}>Color</Typography>}
          <InlineColorPicker value={params.color} onChange={(color) => onParamsChange({ color })} />
        </Box>
        {lines && (
          <Box sx={settingRow}>
            <Typography variant="caption">Dashed</Typography>
            <Switch size="small" checked={params.dashed} onChange={(_, dashed) => onParamsChange({ dashed })} />
          </Box>
        )}
        <Box sx={settingRow}>
          <Typography variant="caption">Labels</Typography>
          <Switch size="small" checked={params.showLabels} onChange={(_, showLabels) => onParamsChange({ showLabels })} />
        </Box>
      </Popover>

      <Box sx={{ minWidth: 0 }}>
        <PropertyDropZone
          hasContent={field !== null}
          emptyMessage="Events (discrete only)"
          variant="plain"
          onDrop={handleDrop}
        >
          {field && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0, width: '100%' }}>
              <FieldChip
                field={field}
                source="EVENT_ZONE"
                onRemoveFromZone={(fieldIds) => onRemove(fieldIds)}
                onUpdate={(updatedField: Field | Field[]) => {
                  const nextField = Array.isArray(updatedField) ? updatedField[0] : updatedField;
                  onDrop(nextField);
                }}
              />
            </Box>
          )}
        </PropertyDropZone>
      </Box>
    </Box>
  );
};

export default EventFieldControl;
