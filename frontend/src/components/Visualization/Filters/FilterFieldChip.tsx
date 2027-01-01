// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useMemo, useState } from 'react';
import { Box, IconButton, Collapse, Tooltip, ToggleButton, Menu, MenuItem, Divider } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import PublicIcon from '@mui/icons-material/Public';
import DescriptionIcon from '@mui/icons-material/Description';
import ZoomInIcon from '@mui/icons-material/ZoomIn';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import {
  Field,
  FilterConfig,
  FilterMetadata,
  FilterScope,
  DiscreteValueListMode,
  VirtualTableDefinition,
} from '../../../types';
import FilterControl from './FilterControl';
import styles from './FilterFieldChip.module.css';
import FieldChip from '../FieldChip';
import { T } from '../../../theme/tokens';
import { useFilterStoreDispatch } from '../../../hooks/useFilterStoreDispatch';
import { useDataSource } from '../../../contexts/DataSourceContext';
import { isWindowCalcAlias } from '../../../utils/windowCalcUtils';
import type { FilterValueListFetchOptions } from '../../../hooks/useFilterMetadata';

/**
 * Distinct table names of a stacked (union) table, as the backend matches them per
 * UNION branch: without the `database/` prefix a cross-database entry may carry.
 */
const unionTableNamesOf = (virtualTable: VirtualTableDefinition | null | undefined): string[] | undefined => {
  if (virtualTable?.mode !== 'union') return undefined;
  const names = [virtualTable.primary_table, ...virtualTable.union_tables.map((t) => t.table_name)]
    .map((name) => name.slice(name.indexOf('/') + 1));
  return Array.from(new Set(names));
};

interface FilterFieldChipProps {
  field: Field;
  filterConfig: FilterConfig | undefined;
  filterMetadata: FilterMetadata | undefined;
  onConfigChange: (config: FilterConfig) => void;
  onRemove: () => void;
  onRefetchValues: (
    regexPattern?: string,
    options?: FilterValueListFetchOptions,
  ) => Promise<void>;
  onValueListModeChange?: (mode: DiscreteValueListMode) => void;
  // New: scope-related props
  filterScope?: FilterScope;
  onScopeChange?: (newScope: FilterScope) => void;
  // Disabled state
  isDisabled?: boolean;
  onToggleDisabled?: () => void;
  // Shown as a control next to the chart
  isShown?: boolean;
  onToggleShown?: () => void;
}

const FilterFieldChip: React.FC<FilterFieldChipProps> = ({
  field,
  filterConfig,
  filterMetadata,
  onConfigChange,
  onRemove,
  onRefetchValues,
  onValueListModeChange,
  filterScope = 'sheet',
  onScopeChange,
  isDisabled = false,
  onToggleDisabled,
  isShown = false,
  onToggleShown,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [menuAnchorEl, setMenuAnchorEl] = useState<null | HTMLElement>(null);
  // A global filter's field lives in the session store, not on the sheet.
  const dispatch = useFilterStoreDispatch();
  const virtualTable = useDataSource().dataSource.virtualTable;
  const unionTableNames = useMemo(() => unionTableNamesOf(virtualTable), [virtualTable]);
  
  const isSessionScope = filterScope === 'session';
  const isZoomFilter = !!filterConfig?.isZoomFilter;

  const handleToggleExpand = () => {
    setExpanded(!expanded);
  };

  const handleMenuOpen = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    setMenuAnchorEl(event.currentTarget);
  };

  const handleMenuClose = () => {
    setMenuAnchorEl(null);
  };

  const handleToggleDisabled = () => {
    handleMenuClose();
    if (onToggleDisabled) onToggleDisabled();
  };

  const handleToggleShown = () => {
    handleMenuClose();
    if (onToggleShown) onToggleShown();
  };

  const handleRemoveFromMenu = () => {
    handleMenuClose();
    onRemove();
  };
  
  const handleToggleScope = () => {
    if (onScopeChange) {
      const newScope: FilterScope = isSessionScope ? 'sheet' : 'session';
      onScopeChange(newScope);
      console.log(`🔧 Filter "${field.columnName}" scope changed to ${newScope}`);
    }
  };

  // Format number for display (smart decimal places)
  const formatNumber = (value: number | null): string => {
    if (value === null) return '∞';
    
    // For very small or very large numbers, use exponential notation
    if (Math.abs(value) >= 1e6 || (Math.abs(value) < 0.001 && value !== 0)) {
      return value.toExponential(2);
    }
    
    // For integers or numbers very close to integers, show no decimals
    if (Math.abs(value - Math.round(value)) < 0.0001) {
      return Math.round(value).toString();
    }
    
    // For other numbers, show up to 3 significant decimal places
    // Remove trailing zeros
    return parseFloat(value.toPrecision(4)).toString();
  };

  // Get summary text for the chip
  const getSummaryText = () => {
    if (!filterConfig) return field.columnName;

    if (filterConfig.type === 'discrete') {
      if (filterConfig.matchMode === 'pattern' && filterConfig.pattern?.trim()) {
        const patternSummary = `${filterConfig.isInversePattern ? 'excludes' : 'matches'} ${filterConfig.pattern.trim()}`;
        const caseSummary = filterConfig.patternOperator === 'ilike' ? ', ci' : '';
        return `${field.columnName} (${patternSummary}${caseSummary})`;
      }

      // Exclude mode, or pure exclusion: selectedValues empty but excludedValues set
      if (
        filterConfig.selectionMode === 'exclude'
        || (
          filterConfig.selectedValues.length === 0
          && filterConfig.excludedValues
          && filterConfig.excludedValues.length > 0
        )
      ) {
        return `${field.columnName} (excluding ${filterConfig.excludedValues?.length ?? 0})`;
      }
      const count = filterConfig.selectedValues.length;
      return `${field.columnName} (${count} selected)`;
    }

    if (filterConfig.type === 'continuous') {
      if (filterConfig.min !== null || filterConfig.max !== null) {
        const minStr = formatNumber(filterConfig.min);
        const maxStr = formatNumber(filterConfig.max);
        const nullStr = filterConfig.includeNulls ? ' + NULL' : '';
        return `${field.columnName} [${minStr} - ${maxStr}]${nullStr}`;
      }
      return field.columnName;
    }

    if (filterConfig.type === 'measure') {
      // Not applied on a table calculation, see FilterControl.
      const isApplied = !isWindowCalcAlias(filterConfig.columnName);
      if (isApplied && (filterConfig.min !== null || filterConfig.max !== null)) {
        const minStr = formatNumber(filterConfig.min);
        const maxStr = formatNumber(filterConfig.max);
        return `${field.columnName} [${minStr} - ${maxStr}]`;
      }
      return field.columnName;
    }

    if (filterConfig.type === 'datetime') {
      if (filterConfig.preset) {
        return `${field.columnName} (${filterConfig.preset})`;
      }
      if (filterConfig.startDate || filterConfig.endDate) {
        return `${field.columnName} (filtered)`;
      }
      return field.columnName;
    }

    return field.columnName;
  };

  // Determine the chip class name based on field flavour
  // Note: styling is now handled by unified FieldChip; keep FilterFieldChip.module.css
  // for container/expand UI only.

  const scopeTooltip = isZoomFilter
    ? (isSessionScope
        ? "Zoom filter – session scope (applies to all sheets)"
        : "Zoom filter – sheet scope (applies to this sheet only)")
    : (isSessionScope
        ? "Session filter (applies to all sheets)"
        : "Sheet filter (applies to this sheet only)");

  const scopeIcon = isZoomFilter
    ? <ZoomInIcon sx={{ fontSize: 14 }} />
    : (isSessionScope ? <PublicIcon sx={{ fontSize: 14 }} /> : <DescriptionIcon sx={{ fontSize: 14 }} />);

  return (
    <Box className={`${styles.container}${isDisabled ? ` ${styles.disabled}` : ''}`}>
      <Box className={styles.chipContainer}>
        <Tooltip title={scopeTooltip} placement="top" arrow>
          {/* span wrapper: disabled buttons don't fire events, so Tooltip needs a live child */}
          <span style={{ display: 'inline-flex', marginRight: 4 }}>
            <ToggleButton
              value="session"
              selected={isSessionScope}
              onChange={handleToggleScope}
              size="small"
              disabled={!onScopeChange}
              sx={{
                padding: '2px',
                minWidth: '24px',
                height: '24px',
                border: 'none',
                /*
                 * Tokens rather than `secondary.*`: MUI's dark scheme lightens
                 * that ramp, so `secondary.light` is #f3e5f5 — a near-white
                 * slab on a dark panel — and `secondary.main` underneath it
                 * made hover *darker* than rest. The token keeps the light
                 * scheme's exact colours and gives dark a deep purple fill
                 * with a light purple glyph, tuned like the toggleActive
                 * family in the token layer.
                 */
                '&.Mui-selected': {
                  backgroundColor: T.scopeToggleBg,
                  color: T.scopeToggleInk,
                  '&:hover': {
                    backgroundColor: T.scopeToggleHoverBg,
                  },
                },
              }}
            >
              {scopeIcon}
            </ToggleButton>
          </span>
        </Tooltip>
        <Box className={`${styles.chipCell}${isDisabled ? ` ${styles.chipCellDisabled}` : ''}`}>
          <FieldChip
            field={field}
            source="FILTER_ZONE"
            displayNameOverride={getSummaryText()}
            onUpdate={(updated) => {
              const f = Array.isArray(updated) ? updated[0] : updated;
              dispatch({ type: 'UPDATE_FIELD', payload: f });
            }}
            onRemoveFromZone={() => onRemove()}
          />
        </Box>
        <Tooltip title="Filter options" placement="top" arrow>
          <IconButton
            size="small"
            onClick={handleMenuOpen}
            className={styles.menuButton}
          >
            <MoreVertIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
        <IconButton
          size="small"
          onClick={handleToggleExpand}
          className={styles.expandButton}
          aria-label={expanded ? 'Collapse filter' : 'Expand filter'}
          aria-expanded={expanded}
        >
          {expanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
        </IconButton>
      </Box>

      <Menu
        anchorEl={menuAnchorEl}
        open={Boolean(menuAnchorEl)}
        onClose={handleMenuClose}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { minWidth: 180 } } }}
      >
        {onToggleShown && (
          <MenuItem onClick={handleToggleShown}>
            {isShown ? 'Hide filter' : 'Show filter'}
          </MenuItem>
        )}
        <MenuItem onClick={handleToggleDisabled} disabled={!onToggleDisabled}>
          {isDisabled ? 'Enable on this sheet' : 'Disable on this sheet'}
        </MenuItem>
        <Divider />
        <MenuItem onClick={handleRemoveFromMenu} sx={{ color: 'error.main' }}>
          Remove
        </MenuItem>
      </Menu>

      {/* Unmounted when closed so the discrete list re-pins its selection on reopen */}
      <Collapse in={expanded} unmountOnExit>
        <Box className={styles.controlContainer}>
          <FilterControl
            field={field}
            filterConfig={filterConfig}
            filterMetadata={filterMetadata}
            onConfigChange={onConfigChange}
            onRefetchValues={onRefetchValues}
            onValueListModeChange={onValueListModeChange}
            unionTableNames={unionTableNames}
          />
        </Box>
      </Collapse>
    </Box>
  );
};

export default FilterFieldChip;


