// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { render, fireEvent, screen, act } from '@testing-library/react';
import MapParametersSection from './MapParametersSection';
import type { Field } from '../../../types';
import { registerShapeSet, removeShapeSet, listShapeSets } from '../../../utils/mapShapeSets';
import { buildShapeSet, parseShapes } from '../../../utils/shapeImport';

jest.mock('./ShapeSetDialog', () => ({
  __esModule: true,
  default: ({ values }: any) => (
    <div>
      <span>shape dialog</span>
      <span data-testid="dialog-values">{values.join(',')}</span>
    </div>
  ),
}));

const mockDispatch = jest.fn();
const mockSetField = jest.fn();
const mockRecordUndoPoint = jest.fn();
const mockUseMapRegionLayer = jest.fn();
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
jest.mock('../../../hooks/useShelfActions', () => ({
  useShelfActions: () => ({ setField: mockSetField }),
}));
jest.mock('../ChartArea/hooks/useMapRegionLayer', () => ({
  useMapRegionLayer: (props: any) => mockUseMapRegionLayer(props),
}));
jest.mock('../../../hooks/useRecordUndoPoint', () => ({
  useRecordUndoPoint: () => mockRecordUndoPoint,
}));
// The drop zones themselves need the drag-and-drop contexts: stand-ins show their field and remove it.
jest.mock('./ColorFieldControl', () => ({
  __esModule: true,
  default: ({ field, emptyMessage, onRemove, onSchemeChange }: any) => (
    <div>
      <span>{field ? `Fill by: ${field.columnName}` : emptyMessage}</span>
      {field && <button onClick={() => onRemove([field.id])}>remove fill field</button>}
      <button onClick={() => onSchemeChange('greens')}>fill scheme greens</button>
    </div>
  ),
}));
jest.mock('./RegionFieldControl', () => ({
  __esModule: true,
  default: ({ field, onRemove }: any) => (
    <div>
      <span>{field ? `Regions: ${field.columnName}` : 'Regions (empty)'}</span>
      {field && <button onClick={() => onRemove([field.id])}>remove region field</button>}
    </div>
  ),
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

const country = field('country');
const withShelves = (xAxisFields: Field[], yAxisFields: Field[], map: object = {}, regionField: Field | null = null) => {
  mockState = { xAxisFields, yAxisFields, chartTypeParams: { map }, regionField, regionFillField: null };
};

describe('MapParametersSection', () => {
  beforeEach(() => {
    mockDispatch.mockClear();
    mockRecordUndoPoint.mockClear();
    mockUseMapRegionLayer.mockReset();
    mockUseMapRegionLayer.mockReturnValue(null);
  });

  it('shows the grouping controls for a point map, and an empty Regions shelf', () => {
    withShelves([lon], [lat]);
    render(<MapParametersSection />);
    expect(screen.getByText('Group by')).toBeInTheDocument();
    expect(screen.getByText('Regions (empty)')).toBeInTheDocument();
    expect(screen.queryByText('Countries')).not.toBeInTheDocument();
  });

  it('shows the region level for a field on the Regions shelf, and sets it', () => {
    withShelves([], [], {}, country);
    render(<MapParametersSection />);
    expect(screen.getByText('Regions: country')).toBeInTheDocument();
    expect(screen.queryByText('Group by')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('States'));
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'UPDATE_MAP_PARAMS', payload: { regionLevel: 'admin1' } });
  });

  it('a discrete field on X/Y is not a region field', () => {
    withShelves([country], []);
    render(<MapParametersSection />);
    expect(screen.queryByText('Countries')).not.toBeInTheDocument();
  });

  it('shows the region level and the grouping when both lon/lat and a region field are set', () => {
    withShelves([lon], [lat], {}, country);
    render(<MapParametersSection />);
    expect(screen.getByText('Countries')).toBeInTheDocument();
    expect(screen.getByText('Group by')).toBeInTheDocument();
  });

  it('removes the region field with an undo point', () => {
    withShelves([], [], {}, country);
    render(<MapParametersSection />);
    fireEvent.click(screen.getByText('remove region field'));
    expect(mockRecordUndoPoint).toHaveBeenCalled();
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'REMOVE_REGION_FIELD' });
  });

  it('offers Fill by only for points on regions; a choropleth fills by Color', () => {
    withShelves([lon], [lat], {}, country);
    const { unmount } = render(<MapParametersSection />);
    expect(screen.getByText('Fill regions by')).toBeInTheDocument();
    unmount();
    withShelves([], [], {}, country);
    render(<MapParametersSection />);
    expect(screen.queryByText('Fill regions by')).not.toBeInTheDocument();
  });

  it('removes the fill field and changes its scheme with undo points', () => {
    withShelves([lon], [lat], {}, country);
    mockState.regionFillField = field('pop', { type: 'measure', flavour: 'continuous' });
    render(<MapParametersSection />);
    expect(screen.getByText('Fill by: pop')).toBeInTheDocument();
    fireEvent.click(screen.getByText('remove fill field'));
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'REMOVE_REGION_FILL_FIELD' });
    fireEvent.click(screen.getByText('fill scheme greens'));
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'UPDATE_REGION_FILL_STYLE', payload: { regionFillScheme: 'greens' } });
    expect(mockRecordUndoPoint).toHaveBeenCalledTimes(2);
  });

  describe('own shapes', () => {
    const set = buildShapeSet(
      parseShapes(JSON.stringify({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', properties: { c: 'A' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } }],
      })),
      { name: 'Areas', source: '', codeProperty: 'c', nameProperty: null },
    );
    afterEach(() => act(() => listShapeSets().forEach((loaded) => removeShapeSet(loaded.id))));

    it('opens the load dialog when no shapes are loaded', async () => {
      withShelves([], [], {}, country);
      render(<MapParametersSection />);
      fireEvent.click(screen.getByText('Own shapes'));
      expect(await screen.findByText('shape dialog')).toBeInTheDocument();
      expect(mockDispatch).not.toHaveBeenCalled();
    });

    it('checks the shapes against the main rows on a choropleth', async () => {
      withShelves([], [], {}, country);
      mockState.queryResult = { rows: [{ country: 'Germany' }, { country: 'France' }, { country: 'Germany' }] };
      render(<MapParametersSection />);
      fireEvent.click(screen.getByText('Own shapes'));
      expect((await screen.findByTestId('dialog-values')).textContent).toBe('Germany,France');
      expect(mockUseMapRegionLayer.mock.calls.every(([props]) => props.layer === undefined)).toBe(true);
    });

    it('queries the region values on a points map, whose main rows do not hold them', async () => {
      withShelves([lon], [lat], {}, country);
      mockState.queryResult = { rows: [{ lon: 1, lat: 2 }] };
      mockUseMapRegionLayer.mockImplementation(({ layer }: any) =>
        (layer ? { status: 'ready', rows: [{ country: 'Spain' }, { country: 'Italy' }] } : null));
      render(<MapParametersSection />);
      // Nothing is queried before the dialog opens.
      expect(mockUseMapRegionLayer.mock.calls.every(([props]) => props.layer === undefined)).toBe(true);

      fireEvent.click(screen.getByText('Own shapes'));
      expect((await screen.findByTestId('dialog-values')).textContent).toBe('Spain,Italy');
      expect(mockUseMapRegionLayer).toHaveBeenLastCalledWith(expect.objectContaining({
        layer: { coordinateColumns: ['lon', 'lat'], regionField: country, colorField: null, xFacetFields: [], yFacetFields: [] },
      }));
    });

    it('uses a loaded set at once', () => {
      registerShapeSet(set);
      withShelves([], [], {}, country);
      render(<MapParametersSection />);
      fireEvent.click(screen.getByText('Own shapes'));
      expect(mockDispatch).toHaveBeenCalledWith({ type: 'UPDATE_MAP_PARAMS', payload: { regionLevel: 'custom', shapeSetId: set.id } });
    });

    it('removing the only set goes back to auto', () => {
      registerShapeSet(set);
      withShelves([], [], { regionLevel: 'custom', shapeSetId: set.id }, country);
      render(<MapParametersSection />);
      fireEvent.click(screen.getByText('Remove'));
      expect(listShapeSets()).toHaveLength(0);
      expect(mockDispatch).toHaveBeenCalledWith({ type: 'UPDATE_MAP_PARAMS', payload: { regionLevel: 'auto', shapeSetId: null } });
    });
  });
});
