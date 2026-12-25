// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Box, ButtonBase, Popper } from '@mui/material';
import type { CategoryAxisInfo } from '../../../observable-plot-generator/domains/categoryAxis';
import type { CategoryAxisActions, CategorySort } from '../../../utils/categoryAxisActions';
import type { CategoryFilterAction } from '../../../utils/filterActions';
import { useFullscreenPortalTarget } from '../../../hooks/useFullscreenPortalTarget';
import { T } from '../../../theme/tokens';
import CategoryMenu from './CategoryMenu';
import { CATEGORY_SELECTION_ATTRIBUTE, type CategorySelection, type CategorySelectionStore } from './categorySelection';
import DragCursorLayer, { DragValueTag } from './DragCursorLayer';
import type { CategoryDragState } from './hooks/useCategoryDrag';

export interface MenuPosition {
  top: number;
  left: number;
}

export const centerOf = (rect: DOMRect): MenuPosition => ({ top: rect.top + rect.height / 2, left: rect.left + rect.width / 2 });

interface CategoryPopupsProps {
  info: CategoryAxisInfo;
  axis: 'x' | 'y';
  /** The selection of the field, wherever it was made. */
  selection: CategorySelection | null;
  store: CategorySelectionStore;
  actions: CategoryAxisActions;
  menuPosition: MenuPosition | null;
  onMenuChange: (position: MenuPosition | null) => void;
  /** For fingers: where the bar with the actions is shown. */
  bar: { placement: 'top' | 'bottom' | 'right'; anchorRect: () => DOMRect } | null;
  drag: CategoryDragState | null;
  labelOf: (value: any) => string;
  onEditLabels?: (position: MenuPosition) => void;
}

/** What selected categories open, on a scale and in facet headers: the menu, the bar on tablets, and the tag of a drag. */
const CategoryPopups: React.FC<CategoryPopupsProps> = ({
  info,
  axis,
  selection,
  store,
  actions,
  menuPosition,
  onMenuChange,
  bar,
  drag,
  labelOf,
  onEditLabels,
}) => {
  const portalTarget = useFullscreenPortalTarget();

  const applyFilter = (action: CategoryFilterAction) => {
    if (selection) actions.onFilter(action, info.field, selection.values);
    store.set(null);
  };

  const sortBy = (sort: CategorySort) => {
    store.keepForNextChart();
    actions.onSort(info, sort);
  };

  return (
    <>
      {drag && (
        <DragCursorLayer cursor="grabbing">
          <DragValueTag clientX={drag.clientX} clientY={drag.clientY} axis={axis}>
            {drag.values.length === 1 ? labelOf(drag.values[0]) : `${drag.values.length} categories`}
          </DragValueTag>
        </DragCursorLayer>
      )}

      {menuPosition && selection && (
        <CategoryMenu
          position={menuPosition}
          info={info}
          selected={selection.values}
          actions={actions}
          onClose={() => onMenuChange(null)}
          onFilter={applyFilter}
          onSort={sortBy}
          onEditLabels={onEditLabels && (() => onEditLabels(menuPosition))}
        />
      )}

      {bar && selection && !menuPosition && (
        <Popper
          {...{ [CATEGORY_SELECTION_ATTRIBUTE]: '' }}
          open
          container={portalTarget}
          placement={bar.placement}
          anchorEl={{ getBoundingClientRect: bar.anchorRect }}
          sx={{ zIndex: 'tooltip' }}
        >
          <Box
            role="toolbar"
            aria-label="Selected categories"
            sx={{
              display: 'flex',
              m: 0.5,
              borderRadius: 1,
              overflow: 'hidden',
              color: T.textPrimary,
              backgroundColor: T.surfaceRaised,
              border: `1px solid ${T.borderStrong}`,
            }}
          >
            {(['keep', 'exclude'] as const).map((action) => (
              <ButtonBase
                key={action}
                disabled={action === 'exclude' && !actions.canExclude(info.field, selection.values)}
                onClick={() => applyFilter(action)}
                sx={{ px: 2, minHeight: T.touchTarget, fontSize: 14, '&.Mui-disabled': { opacity: 0.4 } }}
              >
                {action === 'keep' ? 'Keep only' : 'Exclude'}
              </ButtonBase>
            ))}
            <ButtonBase
              aria-haspopup="menu"
              onClick={() => onMenuChange(centerOf(bar.anchorRect()))}
              sx={{ px: 2, minHeight: T.touchTarget, fontSize: 14 }}
            >
              More…
            </ButtonBase>
          </Box>
        </Popper>
      )}
    </>
  );
};

export default CategoryPopups;
