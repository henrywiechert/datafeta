// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { render, screen } from '@testing-library/react';
import TableRowsNotice from './TableRowsNotice';

test('shows why the query failed', () => {
  render(<TableRowsNotice error="Binder Error" skipsMeasureFilters />);
  expect(screen.getByRole('alert')).toHaveTextContent('The rows could not be loaded: Binder Error');
});

test('says that filters on aggregated values do not apply to rows', () => {
  render(<TableRowsNotice error={null} skipsMeasureFilters />);
  expect(screen.getByRole('alert')).toHaveTextContent(/aggregated values .* not applied/);
});

test('shows why the export failed, while the rows stay valid', () => {
  render(<TableRowsNotice error={null} skipsMeasureFilters exportError="Out of memory" />);
  expect(screen.getByRole('alert')).toHaveTextContent('The export failed: Out of memory');
});

test('is empty otherwise', () => {
  const { container } = render(<TableRowsNotice error={null} skipsMeasureFilters={false} />);
  expect(container).toBeEmptyDOMElement();
});
