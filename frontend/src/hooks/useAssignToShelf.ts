// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Field, DragSource } from '../types';
import type { FieldAssignApi, FieldAssignShelf } from '../contexts/FieldAssignContext';
import { resolveSingleEncodingDropField } from '../utils/singleEncodingZone';
import { isSingleFieldShelfId, singleFieldShelf } from '../types/shelves';
import { useShelfActions } from './useShelfActions';
import { useVisualizationContext } from '../contexts/VisualizationContext';
import { isEffectiveTableChart } from '../utils/effectiveChartType';
import type { useDragDrop } from './useDragDrop';

type DropHandlers = Pick<
  ReturnType<typeof useDragDrop>,
  'handleAxisDrop' | 'handleFilterDrop' | 'handleTableColumnsDrop'
>;

/**
 * Tablet tap-to-assign: maps a shelf choice to the same handlers a desktop drop
 * reaches. Encoding shelves apply the Properties drop-zone field resolution,
 * then commit via useShelfActions.
 */
export function useAssignToShelf({
  handleAxisDrop,
  handleFilterDrop,
  handleTableColumnsDrop,
}: DropHandlers): FieldAssignApi['assignToShelf'] {
  const shelfActions = useShelfActions();
  const { state } = useVisualizationContext();
  const tableChart = isEffectiveTableChart(state);

  return useCallback((
    shelf: FieldAssignShelf,
    field: Field,
    source: DragSource,
  ) => {
    const copy = (): Field => ({ ...field, id: uuidv4() });

    if (isSingleFieldShelfId(shelf)) {
      const { zone, discreteOnly } = singleFieldShelf(shelf);
      // In a table the Background field fills the cells and may be a measure.
      const takesMeasure = shelf === 'background' && tableChart && field.type === 'measure';
      const resolved = resolveSingleEncodingDropField({
        field,
        source,
        zoneSource: zone,
        requiredFlavour: discreteOnly && !takesMeasure ? 'discrete' : undefined,
      });
      if (resolved) shelfActions.setField(shelf, resolved);
      return;
    }

    switch (shelf) {
      case 'x':
        handleAxisDrop('x', field, source);
        break;
      case 'y':
        handleAxisDrop('y', field, source);
        break;
      case 'filter':
        handleFilterDrop(field, source);
        break;
      case 'table':
        handleTableColumnsDrop(field, source);
        break;
      case 'label':
        shelfActions.addLabelField(copy());
        break;
      case 'tooltip':
        shelfActions.addTooltipField(copy());
        break;
      case 'measureGroup':
        shelfActions.addMeasureGroupMembers([field]);
        break;
      default:
        break;
    }
  }, [handleAxisDrop, handleFilterDrop, handleTableColumnsDrop, shelfActions, tableChart]);
}
