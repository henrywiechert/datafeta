// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ShapeSetDialog from './ShapeSetDialog';
import { getShapeSet, listShapeSets, removeShapeSet } from '../../../utils/mapShapeSets';

const square = (lon: number, lat: number) => [[lon, lat], [lon + 1, lat], [lon + 1, lat + 1], [lon, lat + 1], [lon, lat]];
const feature = (properties: object, lon: number) => ({
  type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [square(lon, 50)] },
});
const upload = (text: string, name = 'districts.geojson') => {
  const file = new File([text], name, { type: 'application/geo+json' });
  // jsdom's File has no text(): the dialog reads it like a browser would.
  (file as any).text = () => Promise.resolve(text);
  return file;
};
const districts = JSON.stringify({
  type: 'FeatureCollection',
  features: [
    feature({ AGS: '09162', GEN: 'München' }, 11),
    feature({ AGS: '06412', GEN: 'Frankfurt' }, 8),
    feature({ AGS: '01001', GEN: 'Flensburg' }, 9),
  ],
});

describe('ShapeSetDialog', () => {
  afterEach(() => listShapeSets().forEach((set) => removeShapeSet(set.id)));

  it('preselects the properties, shows how many values match, and loads the set', async () => {
    const onLoaded = jest.fn();
    const onClose = jest.fn();
    const { container } = render(
      <ShapeSetDialog open onClose={onClose} values={['9162', 'Frankfurt', 'Nowhere']} onLoaded={onLoaded} />,
    );
    await userEvent.upload(container.ownerDocument.querySelector('input[type=file]') as HTMLInputElement, upload(districts));

    expect(await screen.findByText('3 shapes in districts.geojson')).toBeInTheDocument();
    expect(screen.getByText('2 of 3 values match these shapes.')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Source (shown on the map)'), '© BKG');
    await userEvent.click(screen.getByRole('button', { name: 'Load' }));

    expect(onLoaded).toHaveBeenCalledTimes(1);
    const set = onLoaded.mock.calls[0][0];
    expect(getShapeSet(set.id)).toBe(set);
    expect(set).toMatchObject({ name: 'districts', source: '© BKG', codeProperty: 'AGS', nameProperty: 'GEN' });
    expect(onClose).toHaveBeenCalled();
  });

  it('explains a file that cannot be used, and loads nothing', async () => {
    const { container } = render(<ShapeSetDialog open onClose={jest.fn()} values={[]} onLoaded={jest.fn()} />);
    await userEvent.upload(container.ownerDocument.querySelector('input[type=file]') as HTMLInputElement, upload('not json'));
    await waitFor(() => expect(screen.getByText('The file is not valid JSON.')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Load' })).toBeDisabled();
    expect(listShapeSets()).toHaveLength(0);
  });
});
