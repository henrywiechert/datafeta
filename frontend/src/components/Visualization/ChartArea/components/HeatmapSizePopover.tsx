// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Box, Button, Popover, Typography } from '@mui/material';
import { HeatmapSizeToolbarState } from '../../ChartGrid/hooks/useHeatmapSizeToolbar';

interface HeatmapSizePopoverProps {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  toolbarState: HeatmapSizeToolbarState;
}

const controlButtonSx = {
  minWidth: 30,
  px: 0.75,
  py: 0.25,
  lineHeight: 1,
};

const sizeValueSx = {
  minWidth: 48,
  textAlign: 'center',
  fontFamily: 'monospace',
  fontSize: '0.75rem',
  color: 'text.primary',
};

function SizeGroup({
  label,
  value,
  disabled,
  onDecrease,
  onIncrease,
}: {
  label: string;
  value: number | null;
  disabled: boolean;
  onDecrease: () => void;
  onIncrease: () => void;
}) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary', minWidth: 12 }}>
        {label}
      </Typography>
      <Button
        size="small"
        variant="outlined"
        sx={controlButtonSx}
        disabled={disabled}
        onClick={onDecrease}
        aria-label={`Decrease ${label === 'W' ? 'width' : 'height'}`}
      >
        -
      </Button>
      <Typography component="span" sx={sizeValueSx}>
        {value === null ? '--' : `${value}px`}
      </Typography>
      <Button
        size="small"
        variant="outlined"
        sx={controlButtonSx}
        disabled={disabled}
        onClick={onIncrease}
        aria-label={`Increase ${label === 'W' ? 'width' : 'height'}`}
      >
        +
      </Button>
    </Box>
  );
}

const HeatmapSizePopover: React.FC<HeatmapSizePopoverProps> = ({ anchorEl, onClose, toolbarState }) => {
  const disabled = !toolbarState.canResize;

  return (
    <Popover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      transformOrigin={{ vertical: 'top', horizontal: 'left' }}
      PaperProps={{ sx: { p: 1 } }}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, px: 0.5 }}>
        <Typography variant="body2" sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>
          Heatmap cell size
        </Typography>
        <SizeGroup
          label="W"
          value={toolbarState.currentColumnWidth}
          disabled={disabled}
          onDecrease={toolbarState.decreaseColumnWidth}
          onIncrease={toolbarState.increaseColumnWidth}
        />
        <SizeGroup
          label="H"
          value={toolbarState.currentRowHeight}
          disabled={disabled}
          onDecrease={toolbarState.decreaseRowHeight}
          onIncrease={toolbarState.increaseRowHeight}
        />
        <Button
          size="small"
          variant="outlined"
          disabled={!toolbarState.hasOverrides}
          onClick={toolbarState.fitToView}
        >
          Fit to view
        </Button>
      </Box>
    </Popover>
  );
};

export default HeatmapSizePopover;
