// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { render, screen } from '@testing-library/react';
import SizeLegendPanel from './SizeLegendPanel';
import { Field } from '../../../types';

const region: Field = {
  id: 'region-id',
  columnName: 'region',
  type: 'dimension',
  flavour: 'discrete',
  dataType: 'string',
};

const sales: Field = {
  id: 'sales-id',
  columnName: 'sales',
  type: 'measure',
  flavour: 'continuous',
  dataType: 'float',
};

describe('SizeLegendPanel', () => {
  it('lists each discrete value with a glyph at its chart size', () => {
    const { container } = render(
      <SizeLegendPanel
        sizeField={region}
        queryResult={{ rows: [{ region: 'West' }, { region: 'East' }], columns: [] } as any}
        glyph="circle"
        sizeRange={[4, 20]}
        manualSize={10}
      />,
    );

    expect(screen.getByText('Size: region')).toBeInTheDocument();
    expect(screen.getByText('East')).toBeInTheDocument();
    expect(screen.getByText('West')).toBeInTheDocument();
    const radii = Array.from(container.querySelectorAll('circle')).map((c) => c.getAttribute('r'));
    expect(radii).toEqual(['4', '20']);
  });

  it('shows a continuous field as a sampled strip with min and max labels', () => {
    const { container } = render(
      <SizeLegendPanel
        sizeField={sales}
        queryResult={{ rows: [{ sales: 1000 }, { sales: 5000 }], columns: [] } as any}
        glyph="stroke"
        sizeRange={[2, 10]}
        manualSize={10}
      />,
    );

    // Labels follow the viewer's locale (1,000 or 1.000).
    expect(screen.getByText((1000).toLocaleString())).toBeInTheDocument();
    expect(screen.getByText((5000).toLocaleString())).toBeInTheDocument();
    const widths = Array.from(container.querySelectorAll('line')).map((l) => l.getAttribute('stroke-width'));
    expect(widths).toEqual(['2', '4', '6', '8', '10']);
  });

  it('writes the ends of a datetime range as dates', () => {
    const seen: Field = { id: 'seen-id', columnName: 'seen_at', type: 'dimension', flavour: 'continuous', dataType: 'datetime' };
    render(
      <SizeLegendPanel
        sizeField={seen}
        queryResult={{
          rows: [{ seen_at: new Date('2025-04-01T23:30:00Z') }, { seen_at: new Date('2025-04-03T08:00:00Z') }],
          columns: [],
        } as any}
        glyph="circle"
        sizeRange={[4, 20]}
        manualSize={10}
      />,
    );

    expect(screen.getByText('2025-04-01 23:30:00')).toBeInTheDocument();
    expect(screen.getByText('2025-04-03 08:00:00')).toBeInTheDocument();
  });

  it('renders nothing without sized values', () => {
    const { container } = render(
      <SizeLegendPanel
        sizeField={sales}
        queryResult={{ rows: [{ sales: null }], columns: [] } as any}
        glyph="circle"
        sizeRange={[4, 20]}
        manualSize={10}
      />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
