// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useState } from 'react';
import { useTabletUi } from '../../../../hooks/useTabletUi';
import { isCategoryField } from '../../../../observable-plot-generator/domains/categoryAxis';
import type { GridHeaderLevel } from '../../../../observable-plot-generator/gridModel';
import { categoryValueKey } from '../../../../observable-plot-generator/utils/categoryColors';
import type { CategoryAxisActions } from '../../../../utils/categoryAxisActions';
import CategoryMenu from '../CategoryMenu';
import type { useValuesStyleState } from './useValuesStyleState';

interface OpenedMenu {
  position: { top: number; left: number };
  anchor: HTMLElement;
  levelIdx: number;
  label: string;
  value: any;
}

interface UseFacetValueMenuArgs {
  levels: GridHeaderLevel[];
  /** Without them (dashboards) there is no menu. */
  actions: CategoryAxisActions | undefined;
  styleState: Pick<ReturnType<typeof useValuesStyleState>, 'anchorEl' | 'activeDepth' | 'handleClick' | 'handleClose'>;
}

/**
 * The menu of a facet header value: filter by it, or sort the facets. It opens
 * with a right-click, on tablets from the style popover a tap opens.
 */
export function useFacetValueMenu({ levels, actions, styleState }: UseFacetValueMenuArgs) {
  const { isTablet } = useTabletUi();
  const [opened, setOpened] = useState<OpenedMenu | null>(null);
  const { anchorEl, activeDepth, handleClick, handleClose } = styleState;
  const hasMenu = (levelIdx: number) => actions !== undefined && isCategoryField(levels[levelIdx]?.field);

  const onValueContextMenu = (event: React.MouseEvent<HTMLElement>, levelIdx: number, label: string, value: any) => {
    if (!hasMenu(levelIdx)) return;
    event.preventDefault();
    event.stopPropagation();
    setOpened({ position: { top: event.clientY, left: event.clientX }, anchor: event.currentTarget, levelIdx, label, value });
  };

  const onOpenMenu = isTablet && anchorEl && activeDepth && hasMenu(activeDepth.depthIndex)
    ? () => {
        const { left, top, width, height } = anchorEl.getBoundingClientRect();
        const { depthIndex: levelIdx, label, value } = activeDepth;
        handleClose();
        setOpened({ position: { top: top + height / 2, left: left + width / 2 }, anchor: anchorEl, levelIdx, label, value });
      }
    : undefined;

  const field = opened ? levels[opened.levelIdx]?.field : undefined;
  let menu: React.ReactNode = null;
  if (opened && actions && isCategoryField(field)) {
    const { position, anchor, levelIdx, label, value } = opened;
    const info = { field, values: levels[levelIdx].values };
    menu = (
      <CategoryMenu
        position={position}
        info={info}
        selected={[value]}
        actions={actions}
        onClose={() => setOpened(null)}
        onFilter={(action) => actions.onFilter(action, field, [value])}
        onSort={(sort) => actions.onSort(info, sort)}
        onEditLabels={() => handleClick({ currentTarget: anchor }, levelIdx, label, value)}
      />
    );
  }

  return {
    menu,
    onValueContextMenu,
    /** For the style popover; undefined if there is no menu, or a right-click opens it. */
    onOpenMenu,
    /** The value the menu is open for, to mark its headers. */
    markedKey: (levelIdx: number) => (opened?.levelIdx === levelIdx ? categoryValueKey(opened.value) : undefined),
  };
}
