// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * One level of facet headers. Its values can be selected like the categories of
 * an axis (`CategoryAxisControl`), to filter by them, to sort the facets, and to
 * drag them to another place among the headers of the same parent.
 *
 * Without `actions` (dashboards), and for values that are no categories
 * (measures in tables, Measure Names), a click opens the style popover instead.
 */
import React, { useContext, useMemo, useRef, useState } from 'react';
import { useTabletUi } from '../../../../hooks/useTabletUi';
import { isCategoryField } from '../../../../observable-plot-generator/domains/categoryAxis';
import type { GridHeaderLevel } from '../../../../observable-plot-generator/gridModel';
import { categoryValueKey } from '../../../../observable-plot-generator/utils/categoryColors';
import type { Field } from '../../../../types';
import type { CategoryAxisActions } from '../../../../utils/categoryAxisActions';
import { getResultColumnName } from '../../../../utils/fieldUtils';
import CategoryPopups, { type MenuPosition } from '../CategoryPopups';
import {
  CategorySelectionContext,
  nextCategorySelection,
  useCategorySelection,
  type CategorySelectMode,
  type CategorySelectionStore,
} from '../categorySelection';
import { useCategoryDrag } from '../hooks/useCategoryDrag';
import { facetValueFormatOf } from '../utils/facetLabelUtils';
import { buildHierarchicalHeaderSegments, type HierarchicalHeaderSegment } from '../utils/hierarchicalHeaderUtils';
import FacetValueLevel, { type FacetValueLevelProps } from './FacetValueLevel';

interface FacetLevelProps extends Pick<FacetValueLevelProps, 'axis' | 'levelIdx' | 'valuesStyle' | 'defaultOrientation' | 'cellStyle'> {
  level: GridHeaderLevel;
  orderedTuples: any[][];
  /** Cell tracks contributed by each tuple along the header axis. */
  baseSpan: number;
  actions?: CategoryAxisActions;
  /** Opens the style popover of the level. */
  onEditStyle: (event: { currentTarget: HTMLElement }, levelIdx: number, label: string) => void;
}

interface SelectableLevelProps extends Omit<FacetLevelProps, 'actions' | 'baseSpan'> {
  field: Field;
  segments: HierarchicalHeaderSegment[];
  actions: CategoryAxisActions;
  store: CategorySelectionStore;
}

const FacetLevel: React.FC<FacetLevelProps> = ({ actions, baseSpan, ...props }) => {
  const { level, levelIdx, orderedTuples, onEditStyle, ...cells } = props;
  const store = useContext(CategorySelectionContext);
  const segments = useMemo(
    () => buildHierarchicalHeaderSegments(orderedTuples, levelIdx, baseSpan, 1),
    [orderedTuples, levelIdx, baseSpan],
  );
  if (store && actions && isCategoryField(level.field)) {
    return <SelectableLevel {...props} field={level.field} segments={segments} actions={actions} store={store} />;
  }
  return (
    <FacetValueLevel
      {...cells}
      levelIdx={levelIdx}
      field={level.field}
      segments={segments}
      onClick={(event, { value }) => onEditStyle(event, levelIdx, facetValueFormatOf(level.values, level.field)(value))}
    />
  );
};

const SelectableLevel: React.FC<SelectableLevelProps> = ({
  level,
  levelIdx,
  field,
  segments,
  orderedTuples,
  actions,
  store,
  onEditStyle,
  ...cells
}) => {
  const axis = cells.axis === 'cols' ? 'x' : 'y';
  const formatValue = useMemo(() => facetValueFormatOf(level.values, field), [level.values, field]);
  const fieldKey = getResultColumnName(field);
  const { isTablet } = useTabletUi();
  const [source] = useState(() => ({}));
  const [menuPosition, setMenuPosition] = useState<MenuPosition | null>(null);
  /** The header used last: the bar and the style popover open there. */
  const [active, setActive] = useState<HierarchicalHeaderSegment | null>(null);
  const cellsRef = useRef(new Map<number, HTMLElement>());
  const selection = useCategorySelection(store, fieldKey);
  const selectedKeys = useMemo(() => new Set(selection?.values.map(categoryValueKey)), [selection]);

  const elementOf = (segment: HierarchicalHeaderSegment | null) =>
    (segment ? cellsRef.current.get(segment.firstTupleIndex) : undefined);
  const nextSelection = ({ value }: HierarchicalHeaderSegment, mode: CategorySelectMode) =>
    nextCategorySelection(store.get(), { fieldKey, value, axisValues: level.values, mode, source });
  const select = (segment: HierarchicalHeaderSegment, mode: CategorySelectMode) => {
    store.set(nextSelection(segment, mode));
    setActive(segment);
  };

  /** Headers with the same parent have the same group. */
  const groupOf = ({ firstTupleIndex }: HierarchicalHeaderSegment) =>
    JSON.stringify(orderedTuples[firstTupleIndex].slice(0, levelIdx).map(categoryValueKey));
  const segmentsOf = (group: string) => segments.filter((segment) => groupOf(segment) === group);

  const { drag, startDrag } = useCategoryDrag({
    axis,
    store,
    actions,
    scaleOf: (group) => {
      const siblings = segmentsOf(group);
      const rects = siblings.flatMap((segment) => elementOf(segment)?.getBoundingClientRect() ?? []);
      if (rects.length === 0 || rects.length < siblings.length) return null;
      const [first, last] = [rects[0], rects[rects.length - 1]];
      return {
        info: { field, values: siblings.map(({ value }) => value) },
        rect: new DOMRect(first.left, first.top, last.right - first.left, last.bottom - first.top),
        gapAt: (client) => rects.filter((rect) =>
          (axis === 'x' ? rect.left + rect.right : rect.top + rect.bottom) / 2 < client).length,
      };
    },
  });

  const handleClick = (event: React.MouseEvent, segment: HierarchicalHeaderSegment) => {
    // A finger has no modifier keys, so every tap adds or removes a value.
    const mode = event.shiftKey ? 'range' : event.ctrlKey || event.metaKey || isTablet ? 'toggle' : 'single';
    select(segment, mode);
  };

  const handleContextMenu = (event: React.MouseEvent, segment: HierarchicalHeaderSegment) => {
    event.preventDefault();
    event.stopPropagation();
    select(segment, 'context');
    setMenuPosition({ top: event.clientY, left: event.clientX });
  };

  const siblings = drag && drag.dropsAt !== null ? segmentsOf(drag.group) : [];
  const dropsAt = drag?.dropsAt ?? 0;
  // After sorting, the header is somewhere else.
  const activeKey = active && categoryValueKey(active.value);
  const activeSegment = active && !segments.includes(active)
    ? segments.find(({ value }) => categoryValueKey(value) === activeKey) ?? null
    : active;
  const activeElement = elementOf(activeSegment);
  const showsBar = isTablet && selection?.source === source && activeElement !== undefined;

  return (
    <>
      <FacetValueLevel
        {...cells}
        levelIdx={levelIdx}
        field={field}
        segments={segments}
        selectedKeys={selectedKeys}
        dropLine={siblings.length > 0
          ? { segment: siblings[Math.min(dropsAt, siblings.length - 1)], behind: dropsAt >= siblings.length }
          : undefined}
        onCell={({ firstTupleIndex }, element) => {
          if (element) cellsRef.current.set(firstTupleIndex, element);
          else cellsRef.current.delete(firstTupleIndex);
        }}
        onPointerDown={(event, segment) => startDrag(event, nextSelection(segment, 'context')!, groupOf(segment))}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
      />
      <CategoryPopups
        info={{ field, values: level.values }}
        axis={axis}
        selection={selection}
        store={store}
        actions={actions}
        menuPosition={menuPosition}
        onMenuChange={setMenuPosition}
        bar={showsBar ? {
          placement: axis === 'x' ? 'bottom' : 'right',
          anchorRect: () => activeElement.getBoundingClientRect(),
        } : null}
        drag={drag}
        labelOf={formatValue}
        onEditLabels={activeSegment && activeElement
          ? () => onEditStyle({ currentTarget: activeElement }, levelIdx, formatValue(activeSegment.value))
          : undefined}
      />
    </>
  );
};

export default FacetLevel;
