// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useState } from 'react';
import { Box, IconButton, Popover, Slider, SvgIcon, SvgIconProps, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import { DEFAULT_AREA_FILL_OPACITY, MAX_AREA_FILL_OPACITY, MIN_AREA_FILL_OPACITY } from '../../../config/chartLayoutConfig';
import { T } from '../../../theme/tokens';
import { LineVariant } from '../../../types';

interface LineFillControlProps {
  variant: LineVariant;
  opacity: number | undefined;
  onVariantChange: (variant: LineVariant) => void;
  onOpacityChange: (opacity: number) => void;
}

const FillIcon: React.FC<SvgIconProps> = (props) => (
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

const percent = (opacity: number) => `${Math.round(opacity * 100)}%`;
const OPACITY_MARKS = [MIN_AREA_FILL_OPACITY, DEFAULT_AREA_FILL_OPACITY, MAX_AREA_FILL_OPACITY]
  .map((value) => ({ value, label: percent(value) }));

/** Fill of a line chart: on or off with its opacity. An area is always filled, so it has only the opacity. */
const LineFillControl: React.FC<LineFillControlProps> = ({ variant, opacity, onVariantChange, onOpacityChange }) => {
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const popoverOpen = Boolean(anchorEl);
  const currentOpacity = opacity !== undefined && Number.isFinite(opacity) ? opacity : DEFAULT_AREA_FILL_OPACITY;
  const filled = variant !== 'line';

  return (
    <>
      <Tooltip title={filled ? `Fill opacity: ${percent(currentOpacity)}` : 'Fill'} placement="top" arrow enterDelay={500} leaveDelay={100}>
        <IconButton
          size="small"
          aria-label="Fill"
          aria-haspopup="dialog"
          aria-expanded={popoverOpen}
          onClick={(event) => setAnchorEl(event.currentTarget)}
          sx={{ width: 28, height: 28, color: variant === 'filled' ? 'primary.main' : 'text.secondary' }}
        >
          <FillIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Tooltip>
      <Popover
        open={popoverOpen}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        PaperProps={{ sx: { p: 1, width: 260 } }}
      >
        {variant !== 'stackedArea' && (
          <>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={variant}
              onChange={(_e, next: LineVariant | null) => {
                if (next) onVariantChange(next);
              }}
              fullWidth
            >
              <ToggleButton value="line" sx={{ flex: 1, textTransform: 'none', fontSize: '0.7rem', py: 0.25 }}>
                Off
              </ToggleButton>
              <ToggleButton value="filled" sx={{ flex: 1, textTransform: 'none', fontSize: '0.7rem', py: 0.25 }}>
                Filled
              </ToggleButton>
            </ToggleButtonGroup>
            <Typography variant="caption" sx={{ display: 'block', mt: 0.5, color: T.textMuted, fontSize: '0.65rem', lineHeight: 1.3 }}>
              {filled ? 'Each line is filled down to zero. The fills overlap.' : 'Lines without a fill.'}
            </Typography>
          </>
        )}
        {filled && (
          <Box sx={{ px: 1.5, mt: variant === 'stackedArea' ? 0 : 1 }}>
            <Typography variant="body2" sx={{ mb: 0.25, mx: -1.5 }}>
              Fill opacity: {percent(currentOpacity)}
            </Typography>
            <Slider
              size="small"
              aria-label="Fill opacity"
              value={currentOpacity}
              min={MIN_AREA_FILL_OPACITY}
              max={MAX_AREA_FILL_OPACITY}
              step={0.05}
              onChange={(_, nextValue) => onOpacityChange(nextValue as number)}
              marks={OPACITY_MARKS}
            />
          </Box>
        )}
      </Popover>
    </>
  );
};

export default LineFillControl;
