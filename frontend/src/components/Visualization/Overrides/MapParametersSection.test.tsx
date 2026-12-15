// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react';
import MapParametersSection from './MapParametersSection';
import type { Field } from '../../../types';

const mockDispatch = jest.fn();
let mockState: any;

jest.mock('../../../contexts/VisualizationContext', () => ({
  useVisualizationContext: () => ({ state: mockState, dispatch: mockDispatch }),
}));
jest.mock('../../../contexts/AppConfigContext', () => ({
  useAppConfig: () => ({ appConfig: { mapTiles: null } }),
}));
jest.mock('../../../contexts/DataSourceContext/useDataSource', () => ({
  useDataSource: () => ({ dataSource: { virtualColumns: [] } }),
}));

const field = (columnName: string, extra: Partial<Field> = {}): Field => ({
  id: `${columnName}-id`,
  columnName,
  type: 'dimension',
  flavour: 'discrete',
  dataType: 'string',
  ...extra,
});
const lon = field('lon', { flavour: 'continuous', dataType: 'float' });
const lat = field('lat', { flavour: 'continuous', dataType: 'float' });

const withShelves = (xAxisFields: Field[], yAxisFields: Field[], map: object = {}) => {
  mockState = { xAxisFields, yAxisFields, chartTypeParams: { map } };
};

describe('MapParametersSection', () => {
  beforeEach(() => mockDispatch.mockClear());

  it('shows the grouping controls for a point map', () => {
    withShelves([lon], [lat]);
    render(<MapParametersSection />);
    expect(screen.getByText('Group by')).toBeInTheDocument();
    expect(screen.queryByText('Countries')).not.toBeInTheDocument();
  });

  it('shows the region level for a choropleth, and sets it', () => {
    withShelves([field('country')], []);
    render(<MapParametersSection />);
    expect(screen.queryByText('Group by')).not.toBeInTheDocument();
    expect(screen.queryByText('Regions from')).not.toBeInTheDocument(); // one candidate only
    fireEvent.click(screen.getByText('States'));
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'UPDATE_MAP_PARAMS', payload: { regionLevel: 'admin1' } });
  });

  it('lets the user pick the region field among several', () => {
    withShelves([field('product'), field('country')], [field('year', { dataType: 'integer' })]);
    render(<MapParametersSection />);
    const picked = screen.getByRole('button', { name: 'country' });
    expect(picked).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'product' }));
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'UPDATE_MAP_PARAMS', payload: { regionField: 'product' } });
  });
});
