// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { render, screen } from '@testing-library/react';
import ChipWithTooltip from './ChipWithTooltip';
import type { Field } from '../../../types';

jest.mock('../../../hooks/useFieldDisplayName', () => ({
  useFieldDisplayName: () => (field: Field) => field.columnName,
}));

const sales: Field = {
  id: 's', columnName: 'sales', type: 'measure', flavour: 'continuous', dataType: 'float', aggregation: 'sum',
};

test('the label follows the table calculation', () => {
  const chip = (field: Field) => (
    <ChipWithTooltip
      field={field}
      source="Y_AXIS"
      onContextMenu={jest.fn()}
      onDragStart={jest.fn()}
      onDragEnd={jest.fn()}
      isDragging={false}
    />
  );
  const { rerender } = render(chip(sales));
  expect(screen.queryByText(/rank/)).toBeNull();

  rerender(chip({ ...sales, windowCalc: 'rank' }));
  expect(screen.getByText(/sales \(sum\) rank/)).toBeInTheDocument();
});
