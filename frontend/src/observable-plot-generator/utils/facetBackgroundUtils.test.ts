// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { backgroundSchemeIdFor } from './facetBackgroundUtils';
import { Field } from '../../types';

const segment: Field = { id: 's', columnName: 'segment', type: 'dimension', flavour: 'discrete', dataType: 'string' };
const sales: Field = { id: 'm', columnName: 'sales', type: 'measure', flavour: 'continuous', dataType: 'float' };

describe('backgroundSchemeIdFor', () => {
  it('keeps a scheme of the kind the field needs', () => {
    expect(backgroundSchemeIdFor(segment, 'tableau10')).toBe('tableau10');
    expect(backgroundSchemeIdFor(sales, 'greens')).toBe('greens');
    expect(backgroundSchemeIdFor(sales, 'rdbu')).toBe('rdbu');
  });

  it('falls back to the default of the other kind', () => {
    expect(backgroundSchemeIdFor(sales, 'tableau10')).toBe('blues');
    expect(backgroundSchemeIdFor(segment, 'greens')).toBe('tableau10');
    expect(backgroundSchemeIdFor(null, undefined)).toBe('tableau10');
  });
});
