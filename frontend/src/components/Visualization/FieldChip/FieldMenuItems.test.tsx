// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import FieldMenuItems from './FieldMenuItems';
import { getDefaultFieldMenuConfig } from './fieldMenuConfig';
import { DataSourceProvider } from '../../../contexts/DataSourceContext';
import { DragSource, Field } from '../../../types';
import { VisualizationContext } from '../../../contexts/VisualizationContext';
import { initialState } from '../../../contexts/VisualizationContext/initialState';

const amount: Field = { id: 'f1', columnName: 'amount', type: 'measure', flavour: 'continuous', dataType: 'float' };

const setup = (field: Partial<Field> = {}, source: DragSource = 'AVAILABLE_FIELDS', selectedFields: Field[] = []) => {
  const handlers = { onCreateBins: jest.fn(), onRequestClose: jest.fn() };
  render(
    <DataSourceProvider>
      <FieldMenuItems
        field={{ ...amount, ...field }}
        source={source}
        onUpdate={jest.fn()}
        selectedFields={selectedFields}
        menuConfig={getDefaultFieldMenuConfig(source)}
        {...handlers}
      />
    </DataSourceProvider>
  );
  return handlers;
};

it('creates bins of a numeric field and closes the menu', () => {
  const { onCreateBins, onRequestClose } = setup();
  fireEvent.click(screen.getByText('Create Bins...'));
  expect(onCreateBins).toHaveBeenCalledWith(amount);
  expect(onRequestClose).toHaveBeenCalled();
});

it.each<{ name: string; field?: Partial<Field>; source?: DragSource; selectedFields?: Field[] }>([
  { name: 'text', field: { dataType: 'string' } },
  { name: 'a calculated column', field: { is_virtual: true } },
  { name: 'Measure Values', field: { isSynthetic: true, syntheticType: 'MeasureValues' } },
  { name: 'a field on an axis', source: 'X_AXIS' },
  { name: 'several fields', selectedFields: [amount, { ...amount, id: 'f2' }] },
])('offers no bins for $name', ({ field, source, selectedFields }) => {
  setup(field, source, selectedFields);
  expect(screen.queryByText('Create Bins...')).not.toBeInTheDocument();
});

describe('text style of a Label field', () => {
  const region: Field = { id: 'r', columnName: 'region', type: 'dimension', flavour: 'discrete', dataType: 'string' };

  const renderLabelMenu = (state: object, field: Partial<Field> = {}) => {
    const onUpdate = jest.fn();
    render(
      <DataSourceProvider>
        <VisualizationContext.Provider value={{ state: { ...initialState, ...state }, dispatch: jest.fn() } as any}>
          <FieldMenuItems
            field={{ ...amount, ...field }}
            source="LABEL_ZONE"
            onUpdate={onUpdate}
            menuConfig={getDefaultFieldMenuConfig('LABEL_ZONE')}
          />
        </VisualizationContext.Provider>
      </DataSourceProvider>
    );
    return onUpdate;
  };

  it('switches bold and italic on and off in a table', () => {
    const onUpdate = renderLabelMenu({ yAxisFields: [region] }, { labelItalic: true });
    fireEvent.mouseEnter(screen.getByText(/^Text Style/));

    fireEvent.click(screen.getByText('Bold'));
    expect(onUpdate).toHaveBeenLastCalledWith({ labelBold: true });
    fireEvent.click(screen.getByText(/^Italic/));
    expect(onUpdate).toHaveBeenLastCalledWith({ labelItalic: undefined });
  });

  it('is not offered in other chart types, which write all Label fields into one text', () => {
    renderLabelMenu({ yAxisFields: [region], globalChartType: 'bar' });
    expect(screen.queryByText(/^Text Style/)).not.toBeInTheDocument();
  });
});
