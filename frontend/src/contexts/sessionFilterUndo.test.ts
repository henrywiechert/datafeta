// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { applySessionFilterUndo, captureSessionFilterUndo, moveUndoStack } from './sessionFilterUndo';
import type { Field, FilterConfig } from '../types';

const region: Field = {
  id: 'region',
  columnName: 'region',
  type: 'dimension',
  flavour: 'discrete',
  dataType: 'string',
};

const kept: FilterConfig = {
  fieldId: 'region',
  columnName: 'region',
  type: 'discrete',
  selectedValues: ['North'],
  scope: 'session',
};

describe('session filter undo', () => {
  it('captures a missing filter as an empty delta', () => {
    expect(captureSessionFilterUndo('region', [], {}, {})).toEqual({
      fieldId: 'region',
      field: null,
      config: null,
    });
  });

  it('prefers the applied config over a draft', () => {
    const draft: FilterConfig = { ...kept, selectedValues: ['South'] };
    expect(captureSessionFilterUndo('region', [region], { region: kept }, { region: draft }).config)
      .toMatchObject({ selectedValues: ['North'] });
  });

  it('removes a filter that the click created', () => {
    const removeSessionFilterField = jest.fn();
    applySessionFilterUndo(
      { fieldId: 'region', field: null, config: null },
      {
        sessionFilterFields: [region],
        addSessionFilterField: jest.fn(),
        removeSessionFilterField,
        setAndApplySessionFilterConfiguration: jest.fn(),
      },
    );
    expect(removeSessionFilterField).toHaveBeenCalledWith('region');
  });

  it('puts an updated filter back without adding a second field', () => {
    const addSessionFilterField = jest.fn();
    const setAndApplySessionFilterConfiguration = jest.fn();
    applySessionFilterUndo(
      { fieldId: 'region', field: region, config: kept },
      {
        sessionFilterFields: [region],
        addSessionFilterField,
        removeSessionFilterField: jest.fn(),
        setAndApplySessionFilterConfiguration,
      },
    );
    expect(addSessionFilterField).not.toHaveBeenCalled();
    expect(setAndApplySessionFilterConfiguration).toHaveBeenCalledWith('region', kept);
  });

  it('recreates a filter that undo removed', () => {
    const addSessionFilterField = jest.fn();
    const setAndApplySessionFilterConfiguration = jest.fn();
    applySessionFilterUndo(
      { fieldId: 'region', field: region, config: kept },
      {
        sessionFilterFields: [],
        addSessionFilterField,
        removeSessionFilterField: jest.fn(),
        setAndApplySessionFilterConfiguration,
      },
    );
    expect(addSessionFilterField).toHaveBeenCalledWith(region);
    expect(setAndApplySessionFilterConfiguration).toHaveBeenCalledWith('region', kept);
  });

  it('undoes an action on several global filters in one step and hands all of them to redo', () => {
    const entries = [
      { fieldId: 'lon', field: null, config: null },
      { fieldId: 'lat', field: null, config: null },
    ];
    const state = { lon: 'lon now', lat: 'lat now' } as Record<string, string>;
    const applied: string[] = [];
    const pushed: any[] = [];
    moveUndoStack({
      pop: () => ({ xAxisFields: [], sessionFilterUndo: entries }) as any,
      push: (entry) => pushed.push(entry),
      getUndoableSnapshot: () => ({ xAxisFields: [] }) as any,
      dispatch: jest.fn(),
      bandThicknessScale: 1,
      sessionFilterUndo: {
        capture: (fieldIds) => fieldIds.map((fieldId) => ({ fieldId, field: null, config: { marker: state[fieldId] } as any })),
        apply: (undone) => undone.forEach((entry) => {
          applied.push(entry.fieldId);
          delete state[entry.fieldId];
        }),
      },
    });

    expect(applied).toEqual(['lon', 'lat']);
    // Captured before the undo changed them.
    expect(pushed[0].sessionFilterUndo.map((entry: any) => [entry.fieldId, entry.config.marker]))
      .toEqual([['lon', 'lon now'], ['lat', 'lat now']]);
  });
});
