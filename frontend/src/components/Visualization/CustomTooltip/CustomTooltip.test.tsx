// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { CustomTooltip } from './CustomTooltip';
import { Field, PinnedTooltipComparison } from '../../../types';
import { useTooltipPreferencesStore } from '../../../stores/tooltipPreferencesStore';

describe('CustomTooltip', () => {
  afterEach(() => {
    act(() => useTooltipPreferencesStore.setState({ hoverDisabled: false }));
  });

  const baseComparison: PinnedTooltipComparison = {
    title: 'All Values At 2024',
    comparisonBasis: 'plotted-dots',
    xLabel: 'Year',
    xValue: 2024,
    xFormattedValue: '2024',
    valueLabel: 'Revenue',
    items: [
      {
        seriesKey: 'alpha',
        seriesLabel: 'Alpha',
        colorHex: '#ff0000',
        value: 150,
        formattedValue: '150',
        percentDifference: 25,
        isSelected: false,
      },
      {
        seriesKey: 'beta',
        seriesLabel: 'Beta',
        colorHex: '#00ff00',
        value: 120,
        formattedValue: '120',
        percentDifference: 0,
        isSelected: true,
      },
    ],
  };

  test('shows checkbox in pinned state and comparison panel only when checked', () => {
    const { container, rerender } = render(
      <CustomTooltip
        x={10}
        y={20}
        fields={[{ label: 'Year', value: '2024' }]}
        visible
        pinned
        pinnedComparison={baseComparison}
        autoExpandPinnedComparison={false}
      />
    );

    // Checkbox visible, panel hidden
    expect(screen.getByRole('checkbox', { name: 'Show all values' })).toBeInTheDocument();
    expect(screen.queryByText('All Values At 2024')).not.toBeInTheDocument();

    rerender(
      <CustomTooltip
        x={10}
        y={20}
        fields={[{ label: 'Year', value: '2024' }]}
        visible
        pinned
        pinnedComparison={baseComparison}
        autoExpandPinnedComparison={true}
      />
    );

    // Now panel is visible too
    expect(screen.getByText('All Values At 2024')).toBeInTheDocument();
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.getByText('Beta')).toBeInTheDocument();
    expect(screen.getByText('+25.0%')).toBeInTheDocument();
    expect(container.querySelector('.custom-tooltip__comparison-item--selected')).not.toBeNull();
  });

  test('hides comparison panel when pinned but autoExpandPinnedComparison is false', () => {
    render(
      <CustomTooltip
        x={10}
        y={20}
        fields={[{ label: 'Year', value: '2024' }]}
        visible
        pinned
        pinnedComparison={baseComparison}
        autoExpandPinnedComparison={false}
      />
    );

    expect(screen.queryByText('All Values At 2024')).not.toBeInTheDocument();
  });

  test('shows comparison panel on hover when autoExpandPinnedComparison is true', () => {
    render(
      <CustomTooltip
        x={10}
        y={20}
        fields={[{ label: 'Year', value: '2024' }]}
        visible
        pinnedComparison={baseComparison}
        autoExpandPinnedComparison={true}
      />
    );

    expect(screen.getByText('All Values At 2024')).toBeInTheDocument();
  });

  test('omits percentage text when comparison items suppress percentage differences', () => {
    render(
      <CustomTooltip
        x={10}
        y={20}
        fields={[{ label: 'Year', value: '2024' }]}
        visible
        pinned
        pinnedComparison={{
          ...baseComparison,
          items: baseComparison.items.map((item) => ({
            ...item,
            percentDifference: undefined,
          })),
        }}
      />
    );

    expect(screen.queryByText('+25.0%')).not.toBeInTheDocument();
    expect(screen.queryByText('0.0%')).not.toBeInTheDocument();
  });

  test('shows chart-local mode toggle when pinned and calls back on click', () => {
    const onAutoExpandPinnedComparisonChange = jest.fn();

    render(
      <CustomTooltip
        x={10}
        y={20}
        fields={[{ label: 'Year', value: '2024' }]}
        visible
        pinned
        pinnedComparison={baseComparison}
        autoExpandPinnedComparison={true}
        onAutoExpandPinnedComparisonChange={onAutoExpandPinnedComparisonChange}
      />
    );

    expect(screen.getByText('All Values At 2024')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Show all values' }));

    expect(onAutoExpandPinnedComparisonChange).toHaveBeenCalledWith(false);
  });

  test('pinned tooltip offers a Disable Tooltip toggle that flips the hover preference', () => {
    render(<CustomTooltip x={10} y={20} fields={[{ label: 'Year', value: '2024' }]} visible pinned />);

    const toggle = screen.getByRole('checkbox', { name: 'Disable Tooltip' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(toggle);

    expect(useTooltipPreferencesStore.getState().hoverDisabled).toBe(true);
    expect(screen.getByRole('checkbox', { name: 'Disable Tooltip' })).toHaveAttribute('aria-checked', 'true');
  });

  test('hover tooltip does not show the Disable Tooltip toggle', () => {
    render(<CustomTooltip x={10} y={20} fields={[{ label: 'Year', value: '2024' }]} visible />);

    expect(screen.queryByRole('checkbox', { name: 'Disable Tooltip' })).not.toBeInTheDocument();
  });
});

const discreteField = {
  label: 'Species',
  value: 'Adelie',
  rawValue: 'Adelie',
  sourceField: {
    id: 'species',
    columnName: 'species',
    type: 'dimension' as const,
    flavour: 'discrete' as const,
    dataType: 'string' as const,
  },
};

function setPlatform(platform: string) {
  Object.defineProperty(navigator, 'platform', { value: platform, configurable: true });
}

describe('CustomTooltip filter actions', () => {
  const originalPlatform = navigator.platform;

  afterEach(() => {
    setPlatform(originalPlatform);
  });

  const renderPinned = (props: Partial<React.ComponentProps<typeof CustomTooltip>> = {}) => {
    const onFilterAction = jest.fn();
    render(
      <CustomTooltip
        x={10}
        y={20}
        fields={[discreteField]}
        visible
        pinned
        onFilterAction={onFilterAction}
        {...props}
      />
    );
    return onFilterAction;
  };

  test('hides filter-visible unless the chart opts in', () => {
    const first = render(
      <CustomTooltip x={10} y={20} fields={[discreteField]} visible pinned onFilterAction={jest.fn()} />
    );
    expect(screen.getByTitle('Keep only')).toBeInTheDocument();
    expect(screen.queryByTitle('Filter to all visible values')).not.toBeInTheDocument();
    first.unmount();

    renderPinned({ allowFilterVisible: true });
    expect(screen.getByTitle('Filter to all visible values')).toBeInTheDocument();
  });

  test('Cmd on Mac previews a global filter and the click writes session scope', () => {
    setPlatform('MacIntel');
    const onFilterAction = renderPinned({ allowFilterVisible: true });

    fireEvent.keyDown(window, { key: 'Meta' });

    expect(document.querySelector('.custom-tooltip__actions--global')).not.toBeNull();
    expect(screen.getByTitle('Keep only, all sheets')).toBeInTheDocument();
    expect(screen.getByTitle('Exclude, all sheets')).toBeInTheDocument();
    expect(screen.getByTitle('Filter to all visible values, all sheets')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Keep only, all sheets'), { metaKey: true });
    expect(onFilterAction).toHaveBeenCalledWith('keep', discreteField, 'session');

    fireEvent.keyUp(window, { key: 'Meta' });
    expect(document.querySelector('.custom-tooltip__actions--global')).toBeNull();
    expect(screen.getByTitle('Keep only')).toBeInTheDocument();
  });

  test('Ctrl on Mac stays a sheet filter', () => {
    setPlatform('MacIntel');
    const onFilterAction = renderPinned();

    fireEvent.keyDown(window, { key: 'Control', ctrlKey: true });
    expect(document.querySelector('.custom-tooltip__actions--global')).toBeNull();

    fireEvent.click(screen.getByTitle('Keep only'), { ctrlKey: true });
    expect(onFilterAction).toHaveBeenCalledWith('keep', discreteField, 'sheet');
  });

  test('Ctrl elsewhere previews a global filter and the click writes session scope', () => {
    setPlatform('Win32');
    const onFilterAction = renderPinned();

    fireEvent.keyDown(window, { key: 'Control', ctrlKey: true });
    expect(screen.getByTitle('Exclude, all sheets')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Exclude, all sheets'), { ctrlKey: true });
    expect(onFilterAction).toHaveBeenCalledWith('exclude', discreteField, 'session');

    fireEvent.blur(window);
    expect(document.querySelector('.custom-tooltip__actions--global')).toBeNull();
  });

  test('a click without the modifier writes a sheet filter even if the preview is showing', () => {
    setPlatform('MacIntel');
    const onFilterAction = renderPinned();

    fireEvent.keyDown(window, { key: 'Meta' });
    fireEvent.click(screen.getByTitle('Keep only, all sheets'));
    expect(onFilterAction).toHaveBeenCalledWith('keep', discreteField, 'sheet');
  });
});

describe('CustomTooltip range filter actions', () => {
  const originalPlatform = navigator.platform;

  afterEach(() => {
    setPlatform(originalPlatform);
  });

  const continuousField = {
    label: 'Latency',
    value: 12.5,
    formattedValue: '12.50',
    rawValue: 12.5,
    sourceField: {
      id: 'latency',
      columnName: 'latency',
      type: 'dimension' as const,
      flavour: 'continuous' as const,
      dataType: 'float' as const,
    },
  };

  const withSource = (overrides: Partial<Field>, rawValue: unknown = 12.5) => ({
    ...continuousField,
    rawValue,
    sourceField: { ...continuousField.sourceField, ...overrides },
  });

  test('shows ≤ = ≥ on a pinned continuous row and sends the comparison', () => {
    const onFilterAction = jest.fn();
    render(<CustomTooltip x={10} y={20} fields={[continuousField]} visible pinned onFilterAction={onFilterAction} />);

    expect(screen.queryByTitle('Keep only')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTitle('Keep values ≤ 12.50'));
    fireEvent.click(screen.getByTitle('Keep values = 12.50'));
    fireEvent.click(screen.getByTitle('Keep values ≥ 12.50'));

    expect(onFilterAction.mock.calls).toEqual([
      ['lte', continuousField, 'sheet'],
      ['eq', continuousField, 'sheet'],
      ['gte', continuousField, 'sheet'],
    ]);
  });

  test('hides the comparisons while the tooltip is not pinned', () => {
    render(<CustomTooltip x={10} y={20} fields={[continuousField]} visible onFilterAction={jest.fn()} />);
    expect(screen.queryByTitle('Keep values ≤ 12.50')).not.toBeInTheDocument();
  });

  test.each([
    ['a datetime', withSource({ dataType: 'datetime' })],
    ['a table calculation', withSource({ type: 'measure', aggregation: 'sum', windowCalc: 'running_sum' })],
    ['Measure Values', withSource({ isSynthetic: true, syntheticType: 'MeasureValues' })],
    ['a value that is not a number', withSource({}, '18446744073709551615')],
  ])('shows no comparisons for %s', (_name, field) => {
    render(<CustomTooltip x={10} y={20} fields={[field]} visible pinned onFilterAction={jest.fn()} />);
    expect(document.querySelector('.custom-tooltip__action-btn--range')).toBeNull();
  });

  test('the platform modifier writes a global comparison', () => {
    setPlatform('Win32');
    const onFilterAction = jest.fn();
    render(<CustomTooltip x={10} y={20} fields={[continuousField]} visible pinned onFilterAction={onFilterAction} />);

    fireEvent.keyDown(window, { key: 'Control', ctrlKey: true });
    fireEvent.click(screen.getByTitle('Keep values ≥ 12.50, all sheets'), { ctrlKey: true });

    expect(onFilterAction).toHaveBeenCalledWith('gte', continuousField, 'session');
  });
});
