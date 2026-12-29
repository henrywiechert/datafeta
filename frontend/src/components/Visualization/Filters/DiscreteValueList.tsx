// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useCallback, useMemo } from 'react';
import { Box, CircularProgress, Typography } from '@mui/material';
import { DiscreteFilterMetadata } from '../../../types';
import {
  displayFilterValue,
  filterValueKey,
  sortFilterValues,
  toggleFilterValue,
} from '../../../utils/filterValueKey';
import { CheckboxItem } from './DiscreteFilterControl';
import styles from './DiscreteFilterControl.module.css';

interface DiscreteValueListProps {
  metadata: DiscreteFilterMetadata;
  selectedValues: any[];
  /** Text shown for a value. */
  formatValue?: (value: unknown) => string;
  onChange: (selectedValues: any[]) => void;
}

/**
 * A discrete filter as a plain multi-select list: one checkbox per value and
 * nothing else. Used where a filter is shown next to the chart; search, pattern
 * mode and the other list options stay in the Filters panel
 * (DiscreteFilterControl).
 */
const DiscreteValueList: React.FC<DiscreteValueListProps> = ({
  metadata,
  selectedValues,
  formatValue = displayFilterValue,
  onChange,
}) => {
  const values = useMemo(() => sortFilterValues(metadata.availableValues), [metadata.availableValues]);
  const selectedKeys = useMemo(() => new Set(selectedValues.map(filterValueKey)), [selectedValues]);

  const handleToggle = useCallback((value: any) => {
    onChange(toggleFilterValue(selectedValues, value));
  }, [selectedValues, onChange]);

  if (values.length === 0) {
    return (
      <Box className={styles.container}>
        {metadata.loading ? (
          <>
            <CircularProgress size={20} />
            <Typography variant="caption" sx={{ ml: 1 }}>
              Loading values...
            </Typography>
          </>
        ) : metadata.error ? (
          <Typography variant="caption" color="error">
            Error: {metadata.error}
          </Typography>
        ) : (
          <Typography variant="caption" color="textSecondary">
            No values available
          </Typography>
        )}
      </Box>
    );
  }

  return (
    <Box className={styles.container}>
      <Box className={styles.checkboxList}>
        {values.map((value) => {
          const key = filterValueKey(value);
          return (
            <CheckboxItem
              key={key}
              value={value}
              valueStr={formatValue(value)}
              isChecked={selectedKeys.has(key)}
              onToggle={handleToggle}
            />
          );
        })}
      </Box>
      {metadata.isPartial && (
        <Typography variant="caption" color="textSecondary" sx={{ mt: 0.5 }}>
          Too many values to list them all. Use the Filters panel to search.
        </Typography>
      )}
    </Box>
  );
};

export default DiscreteValueList;
