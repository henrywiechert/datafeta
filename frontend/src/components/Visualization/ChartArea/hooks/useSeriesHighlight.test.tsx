// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useRef } from 'react';
import { render, screen } from '@testing-library/react';
import LegendStack from '../../Legend/LegendStack';
import { useSeriesHighlight } from './useSeriesHighlight';

// The overlay modules import Observable Plot's untransformed ESM build; no Plot call is reached here.
jest.mock('@observablehq/plot', () => ({}));

const Chart: React.FC<{ highlighted: any[] | null }> = ({ highlighted }) => {
  const ref = useRef<HTMLDivElement>(null);
  useSeriesHighlight(ref, highlighted, 'kind');
  return (
    <div ref={ref}>
      <svg>
        <circle data-testid="dot-a" data-cat="a" fill="red" />
        <circle data-testid="dot-b" data-cat="b" fill="blue" />
      </svg>
      <LegendStack>
        <svg><circle data-testid="size-swatch" fill="currentColor" /></svg>
      </LegendStack>
    </div>
  );
};

const opacityOf = (id: string) => window.getComputedStyle(screen.getByTestId(id)).opacity;

describe('useSeriesHighlight', () => {
  it('dims the marks of other categories, but not the swatches of the legends', () => {
    render(<Chart highlighted={['a']} />);
    expect(opacityOf('dot-a')).toBe('1');
    expect(opacityOf('dot-b')).toBe('0.04');
    expect(opacityOf('size-swatch')).toBe('1');
  });
});
