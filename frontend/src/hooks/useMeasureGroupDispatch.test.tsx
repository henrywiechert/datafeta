// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { UndoRedoProvider } from '../contexts/UndoRedoContext';
import { VisualizationProvider, useVisualizationContext } from '../contexts/VisualizationContext';
import type { VisualizationAction } from '../contexts/VisualizationContext/types';
import type { Field } from '../types';
import { useMeasureGroupDispatch } from './useMeasureGroupDispatch';
import { useUndoRedo } from './useUndoRedo';

const measure = (id: string): Field => ({
  id, columnName: id, type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum',
});
const add = (id: string): VisualizationAction => ({ type: 'ADD_MEASURE_GROUP_MEMBER', payload: measure(id) });

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <VisualizationProvider>
    <UndoRedoProvider sheetId="sheet-1">{children}</UndoRedoProvider>
  </VisualizationProvider>
);

function setup() {
  const { result } = renderHook(() => {
    const { state, dispatch, getUndoableSnapshot } = useVisualizationContext();
    return { state, dispatch, getUndoableSnapshot, edit: useMeasureGroupDispatch(), history: useUndoRedo() };
  }, { wrapper });
  const step = (direction: 'undo' | 'redo') => act(() => {
    const { history, getUndoableSnapshot, dispatch } = result.current;
    const current = getUndoableSnapshot();
    const snapshot = history[direction]();
    if (!snapshot) return;
    dispatch({ type: 'RESTORE_UNDOABLE_STATE', payload: snapshot });
    (direction === 'undo' ? history.completeUndo : history.completeRedo)(current);
  });
  return {
    edit: (...actions: VisualizationAction[]) => act(() => result.current.edit(actions)),
    undo: () => step('undo'),
    redo: () => step('redo'),
    canUndo: () => result.current.history.canUndo,
    name: () => result.current.state.measureGroup.name,
    ids: () => result.current.state.measureGroup.members.map((m) => m.id),
  };
}

describe('useMeasureGroupDispatch', () => {
  it('undoes and redoes Clear', () => {
    const t = setup();
    t.edit(add('a'), add('b'));
    t.edit({ type: 'CLEAR_MEASURE_GROUP' });
    expect(t.ids()).toEqual([]);
    t.undo();
    expect(t.ids()).toEqual(['a', 'b']);
    t.redo();
    expect(t.ids()).toEqual([]);
  });

  it('undoes several added measures in one step', () => {
    const t = setup();
    t.edit(add('a'), add('b'));
    t.undo();
    expect(t.ids()).toEqual([]);
    expect(t.canUndo()).toBe(false);
  });

  it('undoes a rename', () => {
    const t = setup();
    const name = t.name();
    t.edit({ type: 'RENAME_MEASURE_GROUP', payload: 'Finance' });
    expect(t.name()).toBe('Finance');
    t.undo();
    expect(t.name()).toBe(name);
  });

  it('records nothing for an edit without effect', () => {
    const t = setup();
    t.edit({ type: 'CLEAR_MEASURE_GROUP' });
    t.edit({ type: 'RENAME_MEASURE_GROUP', payload: ' ' });
    expect(t.canUndo()).toBe(false);
  });
});
