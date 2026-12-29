// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import FieldMenuItems from './FieldMenuItems';
import { getDefaultFieldMenuConfig } from './fieldMenuConfig';
import { DataSourceProvider } from '../../../contexts/DataSourceContext';
import { DragSource, Field } from '../../../types';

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
