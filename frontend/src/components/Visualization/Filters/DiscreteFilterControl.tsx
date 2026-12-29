// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { 
  Button, 
  Box, 
  TextField,
  CircularProgress,
  Typography,
  Alert,
  FormControlLabel,
  Switch,
  Tooltip,
} from '@mui/material';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import {
  DiscreteFilterMatchMode,
  DiscreteFilterMetadata,
  DiscretePatternOperator,
  DiscreteSelectionMode,
  DiscreteValueListMode,
} from '../../../types';
import {
  displayFilterValue,
  filterValueKey,
  normalizeFilterValueForSelection,
  sortFilterValues,
  toggleFilterValue,
} from '../../../utils/filterValueKey';
import styles from './DiscreteFilterControl.module.css';
import type { FilterValueListFetchOptions } from '../../../hooks/useFilterMetadata';

const LOADING_OVERLAY_DELAY_MS = 400;

interface DiscreteFilterControlProps {
  metadata: DiscreteFilterMetadata;
  selectedValues: any[];
  /** Text shown for a value. */
  formatValue?: (value: unknown) => string;
  matchMode?: DiscreteFilterMatchMode;
  pattern?: string;
  patternOperator?: DiscretePatternOperator;
  isInversePattern?: boolean;
  valueListMode?: DiscreteValueListMode;
  /** What the ticked values mean; `selectedValues` holds the ticked values in either mode. */
  selectionMode?: DiscreteSelectionMode;
  onChange: (selectedValues: any[]) => void;
  /** Without it, there is no pattern mode. */
  onPatternChange?: (config: {
    matchMode: DiscreteFilterMatchMode;
    pattern: string;
    patternOperator: DiscretePatternOperator;
    isInversePattern: boolean;
  }) => void;
  onValueListModeChange?: (mode: DiscreteValueListMode) => void;
  onSelectionModeChange?: (mode: DiscreteSelectionMode) => void;
  onRefetchValues: (
    regexPattern?: string,
    options?: FilterValueListFetchOptions,
  ) => Promise<void>;
}

// Memoized checkbox item to prevent unnecessary re-renders
// Each checkbox only re-renders when its own checked state changes
interface CheckboxItemProps {
  value: any;
  valueStr: string;
  isChecked: boolean;
  onToggle: (value: any) => void;
}

export const CheckboxItem = React.memo<CheckboxItemProps>(({ value, valueStr, isChecked, onToggle }) => {
  const handleChange = useCallback(() => {
    onToggle(value);
  }, [value, onToggle]);

  return (
    <label className={styles.checkboxItem}>
      <input
        type="checkbox"
        checked={isChecked}
        onChange={handleChange}
        className={styles.nativeCheckbox}
      />
      <span className={styles.checkboxLabel}>{valueStr}</span>
    </label>
  );
});

const DiscreteFilterControl: React.FC<DiscreteFilterControlProps> = ({
  metadata,
  selectedValues,
  formatValue = displayFilterValue,
  matchMode = 'selection',
  pattern = '',
  patternOperator = 'like',
  isInversePattern = false,
  valueListMode = 'all',
  selectionMode = 'include',
  onChange,
  onPatternChange,
  onValueListModeChange,
  onSelectionModeChange,
  onRefetchValues,
}) => {
  const [listFilterTerm, setListFilterTerm] = useState('');
  const [queryRegex, setQueryRegex] = useState(metadata.appliedRegexQuery || '');
  const [useRegex, setUseRegex] = useState(false);
  const [regexError, setRegexError] = useState<string | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [showDelayedLoading, setShowDelayedLoading] = useState(false);
  const isPatternMode = matchMode === 'pattern';
  const isExcludeMode = selectionMode === 'exclude';
  const hasCachedValues = metadata.availableValues.length > 0;

  // Keep the list visible during All/Relevant refetch; only show overlay if slow.
  useEffect(() => {
    if (!metadata.loading || !hasCachedValues) {
      setShowDelayedLoading(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowDelayedLoading(true);
    }, LOADING_OVERLAY_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [metadata.loading, hasCachedValues]);

  // ---- Selection matching ----
  // After loading a saved config, selectedValues may be numbers while availableValues
  // come back as strings (or vice versa), depending on backend/driver. Strict equality
  // would fail and nothing would appear checked even though the filter is active.
  // Datetime values may also differ in separator ('T' vs space) between API and chart domain.
  const selectionPrefersNumber = useMemo(
    () => selectedValues.some((v) => typeof v === 'number'),
    [selectedValues]
  );

  const normalizeValueForSelection = useCallback(
    (v: any) => normalizeFilterValueForSelection(v, selectionPrefersNumber),
    [selectionPrefersNumber],
  );

  // O(1) lookup by canonical key (stringified)
  const selectedKeysSet = useMemo(
    () => new Set(selectedValues.map(filterValueKey)),
    [selectedValues]
  );

  // Partition into selected and unselected values
  const { pinnedValues, unpinnedValues } = useMemo(() => {
    const selected: any[] = [];
    const unselected: any[] = [];
    for (const value of metadata.availableValues) {
      if (selectedKeysSet.has(filterValueKey(value))) {
        selected.push(value);
      } else {
        unselected.push(value);
      }
    }

    const term = listFilterTerm.trim();
    const hasSearch = term.length > 0;
    setRegexError(null);
    const matchesSearch = (value: any) => {
      const displayValue = formatValue(value);
      if (!hasSearch) return true;
      if (useRegex) {
        try {
          const re = new RegExp(term);
          return re.test(displayValue);
        } catch (e: any) {
          setRegexError(e?.message || 'Invalid regex');
          return true;
        }
      }

      return displayValue.toLowerCase().includes(term.toLowerCase());
    };

    const filteredSelected = hasSearch ? selected.filter(matchesSearch) : selected;
    const filteredUnselected = unselected.filter(matchesSearch);

    return {
      pinnedValues: sortFilterValues(filteredSelected),
      unpinnedValues: sortFilterValues(filteredUnselected),
    };
  }, [metadata.availableValues, selectedKeysSet, listFilterTerm, useRegex, formatValue]);

  // The pinned list has its own max-height and scrolls, so it starts expanded: a collapsed
  // group hides most of the filter's values. Grouping only makes sense when both groups
  // have rows, and a search result is short enough to always show in full.
  const showPinnedGroup = pinnedValues.length > 0 && unpinnedValues.length > 0;
  const [pinnedCollapsedChoice, setPinnedCollapsedChoice] = useState<boolean | null>(null);
  const pinnedCollapsed = showPinnedGroup
    && !listFilterTerm.trim()
    && (pinnedCollapsedChoice ?? false);

  // Combined list for master select/deselect (Excel-style header checkbox)
  const allVisibleValues = useMemo(
    () => [...pinnedValues, ...unpinnedValues],
    [pinnedValues, unpinnedValues]
  );

  const visibleSelectionState = useMemo(() => {
    if (allVisibleValues.length === 0) {
      return { allSelected: false, someSelected: false };
    }
    let selectedCount = 0;
    for (const value of allVisibleValues) {
      if (selectedKeysSet.has(filterValueKey(value))) {
        selectedCount += 1;
      }
    }
    return {
      allSelected: selectedCount === allVisibleValues.length,
      someSelected: selectedCount > 0 && selectedCount < allVisibleValues.length,
    };
  }, [allVisibleValues, selectedKeysSet]);

  // Memoize the toggle handler to prevent unnecessary re-renders of child components
  const handleToggle = useCallback((value: any) => {
    onChange(toggleFilterValue(selectedValues, value));
  }, [selectedValues, onChange]);

  const handleToggleSelectAll = useCallback(() => {
    if (visibleSelectionState.allSelected) {
      const visibleKeySet = new Set(allVisibleValues.map(filterValueKey));
      onChange(selectedValues.filter((v) => !visibleKeySet.has(filterValueKey(v))));
      return;
    }
    onChange(allVisibleValues.map(normalizeValueForSelection));
  }, [
    visibleSelectionState.allSelected,
    allVisibleValues,
    selectedValues,
    onChange,
    normalizeValueForSelection,
  ]);

  const handleInvertSelection = useCallback(() => {
    const visibleKeySet = new Set(allVisibleValues.map(filterValueKey));
    const kept = selectedValues.filter((v) => !visibleKeySet.has(filterValueKey(v)));
    const newlySelected = allVisibleValues
      .filter((v) => !selectedKeysSet.has(filterValueKey(v)))
      .map(normalizeValueForSelection);
    onChange([...kept, ...newlySelected]);
  }, [allVisibleValues, selectedValues, selectedKeysSet, onChange, normalizeValueForSelection]);

  // Keyed by value, not index: selecting a value removes it from the main list, and
  // index keys would remount every row below it.
  const renderCheckboxItem = (value: any) => {
    const key = filterValueKey(value);
    return (
      <CheckboxItem
        key={key}
        value={value}
        valueStr={formatValue(value)}
        isChecked={selectedKeysSet.has(key)}
        onToggle={handleToggle}
      />
    );
  };

  const updatePatternConfig = useCallback((updates: Partial<{
    matchMode: DiscreteFilterMatchMode;
    pattern: string;
    patternOperator: DiscretePatternOperator;
    isInversePattern: boolean;
  }>) => {
    onPatternChange?.({
      matchMode,
      pattern,
      patternOperator,
      isInversePattern,
      ...updates,
    });
  }, [matchMode, pattern, patternOperator, isInversePattern, onPatternChange]);
  
  // Handle query regex update (backend filter) — rewrite selection from result.
  const handleQueryRegexUpdate = async () => {
    if (isUpdating) return;
    setIsUpdating(true);
    try {
      await onRefetchValues(queryRegex.trim() || undefined, {
        applySelectionFromResult: true,
      });
    } catch (error) {
      console.error('Error refetching values:', error);
    } finally {
      setIsUpdating(false);
    }
  };

  // Initial load only — keep existing values visible during All/Relevant refetch.
  if (metadata.loading && !hasCachedValues) {
    return (
      <Box className={styles.container}>
        <CircularProgress size={20} />
        <Typography variant="caption" sx={{ ml: 1 }}>
          Loading values...
        </Typography>
      </Box>
    );
  }

  if (metadata.error && !hasCachedValues) {
    return (
      <Box className={styles.container}>
        <Typography variant="caption" color="error">
          Error: {metadata.error}
        </Typography>
      </Box>
    );
  }

  // Don't return early for 0 values if we have Query Regex capability
  // (so user can refine their pattern)
  const hasNoValues = metadata.availableValues.length === 0;

  return (
    <Box className={styles.container}>
      {showDelayedLoading && (
        <Box className={styles.loadingOverlay} aria-live="polite">
          <CircularProgress size={16} />
          <Typography variant="caption">Updating values…</Typography>
        </Box>
      )}
      {/* A refresh failed but we still have a usable list — say so instead of blanking out */}
      {metadata.error && (
        <Alert severity="error" sx={{ mb: 1, fontSize: '12px', padding: '4px 8px' }}>
          Could not refresh values: {metadata.error}
        </Alert>
      )}
      {/* Warning message for partial results */}
      {metadata.isPartial && metadata.warningMessage && (
        <Alert severity="warning" sx={{ mb: 1, fontSize: '12px', padding: '4px 8px' }}>
          {metadata.warningMessage}
        </Alert>
      )}

      <Box className={styles.toggleRow}>
        {onPatternChange && (
          <Tooltip
            title="Filter by a SQL LIKE pattern instead of a value list. A pattern stays meaningful when the dataset changes."
            placement="top"
            enterDelay={400}
          >
            <span className={styles.toggleWrap}>
              <FormControlLabel
                className={styles.compactToggle}
                control={
                  <Switch
                    size="small"
                    checked={isPatternMode}
                    onChange={(e) =>
                      updatePatternConfig({ matchMode: e.target.checked ? 'pattern' : 'selection' })
                    }
                  />
                }
                label="Pattern mode"
              />
            </span>
          </Tooltip>
        )}

        {/* Only affects the checkbox list, which pattern mode hides. */}
        {onSelectionModeChange && !isPatternMode && (
          <Tooltip
            title="When on, the ticked values are removed and every other value is kept, including values that appear later. When off, only the ticked values are kept."
            placement="top"
            enterDelay={400}
          >
            <span className={styles.toggleWrap}>
              <FormControlLabel
                className={styles.compactToggle}
                control={
                  <Switch
                    size="small"
                    checked={isExcludeMode}
                    onChange={(e) =>
                      onSelectionModeChange(e.target.checked ? 'exclude' : 'include')
                    }
                  />
                }
                label="Exclude ticked"
              />
            </span>
          </Tooltip>
        )}

        {/* Only affects the checkbox list, which pattern mode hides. */}
        {onValueListModeChange && !isPatternMode && (
          <Tooltip
            title="When on, only list values still possible given other discrete filters. When off, show the full value list."
            placement="top"
            enterDelay={400}
          >
            <span className={styles.toggleWrap}>
              <FormControlLabel
                className={styles.compactToggle}
                control={
                  <Switch
                    size="small"
                    checked={valueListMode === 'relevant'}
                    onChange={(e) =>
                      onValueListModeChange(e.target.checked ? 'relevant' : 'all')
                    }
                  />
                }
                label="Respect other filters"
              />
            </span>
          </Tooltip>
        )}
      </Box>

      {isPatternMode && (
        <Box className={styles.patternPanel}>
          <Box className={styles.patternInputRow}>
            <TextField
              className={styles.patternField}
              size="small"
              variant="outlined"
              placeholder="SQL LIKE… e.g. %mid%"
              value={pattern}
              onChange={(e) => updatePatternConfig({ pattern: e.target.value })}
              fullWidth
              inputProps={{ 'aria-label': 'Pattern' }}
              title="SQL LIKE pattern applied as the filter. Examples: %mid%, prefix%, %suffix"
            />
            {metadata.isPartial && (
              <Button
                size="small"
                variant="text"
                onClick={() => onRefetchValues(pattern.trim() || undefined)}
                disabled={isUpdating}
                className={styles.patternPreviewBtn}
              >
                {isUpdating ? <CircularProgress size={12} /> : 'Preview'}
              </Button>
            )}
          </Box>
          <Box className={styles.patternToggleRow}>
            <Button
              size="small"
              variant={patternOperator === 'like' ? 'contained' : 'text'}
              onClick={() => updatePatternConfig({ patternOperator: 'like' })}
              className={styles.patternOptionBtn}
            >
              Case-sensitive
            </Button>
            <Button
              size="small"
              variant={patternOperator === 'ilike' ? 'contained' : 'text'}
              onClick={() => updatePatternConfig({ patternOperator: 'ilike' })}
              className={styles.patternOptionBtn}
            >
              Case-insensitive
            </Button>
          </Box>
          <FormControlLabel
            className={styles.inverseToggle}
            control={
              <Switch
                size="small"
                checked={isInversePattern}
                onChange={(e) => updatePatternConfig({ isInversePattern: e.target.checked })}
              />
            }
            label={isInversePattern ? 'Exclude matches' : 'Keep matches'}
          />
        </Box>
      )}
      
      {/* Pattern preview - backend LIKE to reload the checkbox sample (selection mode only) */}
      {!isPatternMode && (metadata.isPartial || metadata.appliedRegexQuery) && (
        <Box className={styles.previewBox}>
          <Box className={styles.previewRow}>
            <TextField
              className={styles.previewField}
              size="small"
              variant="outlined"
              placeholder="LIKE preview… e.g. %acme%"
              value={queryRegex}
              onChange={(e) => setQueryRegex(e.target.value)}
              fullWidth
              disabled={isUpdating}
              title="Load checkbox values matching a SQL LIKE pattern"
            />
            <Button
              size="small"
              variant="text"
              onClick={handleQueryRegexUpdate}
              disabled={isUpdating || !queryRegex.trim()}
              className={styles.previewUpdate}
            >
              {isUpdating ? <CircularProgress size={12} /> : 'Update'}
            </Button>
          </Box>
        </Box>
      )}
      
      {/* Show message if no values in selection mode */}
      {hasNoValues && !metadata.isPartial && !isPatternMode && (
        <Box className={styles.container}>
          <Typography variant="caption" color="textSecondary">
            No values available
          </Typography>
        </Box>
      )}
      
      {/* Only show filter controls if we have values */}
      {!isPatternMode && !hasNoValues && (
      <Box className={styles.filterBox}>
        {/* List Filter - for client-side filtering of loaded values */}
        {metadata.availableValues.length > 10 && (
          <Box className={`${styles.searchRow} ${styles.searchHeader}`}>
            <TextField
              className={styles.searchField}
              size="small"
              variant="outlined"
              placeholder={metadata.isPartial ? "Filter loaded values..." : "Search values..."}
              value={listFilterTerm}
              onChange={(e) => setListFilterTerm(e.target.value)}
              fullWidth
              error={!!regexError}
              helperText={regexError || ''}
            />
            <Button
              size="small"
              variant="text"
              color="primary"
              className={`${styles.regexToggle} ${useRegex ? styles.toggleActive : ''}`}
              aria-pressed={useRegex}
              onClick={() => setUseRegex(!useRegex)}
            >
              Regex
            </Button>
          </Box>
        )}

        {/* Master select + invert */}
        <Box className={styles.buttonGroup}>
          <Box className={styles.selectActions}>
            <label className={styles.selectAllItem}>
              <input
                type="checkbox"
                className={styles.nativeCheckbox}
                checked={visibleSelectionState.allSelected}
                ref={(el) => {
                  if (el) {
                    el.indeterminate = visibleSelectionState.someSelected;
                  }
                }}
                onChange={handleToggleSelectAll}
                disabled={allVisibleValues.length === 0}
                aria-label={
                  visibleSelectionState.allSelected ? 'Select none' : 'Select all'
                }
              />
              <span className={styles.selectAllLabel}>
                {visibleSelectionState.allSelected ? 'None' : 'All'}
              </span>
            </label>
            <Button
              size="small"
              variant="text"
              onClick={handleInvertSelection}
              disabled={allVisibleValues.length === 0}
              className={styles.invertButton}
            >
              Invert
            </Button>
          </Box>
        </Box>
        <div className={styles.sectionDivider} />

      {/* The pinned group and the main list are siblings, not ternary branches: the main
          list must stay the same DOM element when the first value is selected, or React
          remounts it and its scroll position resets to the top. */}
      {showPinnedGroup && (
        <Box className={styles.pinnedSection}>
          <button
            type="button"
            className={styles.pinnedHeader}
            aria-expanded={!pinnedCollapsed}
            disabled={!!listFilterTerm.trim()}
            onClick={() => setPinnedCollapsedChoice(!pinnedCollapsed)}
          >
            {pinnedCollapsed
              ? <ChevronRightIcon className={styles.pinnedHeaderIcon} />
              : <ExpandMoreIcon className={styles.pinnedHeaderIcon} />}
            {isExcludeMode ? 'Excluded' : 'Selected'} ({pinnedValues.length})
          </button>
          {!pinnedCollapsed && (
            <Box className={styles.pinnedList}>
              {pinnedValues.map(renderCheckboxItem)}
            </Box>
          )}
        </Box>
      )}
      {showPinnedGroup && <div className={styles.pinnedDivider} />}
      <Box className={styles.checkboxList}>
        {showPinnedGroup
          ? unpinnedValues.map(renderCheckboxItem)
          : allVisibleValues.map(renderCheckboxItem)}
      </Box>

      {/* Selection summary */}
      <Typography variant="caption" color="textSecondary" sx={{ mt: 1 }}>
        {selectedValues.length} of {metadata.availableValues.length} {isExcludeMode ? 'excluded' : 'selected'}
      </Typography>
      </Box>
      )}

      {isPatternMode && pattern && (
        <Typography variant="caption" color="textSecondary" sx={{ mt: 1 }}>
          {isInversePattern ? 'Excluding values that match this pattern.' : 'Keeping values that match this pattern.'}
        </Typography>
      )}
    </Box>
  );
};

export default DiscreteFilterControl;


