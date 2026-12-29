// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useState, useEffect } from 'react';
import { Box, IconButton, Slider, Tooltip, Typography, FormControl } from '@mui/material';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import { Field } from '../../../types';
import { T } from '../../../theme/tokens';

/** The sizes with the smaller one first, as the slider shows them. */
const ascending = ([a, b]: [number, number]): [number, number] => (a <= b ? [a, b] : [b, a]);

interface SizeRangeControlProps {
  sizeField: Field | null;
  /** The sizes of the smallest and of the largest value. Larger first: the sizes are reversed. */
  sizeRange: [number, number];
  manualSize: number;
  onSizeRangeChange: (range: [number, number]) => void;
  onManualSizeChange: (size: number) => void;
  /** 
   * When true, always show single slider for thickness control regardless of sizeField.
   * Used for tick-strip and gantt charts where sizeField doesn't map to visual size.
   */
  forceSingleSlider?: boolean;
}

const SizeRangeControl: React.FC<SizeRangeControlProps> = ({
  sizeField,
  sizeRange,
  manualSize,
  onSizeRangeChange,
  onManualSizeChange,
  forceSingleSlider = false,
}) => {
  // Local state for visual feedback during dragging
  const [localSizeRange, setLocalSizeRange] = useState<[number, number]>(ascending(sizeRange));
  const reversed = sizeRange[0] > sizeRange[1];
  /** `range` (smaller size first) in the direction the sheet has. */
  const directed = ([small, large]: [number, number], reverse: boolean): [number, number] =>
    (reverse ? [large, small] : [small, large]);
  const [localManualSize, setLocalManualSize] = useState<number>(manualSize);

  // Sync local state with props when they change externally
  useEffect(() => {
    setLocalSizeRange(ascending(sizeRange));
  }, [sizeRange]);

  useEffect(() => {
    setLocalManualSize(manualSize);
  }, [manualSize]);

  const handleSizeRangeChange = (event: Event | React.SyntheticEvent, newValue: number | number[]) => {
    if (Array.isArray(newValue) && newValue.length === 2) {
      setLocalSizeRange([newValue[0], newValue[1]]);
    }
  };

  const handleSizeRangeCommitted = (event: Event | React.SyntheticEvent, newValue: number | number[]) => {
    if (Array.isArray(newValue) && newValue.length === 2) {
      onSizeRangeChange(directed([newValue[0], newValue[1]], reversed));
    }
  };

  const handleManualSizeChange = (event: Event | React.SyntheticEvent, newValue: number | number[]) => {
    if (typeof newValue === 'number') {
      setLocalManualSize(newValue);
    }
  };

  const handleManualSizeCommitted = (event: Event | React.SyntheticEvent, newValue: number | number[]) => {
    if (typeof newValue === 'number') {
      onManualSizeChange(newValue);
    }
  };

  return (
    <Box sx={{ 
      marginTop: '4px',
      padding: '4px 8px',
      borderRadius: '4px',
      backgroundColor: T.surfaceSubtle
    }}>
      {sizeField && !forceSingleSlider ? (
        <FormControl fullWidth>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography variant="body2" sx={{ 
              fontSize: '0.7rem',
              fontWeight: 500,
              marginBottom: '2px',
              color: T.textControlLabel
            }}>
              Range: {localSizeRange[0]} - {localSizeRange[1]}
            </Typography>
            <Tooltip title={reversed ? 'Reversed: larger values are drawn smaller' : 'Reverse sizes'}>
              <IconButton
                size="small"
                onClick={() => onSizeRangeChange(directed(localSizeRange, !reversed))}
                aria-label="Reverse sizes"
                aria-pressed={reversed}
                sx={{
                  color: reversed ? 'primary.main' : T.textPlaceholder,
                  '&:hover': { backgroundColor: T.accentTintSelected },
                }}
              >
                <SwapHorizIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Box>
          <Slider
            value={localSizeRange}
            onChange={handleSizeRangeChange}
            onChangeCommitted={handleSizeRangeCommitted}
            valueLabelDisplay="auto"
            min={1}
            max={50}
            size="small"
            sx={{ marginTop: '2px', marginBottom: '2px' }}
          />
        </FormControl>
      ) : (
        <FormControl fullWidth>
          <Typography variant="body2" sx={{ 
            fontSize: '0.7rem',
            fontWeight: 500,
            marginBottom: '2px',
            color: T.textControlLabel
          }}>
            Thickness
          </Typography>
          <Slider
            value={localManualSize}
            onChange={handleManualSizeChange}
            onChangeCommitted={handleManualSizeCommitted}
            valueLabelDisplay="auto"
            min={1}
            max={50}
            size="small"
            sx={{ marginTop: '2px', marginBottom: '2px' }}
          />
        </FormControl>
      )}
    </Box>
  );
};

export default SizeRangeControl;
