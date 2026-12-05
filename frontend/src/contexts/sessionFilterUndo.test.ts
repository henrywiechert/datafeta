// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { applySessionFilterUndo, captureSessionFilterUndo } from './sessionFilterUndo';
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
});
