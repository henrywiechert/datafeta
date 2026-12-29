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
import React, { useContext, useId, useMemo, useRef, useState } from 'react';
import type * as Plot from '@observablehq/plot';
import { Box } from '@mui/material';
import { getCategoryAxes, type CategoryAxisInfo } from '../../../observable-plot-generator/domains/categoryAxis';
import { categoryValueKey } from '../../../observable-plot-generator/utils/categoryColors';
import type { CategoryAxisActions } from '../../../utils/categoryAxisActions';
import { getFieldDisplayName, getResultColumnName } from '../../../utils/fieldUtils';
import { formatBin } from '../../../utils/binningUtils';
import { formatDateCategoryOf } from '../../../observable-plot-generator/utils/dateFormatUtils';
import type { Field } from '../../../types';
import { useTabletUi } from '../../../hooks/useTabletUi';
import { T } from '../../../theme/tokens';
import {
  CATEGORY_SELECTION_ATTRIBUTE,
  CategorySelectionContext,
  nextCategorySelection,
  useCategorySelection,
  type CategorySelectMode,
  type CategorySelectionStore,
} from './categorySelection';
import type { PopoverAnchor } from './labelPopoverControls';
import CategoryPopups, { centerOf, type MenuPosition } from './CategoryPopups';
import { useCategoryDrag } from './hooks/useCategoryDrag';
import {
  categoryBandsOf,
  categoryGapAt,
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
function categoryLabel(value: any, field: Field): string {
  if (value === null || value === undefined) return 'NULL';
  const bin = field.binWidth !== undefined ? formatBin(value, field.binWidth) : null;
  if (bin !== null) return bin;
  return value instanceof Date ? formatDateCategoryOf(value, field) : String(value);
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
  const [menuPosition, setMenuPosition] = useState<MenuPosition | null>(null);
  const { isTablet } = useTabletUi();

  const selection = useCategorySelection(store, fieldKey);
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

  const { drag, startDrag } = useCategoryDrag({
    axis,
    store,
    actions,
    scaleOf: () => {
      const rect = layerRef.current?.getBoundingClientRect();
      return rect ? {
        info,
        rect,
        gapAt: (client) => categoryGapAt(
          readBands(),
          axis === 'x' ? (client - rect.left) / rect.width : (client - rect.top) / rect.height,
        ),
      } : null;
    },
  });

  const handlePointerDown = (event: React.PointerEvent) =>
    startDrag(event, nextSelection(indexAt(event), 'context')!);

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
      setMenuPosition(centerOf(slotRect(current)));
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

  const dropsAt = drag?.dropsAt ?? null;
  const hasBands = drag !== null || hovered !== null || active !== null || selectedIndices.length > 0;
  const bands = hasBands ? readBands() : null;
  // A new chart can have fewer categories.
  const activeIndex = active !== null && active < values.length ? active : null;
  const showsBar = isTablet && selection?.source === source && selectedIndices.length > 0;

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
        title={hovered !== null && hovered < values.length ? categoryLabel(shownValues[hovered], field) : undefined}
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
            aria-label={categoryLabel(shownValues[activeIndex], field)}
            aria-posinset={activeIndex + 1}
            aria-setsize={values.length}
            style={bandStyle(bands, activeIndex)}
          />
        )}
      </Box>

      <CategoryPopups
        info={info}
        axis={axis}
        selection={selection}
        store={store}
        actions={actions}
        menuPosition={menuPosition}
        onMenuChange={setMenuPosition}
        bar={showsBar ? {
          placement: axis === 'x' ? 'top' : 'right',
          anchorRect: () => slotRect(activeIndex ?? selectedIndices[0]),
        } : null}
        drag={drag}
        labelOf={(value) => {
          const key = categoryValueKey(value);
          return categoryLabel(shownValues[values.findIndex((candidate) => categoryValueKey(candidate) === key)] ?? value, field);
        }}
        onEditLabels={onEditLabels && (({ left, top }) =>
          onEditLabels({ getBoundingClientRect: () => new DOMRect(left, top, 0, 0) }))}
      />
    </>
  );
};

export default CategoryAxisControl;
