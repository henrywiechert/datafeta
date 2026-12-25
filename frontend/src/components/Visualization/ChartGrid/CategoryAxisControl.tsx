// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * The part of an axis gutter that selects categories, to filter by them or to
 * change their order: one layer over the scale of a category axis, which finds
 * the category from the pointer position. The counterpart of `AxisRangeControl`
 * for value axes.
 *
 * Only axes a chart declares with `declareCategoryAxis` have it. Without
 * `actions` (dashboards) nothing can be selected.
 */
import React, { useContext, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type * as Plot from '@observablehq/plot';
import { Box, ButtonBase, Popper } from '@mui/material';
import { getCategoryAxes, type CategoryAxisInfo } from '../../../observable-plot-generator/domains/categoryAxis';
import { categoryValueKey } from '../../../observable-plot-generator/utils/categoryColors';
import type { CategoryAxisActions, CategorySort } from '../../../utils/categoryAxisActions';
import type { CategoryFilterAction } from '../../../utils/filterActions';
import { getFieldDisplayName, getResultColumnName } from '../../../utils/fieldUtils';
import { useFullscreenPortalTarget } from '../../../hooks/useFullscreenPortalTarget';
import { useTabletUi } from '../../../hooks/useTabletUi';
import { T } from '../../../theme/tokens';
import {
  CATEGORY_SELECTION_ATTRIBUTE,
  CategorySelectionContext,
  nextCategorySelection,
  type CategorySelection,
  type CategorySelectMode,
  type CategorySelectionStore,
} from './categorySelection';
import type { PopoverAnchor } from './labelPopoverControls';
import CategoryMenu from './CategoryMenu';
import DragCursorLayer, { DragValueTag } from './DragCursorLayer';
import { useCategoryDrag } from './hooks/useCategoryDrag';
import {
  categoryBandsOf,
  categoryGapPosition,
  categoryIndexAt,
  categorySlots,
  consecutiveRuns,
  type CategoryBands,
} from './utils/categoryBands';

const SELECTION_PROPS = { [CATEGORY_SELECTION_ATTRIBUTE]: '' };
const ARROW_STEPS = {
  x: { ArrowLeft: -1, ArrowRight: 1 },
  y: { ArrowUp: -1, ArrowDown: 1 },
} as const;

/** The full name of a category; the scale often has room for a part of it only. */
function categoryLabel(value: any): string {
  if (value === null || value === undefined) return 'NULL';
  return value instanceof Date ? value.toLocaleString() : String(value);
}

interface CategoryAxisControlProps {
  /** Options of a plot cell sharing this gutter's axis. */
  options: Plot.PlotOptions | undefined;
  axis: 'x' | 'y';
  actions?: CategoryAxisActions;
  /** Opens the style popover of the axis labels. */
  onEditLabels?: (anchor: PopoverAnchor) => void;
}

const CategoryAxisControl: React.FC<CategoryAxisControlProps> = ({ options, axis, actions, onEditLabels }) => {
  const store = useContext(CategorySelectionContext);
  const info = getCategoryAxes(options)?.[axis];
  if (!store || !actions || !info || info.values.length === 0) return null;
  const domain = (options as any)[axis]?.domain;
  return (
    <CategoryAxisLayer
      info={info}
      // Dates are written into the domain of a band axis as they are shown.
      shownValues={domain?.length === info.values.length ? domain : info.values}
      axis={axis}
      actions={actions}
      store={store}
      onEditLabels={onEditLabels}
    />
  );
};

interface CategoryAxisLayerProps {
  info: CategoryAxisInfo;
  shownValues: any[];
  axis: 'x' | 'y';
  actions: CategoryAxisActions;
  store: CategorySelectionStore;
  onEditLabels?: (anchor: PopoverAnchor) => void;
}

const CategoryAxisLayer: React.FC<CategoryAxisLayerProps> = ({ info, shownValues, axis, actions, store, onEditLabels }) => {
  const { field, values } = info;
  const fieldKey = getResultColumnName(field);
  const layerRef = useRef<HTMLDivElement>(null);
  const [source] = useState(() => ({}));
  const optionId = useId();
  const [hovered, setHovered] = useState<number | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null);
  const portalTarget = useFullscreenPortalTarget();
  const { isTablet } = useTabletUi();

  const stored = useSyncExternalStore(store.subscribe, store.get);
  const selection = stored?.fieldKey === fieldKey ? stored : null;
  const selectedIndices = useMemo(() => {
    if (!selection) return [];
    const keys = new Set(selection.values.map(categoryValueKey));
    return values.flatMap((value, index) => (keys.has(categoryValueKey(value)) ? [index] : []));
  }, [selection, values]);

  const readBands = (): CategoryBands => {
    // The scale is drawn by the plot next to this layer.
    const plots = Array.from(layerRef.current?.parentElement?.querySelectorAll('svg, figure') ?? []) as any[];
    const plot = plots.find((candidate) => typeof candidate.scale === 'function');
    return categoryBandsOf(plot?.scale(axis), values.length);
  };

  const indexAt = (event: React.MouseEvent): number => {
    const rect = layerRef.current!.getBoundingClientRect();
    const fraction = axis === 'x'
      ? (event.clientX - rect.left) / rect.width
      : (event.clientY - rect.top) / rect.height;
    return categoryIndexAt(readBands(), fraction);
  };

  /** The part of the layer some categories take up, in viewport pixels. */
  const slotRect = (from: number, to: number = from): DOMRect => {
    const rect = layerRef.current!.getBoundingClientRect();
    const { start, size } = categorySlots(readBands(), from, to);
    return axis === 'x'
      ? new DOMRect(rect.left + start * rect.width, rect.top, size * rect.width, rect.height)
      : new DOMRect(rect.left, rect.top + start * rect.height, rect.width, size * rect.height);
  };

  const nextSelection = (index: number, mode: CategorySelectMode) =>
    nextCategorySelection(store.get(), { fieldKey, value: values[index], axisValues: values, mode, source });

  const select = (index: number, mode: CategorySelectMode) => {
    store.set(nextSelection(index, mode));
    setActive(index);
  };

  const applyFilter = (action: CategoryFilterAction) => {
    if (selection) actions.onFilter(action, field, selection.values);
    store.set(null);
  };

  const sortBy = (sort: CategorySort) => {
    store.keepForNextChart();
    actions.onSort(info, sort);
  };

  const openMenuAt = (rect: DOMRect) =>
    setMenuPosition({ top: rect.top + rect.height / 2, left: rect.left + rect.width / 2 });

  const editLabels = ({ left, top }: { left: number; top: number }) =>
    onEditLabels?.({ getBoundingClientRect: () => new DOMRect(left, top, 0, 0) });

  // Not read from the store: a chart that arrives during the drag clears the selection.
  const draggedRef = useRef<CategorySelection | null>(null);
  const { drag, startDrag } = useCategoryDrag({
    axis,
    layerRef,
    readBands,
    onDrop: (gap) => {
      const dragged = draggedRef.current;
      if (!dragged || !actions.canMove(info, dragged.values, gap)) return;
      store.set(dragged);
      store.keepForNextChart();
      actions.onMove(info, dragged.values, gap);
    },
  });

  const handlePointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0 || event.pointerType !== 'mouse') return;
    if (event.shiftKey || event.ctrlKey || event.metaKey) return;
    const index = indexAt(event);
    const dragged = nextSelection(index, 'context')!;
    if (!actions.canMove(info, dragged.values, 0) && !actions.canMove(info, dragged.values, values.length)) return;
    startDrag(event, () => {
      draggedRef.current = dragged;
      select(index, 'context');
    });
  };

  const handleClick = (event: React.MouseEvent) => {
    // A finger has no modifier keys, so every tap adds or removes a category.
    const mode = event.shiftKey ? 'range' : event.ctrlKey || event.metaKey || isTablet ? 'toggle' : 'single';
    select(indexAt(event), mode);
  };

  const handleContextMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    select(indexAt(event), 'context');
    setMenuPosition({ top: event.clientY, left: event.clientX });
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    // The menu is a child in React's tree, so its keys arrive here too.
    if (event.target !== event.currentTarget) return;
    const current = active ?? selectedIndices[0] ?? 0;
    const step = (ARROW_STEPS[axis] as Record<string, number>)[event.key];
    if (step !== undefined) {
      // Heatmap cells can run upwards.
      const direction = readBands().step < 0 ? -step : step;
      setActive(active === null ? current : Math.min(values.length - 1, Math.max(0, current + direction)));
    } else if (event.key === ' ') {
      select(current, 'toggle');
    } else if (event.key === 'Enter') {
      select(current, 'context');
      openMenuAt(slotRect(current));
    } else {
      return;
    }
    event.preventDefault();
  };

  const bandStyle = (bands: CategoryBands, from: number, to: number = from): React.CSSProperties => {
    const { start, size } = categorySlots(bands, from, to);
    return {
      position: 'absolute',
      pointerEvents: 'none',
      ...(axis === 'x'
        ? { top: 0, bottom: 0, left: `${start * 100}%`, width: `${size * 100}%` }
        : { left: 0, right: 0, top: `${start * 100}%`, height: `${size * 100}%` }),
    };
  };

  const gap = drag?.gap;
  const dragged = drag ? draggedRef.current : null;
  // Not with every movement of the pointer: it sorts the categories of the result.
  const dropsAt = useMemo(
    () => (gap !== undefined && dragged && actions.canMove(info, dragged.values, gap) ? gap : null),
    [gap, dragged, actions, info],
  );
  const hasBands = drag !== null || hovered !== null || active !== null || selectedIndices.length > 0;
  const bands = hasBands ? readBands() : null;
  // A new chart can have fewer categories.
  const activeIndex = active !== null && active < values.length ? active : null;
  const showsBar = isTablet && !menuPosition && selection?.source === source && selectedIndices.length > 0;
  const canExclude = showsBar && actions.canExclude(field, selection.values);

  return (
    <>
      <Box
        {...SELECTION_PROPS}
        ref={layerRef}
        role="listbox"
        tabIndex={0}
        aria-multiselectable
        aria-label={`Categories of ${getFieldDisplayName(field)}`}
        aria-activedescendant={activeIndex !== null ? optionId : undefined}
        title={hovered !== null && hovered < values.length ? categoryLabel(shownValues[hovered]) : undefined}
        onPointerDown={handlePointerDown}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        onKeyDown={handleKeyDown}
        onMouseMove={(event) => setHovered(indexAt(event))}
        onMouseLeave={() => setHovered(null)}
        sx={{
          position: 'absolute',
          inset: 0,
          cursor: 'pointer',
          userSelect: 'none',
          outline: 'none',
          '&:focus-visible': { outline: `1px solid ${T.accentRing}`, outlineOffset: '-1px' },
          '&:focus-visible [role=option]': { outline: `2px solid ${T.accentRing}`, outlineOffset: '-2px' },
        }}
      >
        {bands && consecutiveRuns(selectedIndices).map(([from, to]) => (
          <div
            key={from}
            data-testid="category-selection"
            style={{ ...bandStyle(bands, from, to), backgroundColor: T.accentTintStrong, boxShadow: `inset 0 0 0 1px ${T.accentRing}` }}
          />
        ))}
        {bands && hovered !== null && hovered < values.length && (
          <div style={{ ...bandStyle(bands, hovered), backgroundColor: T.stateHover }} />
        )}
        {bands && dropsAt !== null && (
          <div
            data-testid="category-drop-line"
            style={{
              position: 'absolute',
              pointerEvents: 'none',
              backgroundColor: T.textAccent,
              ...(axis === 'x'
                ? { top: 0, bottom: 0, width: 3, marginLeft: -1.5, left: `${categoryGapPosition(bands, dropsAt) * 100}%` }
                : { left: 0, right: 0, height: 3, marginTop: -1.5, top: `${categoryGapPosition(bands, dropsAt) * 100}%` }),
            }}
          />
        )}
        {bands && activeIndex !== null && (
          <div
            id={optionId}
            role="option"
            aria-selected={selectedIndices.includes(activeIndex)}
            aria-label={categoryLabel(shownValues[activeIndex])}
            aria-posinset={activeIndex + 1}
            aria-setsize={values.length}
            style={bandStyle(bands, activeIndex)}
          />
        )}
      </Box>

      {drag && dragged && (
        <DragCursorLayer cursor="grabbing">
          <DragValueTag clientX={drag.clientX} clientY={drag.clientY} axis={axis}>
            {dragged.values.length === 1
              ? categoryLabel(shownValues[values.findIndex((value) => categoryValueKey(value) === categoryValueKey(dragged.values[0]))])
              : `${dragged.values.length} categories`}
          </DragValueTag>
        </DragCursorLayer>
      )}

      {menuPosition && selection && (
        <CategoryMenu
          position={menuPosition}
          info={info}
          selected={selection.values}
          actions={actions}
          onClose={() => setMenuPosition(null)}
          onFilter={applyFilter}
          onSort={sortBy}
          onEditLabels={onEditLabels && (() => editLabels(menuPosition))}
        />
      )}

      {showsBar && (
        <Popper
          {...SELECTION_PROPS}
          open
          container={portalTarget}
          placement={axis === 'x' ? 'top' : 'right'}
          anchorEl={{ getBoundingClientRect: () => slotRect(activeIndex ?? selectedIndices[0]) }}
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
                disabled={action === 'exclude' && !canExclude}
                onClick={() => applyFilter(action)}
                sx={{ px: 2, minHeight: T.touchTarget, fontSize: 14, '&.Mui-disabled': { opacity: 0.4 } }}
              >
                {action === 'keep' ? 'Keep only' : 'Exclude'}
              </ButtonBase>
            ))}
            <ButtonBase
              aria-haspopup="menu"
              onClick={() => openMenuAt(slotRect(activeIndex ?? selectedIndices[0]))}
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

export default CategoryAxisControl;
