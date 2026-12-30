// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useMemo, useState } from 'react';
import {
  Box,
  Divider,
  IconButton,
  MenuItem,
  Popover,
  Slider,
  Tooltip,
  Typography,
} from '@mui/material';
import GridViewIcon from '@mui/icons-material/GridView';
import CheckIcon from '@mui/icons-material/Check';
import { PropertyDropZone } from '../Properties/PropertyDropZone';
import { Field } from '../../../types';
import FieldChip from '../FieldChip';
import { parseDragData } from './overrideUtils';
import {
  DEFAULT_MANUAL_COLOR, categoricalSchemes, divergingSchemes, getSchemeById, sequentialSchemes,
} from '../../../config/colorSchemes';
import { backgroundSchemeIdFor } from '../../../observable-plot-generator/utils/facetBackgroundUtils';
import { resolveSingleEncodingDropField } from '../../../utils/singleEncodingZone';
import { T } from '../../../theme/tokens';

interface BackgroundFieldControlProps {
  field: Field | null;
  colorScheme: string;
  opacity: number;
  /**
   * The sheet renders as a table: the field fills its cells and may be a
   * measure, drawn as a gradient. A facet pane has no single value of a measure.
   */
  tableCells?: boolean;
  onDrop: (field: Field) => void;
  onRemove: (fieldIds: string[]) => void;
  onSchemeChange: (schemeId: string) => void;
  onOpacityChange: (opacity: number) => void;
}

/** A discrete field anywhere; in a table also a measure. */
function fitsBackground(field: Field, tableCells: boolean): boolean {
  return field.flavour === 'discrete' || (tableCells && field.type === 'measure');
}

const BackgroundFieldControl: React.FC<BackgroundFieldControlProps> = ({
  field,
  colorScheme: storedScheme,
  opacity,
  tableCells = false,
  onDrop,
  onRemove,
  onSchemeChange,
  onOpacityChange,
}) => {
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const open = Boolean(anchorEl);

  const handleOpen = (event: React.MouseEvent<HTMLElement>) => {
    setAnchorEl(event.currentTarget);
  };

  const handleClose = () => {
    setAnchorEl(null);
  };

  const handleDrop = (e: React.DragEvent) => {
    const { field: droppedField, source } = parseDragData(e);
    if (droppedField) {
      const fieldToSet = resolveSingleEncodingDropField({
        field: droppedField,
        source,
        zoneSource: 'BACKGROUND_ZONE',
      });
      if (!fieldToSet || !fitsBackground(fieldToSet, tableCells)) {
        console.warn('Background field must be discrete, or a measure in a table.');
        return;
      }
      onDrop(fieldToSet);
    }
  };

  // A measure is drawn with a gradient, a discrete field with a list of colours.
  const continuous = field?.flavour === 'continuous';
  const colorScheme = backgroundSchemeIdFor(field, storedScheme);
  const schemes = continuous ? [...sequentialSchemes, ...divergingSchemes] : categoricalSchemes;

  // Get the first color from the current scheme for the icon preview
  const iconColor = useMemo(() => {
    const scheme = getSchemeById(colorScheme);
    // The first colour of a gradient is its palest.
    return scheme?.colors[continuous ? scheme.colors.length - 1 : 0] || DEFAULT_MANUAL_COLOR;
  }, [colorScheme, continuous]);
  // A measure left on the shelf of a sheet that is no longer a table.
  const inactive = field !== null && !fitsBackground(field, tableCells);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: 'auto minmax(0, 1fr)',
          alignItems: 'center',
          gap: 0.5,
        }}
      >
        <Tooltip
          title={tableCells ? 'Cell background settings' : 'Facet background settings'}
          enterDelay={500}
          leaveDelay={100}
        >
          <IconButton
            size="small"
            onClick={handleOpen}
            sx={{
              width: 28,
              height: 28,
              color: 'primary.main',
              '&:hover': { backgroundColor: T.accentTintHover },
            }}
          >
            <GridViewIcon fontSize="small" sx={{ color: field ? iconColor : 'primary.main' }} />
          </IconButton>
        </Tooltip>

        <Popover
          open={open}
          anchorEl={anchorEl}
          onClose={handleClose}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          PaperProps={{
            sx: {
              p: 0.5,
              width: 280,
              maxWidth: 'calc(100vw - 16px)',
              borderRadius: 1,
            },
          }}
        >
          {/* The schemes that fit the field: categorical, or gradients for a measure */}
          <Box>
            <Box sx={{ px: 1, py: 0.5, backgroundColor: T.surfaceSunken }}>
              <Typography
                variant="caption"
                sx={{
                  fontWeight: 600,
                  color: T.textMuted,
                  textTransform: 'uppercase',
                  fontSize: '10px',
                  letterSpacing: '0.5px',
                }}
              >
                Color Scheme
              </Typography>
            </Box>
            {schemes.map((scheme) => (
              <MenuItem
                key={scheme.id}
                onClick={() => onSchemeChange(scheme.id)}
                selected={scheme.id === colorScheme}
                sx={{
                  py: 0.5,
                  px: 1,
                  '&.Mui-selected': {
                    backgroundColor: T.accentTintSelected,
                  },
                }}
              >
                <Box sx={{ width: '100%' }}>
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', fontSize: 12, fontWeight: 500, color: T.textInk }}>
                      {scheme.name}
                      {scheme.id === colorScheme && (
                        <CheckIcon fontSize="small" sx={{ ml: 0.5, color: 'primary.main' }} />
                      )}
                    </Box>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '2px' }}>
                      {scheme.colors.map((color, idx) => (
                        <Box
                          key={idx}
                          sx={{
                            width: 16,
                            height: 10,
                            borderRadius: 2,
                            backgroundColor: color,
                            border: `1px solid ${T.borderSwatch}`,
                            // Show with current opacity to preview the pastel effect
                            opacity: opacity,
                          }}
                        />
                      ))}
                    </Box>
                  </Box>
                </Box>
              </MenuItem>
            ))}
          </Box>

          {/* Opacity slider */}
          <Divider sx={{ my: 0.5 }} />
          <Box sx={{ px: 1, py: 0.5 }}>
            <Typography
              variant="caption"
              sx={{
                fontWeight: 600,
                color: T.textMuted,
                display: 'block',
                mb: 0.5,
              }}
            >
              Opacity: {Math.round(opacity * 100)}%
            </Typography>
            <Slider
              value={opacity}
              onChange={(_, value) => onOpacityChange(value as number)}
              min={0.05}
              max={tableCells ? 1 : Math.max(0.35, opacity)}
              step={0.01}
              size="small"
              sx={{
                mx: 0.5,
                width: 'calc(100% - 8px)',
                '& .MuiSlider-thumb': {
                  width: 14,
                  height: 14,
                },
              }}
            />
            <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: T.textFaint }}>
              <span>Very light</span>
              <span>Stronger</span>
            </Box>
          </Box>
        </Popover>

        <Box sx={{ minWidth: 0 }}>
          <PropertyDropZone
            hasContent={field !== null}
            emptyMessage={tableCells ? 'Background' : 'Background (discrete only)'}
            variant="plain"
            onDrop={handleDrop}
          >
            {field && (
              <Box
                title={inactive ? 'A measure fills the cells of a table only' : undefined}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 0.5,
                  minWidth: 0,
                  width: '100%',
                  opacity: inactive ? 0.45 : 1,
                }}
              >
                <FieldChip
                  field={field}
                  source="BACKGROUND_ZONE"
                  onUpdate={(updated) => {
                    const f = Array.isArray(updated) ? updated[0] : updated;
                    // Re-validate on update. A measure that is already there keeps its menu.
                    if (!fitsBackground(f, tableCells || inactive)) {
                      console.warn('Background field must be discrete, or a measure in a table.');
                      return;
                    }
                    onDrop(f);
                  }}
                  onRemoveFromZone={(fieldIds) => onRemove(fieldIds)}
                />
              </Box>
            )}
          </PropertyDropZone>
        </Box>
      </Box>
    </Box>
  );
};

export default BackgroundFieldControl;
