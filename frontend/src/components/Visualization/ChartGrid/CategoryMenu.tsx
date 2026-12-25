// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Box, Divider, Menu, MenuItem } from '@mui/material';
import type { CategoryAxisInfo } from '../../../observable-plot-generator/domains/categoryAxis';
import { useFullscreenPortalTarget } from '../../../hooks/useFullscreenPortalTarget';
import type { CategoryAxisActions, CategorySort } from '../../../utils/categoryAxisActions';
import type { CategoryFilterAction } from '../../../utils/filterActions';
import { CATEGORY_SELECTION_ATTRIBUTE } from './categorySelection';

const SORT_LABELS: Record<CategorySort, string> = {
  asc: 'Sort ascending',
  desc: 'Sort descending',
  'value-asc': 'Sort by value ↑',
  'value-desc': 'Sort by value ↓',
  manual: 'Manual order',
};

interface CategoryMenuProps {
  position: { top: number; left: number };
  /** The scale or facet level the categories are on. */
  info: CategoryAxisInfo;
  /** The categories to filter by. */
  selected: any[];
  actions: CategoryAxisActions;
  /** Before anything is done, too. */
  onClose: () => void;
  onFilter: (action: CategoryFilterAction) => void;
  onSort: (sort: CategorySort) => void;
  onEditLabels?: () => void;
}

/** The menu of categories on an axis or in facet headers. Rendered only while it is open. */
const CategoryMenu: React.FC<CategoryMenuProps> = ({
  position,
  info,
  selected,
  actions,
  onClose,
  onFilter,
  onSort,
  onEditLabels,
}) => {
  const portalTarget = useFullscreenPortalTarget();
  const { current, available } = actions.sortOptions(info);
  const closeAnd = (action: () => void) => () => {
    onClose();
    action();
  };

  return (
    <Menu
      {...{ [CATEGORY_SELECTION_ATTRIBUTE]: '' }}
      open
      onClose={onClose}
      container={portalTarget}
      anchorReference="anchorPosition"
      anchorPosition={position}
    >
      <MenuItem dense onClick={closeAnd(() => onFilter('keep'))}>Keep only</MenuItem>
      <MenuItem dense disabled={!actions.canExclude(info.field, selected)} onClick={closeAnd(() => onFilter('exclude'))}>
        Exclude
      </MenuItem>
      <Divider />
      {available.map((sort) => (
        <MenuItem
          key={sort}
          dense
          role="menuitemradio"
          aria-checked={sort === current}
          onClick={sort === current ? onClose : closeAnd(() => onSort(sort))}
        >
          {SORT_LABELS[sort]}
          {sort === current && <Box component="span" sx={{ ml: 'auto', pl: 2 }}>✔</Box>}
        </MenuItem>
      ))}
      {onEditLabels && <Divider />}
      {onEditLabels && <MenuItem dense onClick={closeAnd(onEditLabels)}>Label style…</MenuItem>}
    </Menu>
  );
};

export default CategoryMenu;
