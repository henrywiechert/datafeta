// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Registry of the single-field shelves: the drop zones that hold one Field or
 * none (color, size, shape, ...).
 *
 * The plumbing every such shelf needs reads this list, so a new shelf is
 * registered here once: its drag source (`DragSource`), its entry in the
 * tablet tap-to-assign menu (`FieldAssignShelf`, `ShelfAssignMenu`,
 * `useAssignToShelf`), setting its field (`useShelfActions().setField`) and
 * removing it when its chip is dragged out (`useDragDrop().handleRemoveFromShelf`,
 * the zone removers of `VisualizationPage`).
 *
 * Not covered, still added per shelf: its state key and reducer cases
 * (VisualizationContext), its channel (`useChannels`), its entry in
 * `ENCODING_FIELDS` or `LAYER_FIELD_KEYS` (utils/encodingFields) and its
 * drop-zone control.
 *
 * - `shelf`: the id used by the tap-to-assign menu and the shelf actions.
 * - `zone`: the drag source of a chip on this shelf.
 * - `key`: the field's key in VisualizationState.
 * - `label`: the shelf's name in the tap-to-assign menu.
 * - `discreteOnly`: the shelf takes no continuous field.
 * - `setAction` / `removeAction`: the reducer actions that set and clear it.
 *
 * Order is the order in the tap-to-assign menu.
 */
export const SINGLE_FIELD_SHELVES = [
  { shelf: 'color', zone: 'COLOR_ZONE', key: 'colorField', label: 'Color', discreteOnly: false, setAction: 'SET_COLOR_FIELD', removeAction: 'REMOVE_COLOR_FIELD' },
  { shelf: 'size', zone: 'SIZE_ZONE', key: 'sizeField', label: 'Size', discreteOnly: false, setAction: 'SET_SIZE_FIELD', removeAction: 'REMOVE_SIZE_FIELD' },
  { shelf: 'shape', zone: 'SHAPE_ZONE', key: 'shapeField', label: 'Shape', discreteOnly: true, setAction: 'SET_SHAPE_FIELD', removeAction: 'REMOVE_SHAPE_FIELD' },
  { shelf: 'lineStyle', zone: 'LINE_STYLE_ZONE', key: 'lineStyleField', label: 'Line style', discreteOnly: true, setAction: 'SET_LINE_STYLE_FIELD', removeAction: 'REMOVE_LINE_STYLE_FIELD' },
  { shelf: 'region', zone: 'REGION_ZONE', key: 'regionField', label: 'Regions (map)', discreteOnly: true, setAction: 'SET_REGION_FIELD', removeAction: 'REMOVE_REGION_FIELD' },
  { shelf: 'regionFill', zone: 'REGION_FILL_ZONE', key: 'regionFillField', label: 'Region fill (map)', discreteOnly: false, setAction: 'SET_REGION_FILL_FIELD', removeAction: 'REMOVE_REGION_FILL_FIELD' },
  { shelf: 'event', zone: 'EVENT_ZONE', key: 'eventField', label: 'Events', discreteOnly: true, setAction: 'SET_EVENT_FIELD', removeAction: 'REMOVE_EVENT_FIELD' },
  { shelf: 'background', zone: 'BACKGROUND_ZONE', key: 'facetBackgroundField', label: 'Background', discreteOnly: true, setAction: 'SET_FACET_BACKGROUND_FIELD', removeAction: 'REMOVE_FACET_BACKGROUND_FIELD' },
] as const;

export type SingleFieldShelf = (typeof SINGLE_FIELD_SHELVES)[number];
export type SingleFieldShelfId = SingleFieldShelf['shelf'];
export type SingleFieldZone = SingleFieldShelf['zone'];

const SHELF_BY_ID = Object.fromEntries(
  SINGLE_FIELD_SHELVES.map((entry) => [entry.shelf, entry]),
) as Record<SingleFieldShelfId, SingleFieldShelf>;

export function isSingleFieldShelfId(shelf: string): shelf is SingleFieldShelfId {
  return Object.prototype.hasOwnProperty.call(SHELF_BY_ID, shelf);
}

export function singleFieldShelf(shelf: SingleFieldShelfId): SingleFieldShelf {
  return SHELF_BY_ID[shelf];
}

/** A value per single-field zone, e.g. to fill a record keyed by drag source. */
export function singleFieldZoneMap<T>(toValue: (entry: SingleFieldShelf) => T): Record<SingleFieldZone, T> {
  return Object.fromEntries(
    SINGLE_FIELD_SHELVES.map((entry) => [entry.zone, toValue(entry)]),
  ) as Record<SingleFieldZone, T>;
}
