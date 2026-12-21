// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { SINGLE_FIELD_KEYS } from '../utils/encodingFields';
import { isSingleFieldShelfId, SINGLE_FIELD_SHELVES, singleFieldShelf, singleFieldZoneMap } from './shelves';

describe('SINGLE_FIELD_SHELVES', () => {
  it('has one shelf for every single-field state key', () => {
    expect(SINGLE_FIELD_SHELVES.map((entry) => entry.key).sort()).toEqual([...SINGLE_FIELD_KEYS].sort());
  });

  it('has unique shelf ids and zones', () => {
    expect(new Set(SINGLE_FIELD_SHELVES.map((entry) => entry.shelf)).size).toBe(SINGLE_FIELD_SHELVES.length);
    expect(new Set(SINGLE_FIELD_SHELVES.map((entry) => entry.zone)).size).toBe(SINGLE_FIELD_SHELVES.length);
  });

  it('looks a shelf up by id and tells other shelves apart', () => {
    expect(singleFieldShelf('background').key).toBe('facetBackgroundField');
    expect(isSingleFieldShelfId('event')).toBe(true);
    expect(isSingleFieldShelfId('tooltip')).toBe(false);
  });

  it('maps every zone to a value', () => {
    const shelfByZone = singleFieldZoneMap((entry) => entry.shelf);
    expect(shelfByZone.EVENT_ZONE).toBe('event');
    expect(Object.keys(shelfByZone)).toHaveLength(SINGLE_FIELD_SHELVES.length);
  });
});
