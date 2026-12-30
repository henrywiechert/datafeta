// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useEffect, useMemo } from 'react';
import ReactDOM from 'react-dom';
import { CustomTooltip } from '../CustomTooltip/CustomTooltip';
import { useChartTooltip } from '../../../hooks/useChartTooltip';
import { useFullscreenPortalTarget } from '../../../hooks/useFullscreenPortalTarget';
import { useTooltipPreferencesStore } from '../../../stores/tooltipPreferencesStore';
import { TooltipField } from '../../../types';
import { GridCellModel, GridResultModel } from '../../../observable-plot-generator/gridModel';

/** Set on a table cell's element: the id of its cell, which the tooltip looks its fields up by. */
export const TABLE_CELL_ID_ATTRIBUTE = 'data-table-cell-id';

interface TableCellTooltipProps {
  /** The element that holds the cells. */
  containerRef: React.RefObject<HTMLElement>;
  cells: GridCellModel[];
  config?: GridResultModel['tableTooltip'];
}

/**
 * The tooltip of the table cells: shown on hover, pinned by a click, as on
 * chart marks. One tooltip and one set of listeners for the whole table, on
 * the element that holds the cells: its state lives here, so moving the mouse
 * re-renders this component and not the cells.
 */
const TableCellTooltip: React.FC<TableCellTooltipProps> = ({ containerRef, cells, config }) => {
  const portalTarget = useFullscreenPortalTarget();
  const { tooltip, showTooltip, hideTooltip, updatePosition, pinTooltip, unpinTooltip, pinnedRef } = useChartTooltip();

  const fieldsByCellId = useMemo(() => {
    const map = new Map<string, TooltipField[]>();
    for (const cell of cells) {
      if (cell.content.kind !== 'table-cell') continue;
      const fields = cell.content.tooltipFields;
      if (fields && fields.length > 0) map.set(cell.id, fields);
    }
    return map;
  }, [cells]);

  // Another page or another result: what a pinned tooltip says is gone.
  // The cleanup runs when the cells change (and on unmount).
  useEffect(() => unpinTooltip, [fieldsByCellId, unpinTooltip]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const hoverDisabled = () => useTooltipPreferencesStore.getState().hoverDisabled;
    const cellIdOf = (target: EventTarget | null): string | null => {
      const el = target instanceof Element ? target.closest(`[${TABLE_CELL_ID_ATTRIBUTE}]`) : null;
      const id = el && container.contains(el) ? el.getAttribute(TABLE_CELL_ID_ATTRIBUTE) : null;
      return id !== null && fieldsByCellId.has(id) ? id : null;
    };

    let hoveredId: string | null = null;
    let frame: number | null = null;
    let pending = { x: 0, y: 0 };
    /** The click that pinned a tooltip, which the document listener must not take as a click outside. */
    let pinningClick: Event | null = null;

    const dismiss = () => {
      hoveredId = null;
      if (pinnedRef.current) unpinTooltip();
      else hideTooltip();
    };

    const handleOver = (e: MouseEvent) => {
      if (pinnedRef.current) return;
      // Alt/Option is the zoom modifier, as on chart marks.
      const id = hoverDisabled() || e.altKey ? null : cellIdOf(e.target);
      if (id === hoveredId) return;
      hoveredId = id;
      if (id === null) hideTooltip();
      else showTooltip(e.clientX, e.clientY, fieldsByCellId.get(id)!);
    };

    const handleMove = (e: MouseEvent) => {
      if (pinnedRef.current || hoveredId === null) return;
      pending = { x: e.clientX, y: e.clientY };
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        updatePosition(pending.x, pending.y);
      });
    };

    const handleLeave = () => {
      if (pinnedRef.current) return;
      hoveredId = null;
      hideTooltip();
    };

    const handleClick = (e: MouseEvent) => {
      const id = cellIdOf(e.target);
      if (id === null) return;
      pinningClick = e;
      hoveredId = id;
      showTooltip(e.clientX, e.clientY, fieldsByCellId.get(id)!);
      pinTooltip();
    };

    const handleDocumentClick = (e: MouseEvent) => {
      if (e === pinningClick) return;
      const target = e.target instanceof Element ? e.target : null;
      if (pinnedRef.current && target?.closest('.custom-tooltip--pinned')) return;
      dismiss();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };

    container.addEventListener('mouseover', handleOver);
    container.addEventListener('mousemove', handleMove);
    container.addEventListener('mouseleave', handleLeave);
    container.addEventListener('click', handleClick);
    document.addEventListener('click', handleDocumentClick);
    // A scrolled table moves under the tooltip: its position no longer points at the cell.
    document.addEventListener('scroll', dismiss, true);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('blur', dismiss);

    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      container.removeEventListener('mouseover', handleOver);
      container.removeEventListener('mousemove', handleMove);
      container.removeEventListener('mouseleave', handleLeave);
      container.removeEventListener('click', handleClick);
      document.removeEventListener('click', handleDocumentClick);
      document.removeEventListener('scroll', dismiss, true);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('blur', dismiss);
    };
  }, [containerRef, fieldsByCellId, showTooltip, hideTooltip, updatePosition, pinTooltip, unpinTooltip, pinnedRef]);

  if (!portalTarget) return null;
  return ReactDOM.createPortal(
    <CustomTooltip
      x={tooltip.x}
      y={tooltip.y}
      fields={tooltip.fields}
      visible={tooltip.visible}
      pinned={tooltip.pinned}
      onUnpin={unpinTooltip}
      onFilterAction={config?.onFilterAction}
      linkColumns={config?.linkColumns}
    />,
    portalTarget,
  );
};

export default TableCellTooltip;
