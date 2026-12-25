// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import AxisRangeControl from './AxisRangeControl';
import { formatPercent } from '../../../utils/valueFormat';
import type { ValueAxisInfo } from '../../../observable-plot-generator/domains/axisRange';

const cell = (info: Partial<ValueAxisInfo> | null, scale: object = {}, axis: 'x' | 'y' = 'y'): any => ({
  [axis]: { label: 'AVG(score)', domain: [0, 105], ...scale },
  ...(info && { __valueAxes: { [axis]: { fieldId: 'score', ...info } } }),
});

const minField = () => screen.getByLabelText('Min') as HTMLInputElement;
const maxField = () => screen.getByLabelText('Max') as HTMLInputElement;
const type = (field: HTMLInputElement, value: string) => fireEvent.change(field, { target: { value } });
const pins = () => screen.queryAllByTestId(/^axis-range-pin/).map((pin) => pin.getAttribute('data-testid'));

function open(info: Partial<ValueAxisInfo> = {}, scale: object = {}) {
  const onChange = jest.fn();
  const view = render(<AxisRangeControl options={cell(info, scale)} axis="y" onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Axis range of AVG(score)' }));
  return { onChange, ...view };
}

describe('AxisRangeControl', () => {
  it.each([
    ['an axis no chart declares', cell(null)],
    ['a measure that is a date', cell({}, { domain: [new Date(0), new Date(1)] })],
    ['an empty gutter', undefined],
  ])('leaves out %s', (_name, options) => {
    const { container } = render(<AxisRangeControl options={options} axis="y" onChange={jest.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a pin at each fixed end', () => {
    const { rerender } = render(<AxisRangeControl options={cell({})} axis="y" onChange={jest.fn()} />);
    expect(pins()).toEqual([]);
    rerender(<AxisRangeControl options={cell({ range: { max: 100 } })} axis="y" onChange={jest.fn()} />);
    expect(pins()).toEqual(['axis-range-pin-y-max']);
    expect(screen.getByTestId('axis-range-pin-y-max').style.top).toBe('12px');
    rerender(<AxisRangeControl options={cell({ range: { max: 100 } }, { reverse: true })} axis="y" onChange={jest.fn()} />);
    expect(screen.getByTestId('axis-range-pin-y-max').style.bottom).toBe('12px');
    rerender(<AxisRangeControl options={cell({ range: { min: 0, max: 100 } }, {}, 'x')} axis="x" onChange={jest.fn()} />);
    expect(pins()).toEqual(['axis-range-pin-x-min', 'axis-range-pin-x-max']);
    expect(screen.getByTestId('axis-range-pin-x-min').style.left).toBe('20px');
  });

  it('is read-only without a handler', () => {
    render(<AxisRangeControl options={cell({ range: { min: 0, max: 0.5 } }, { tickFormat: formatPercent })} axis="y" />);
    expect(pins()).toHaveLength(2);
    expect(screen.getByTitle('Fixed axis range: 0% to 50%')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('the axis range popover', () => {
  it('shows the current range and applies an entry on Enter, once', () => {
    const { onChange } = open({ range: { max: 100 } });
    expect([minField().value, maxField().value]).toEqual(['', '100']);
    type(minField(), '-20');
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(minField(), { key: 'Enter' });
    fireEvent.blur(minField());
    expect(onChange.mock.calls).toEqual([['score', { min: -20, max: 100 }]]);
  });

  it('starts in the first field, with its value selected', () => {
    render(
      <React.StrictMode>
        <AxisRangeControl options={cell({ range: { min: 25 } })} axis="y" onChange={jest.fn()} />
      </React.StrictMode>,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(minField()).toHaveFocus();
    expect([minField().selectionStart, minField().selectionEnd]).toEqual([0, 2]);
  });

  it('applies an entry when the field loses focus, but not without a change', () => {
    const { onChange } = open({ range: { min: 0 } });
    fireEvent.blur(minField());
    type(minField(), '0.0');
    fireEvent.blur(minField());
    expect(onChange).not.toHaveBeenCalled();
    type(maxField(), '1e3');
    fireEvent.blur(maxField());
    expect(onChange.mock.calls).toEqual([['score', { min: 0, max: 1000 }]]);
  });

  it('makes an end automatic again when its field is emptied', () => {
    const { onChange } = open({ range: { min: 0, max: 100 } });
    type(maxField(), '');
    fireEvent.blur(maxField());
    expect(onChange).toHaveBeenLastCalledWith('score', { min: 0 });
    type(minField(), ' ');
    fireEvent.blur(minField());
    expect(onChange).toHaveBeenLastCalledWith('score', undefined);
  });

  it('does not apply ends in the wrong order, until the other one fits', () => {
    const { onChange } = open({ range: { min: 0, max: 100 } });
    type(minField(), '200');
    fireEvent.blur(minField());
    expect(screen.getByRole('alert')).toHaveTextContent('Min must be below Max');
    expect(onChange).not.toHaveBeenCalled();
    type(maxField(), '300');
    fireEvent.blur(maxField());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(onChange.mock.calls).toEqual([['score', { min: 200, max: 300 }]]);
  });

  it('drops the error when the entry is taken back', () => {
    const { onChange } = open({ range: { max: 100 } });
    type(maxField(), 'abc');
    fireEvent.blur(maxField());
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a number');
    type(maxField(), '100');
    fireEvent.blur(maxField());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('takes percentages as they are shown', () => {
    const { onChange } = open({ range: { min: 0.07 } }, { tickFormat: formatPercent });
    expect(minField().value).toBe('7');
    type(maxField(), '55 %');
    fireEvent.keyDown(maxField(), { key: 'Enter' });
    expect(onChange.mock.calls).toEqual([['score', { min: 0.07, max: 0.55 }]]);
  });

  it('resets both ends', () => {
    const { onChange } = open({ range: { min: 0, max: 100 } });
    const reset = screen.getByRole('button', { name: 'Reset to automatic' });
    fireEvent.click(reset);
    expect(onChange.mock.calls).toEqual([['score', undefined]]);
    expect([minField().value, maxField().value]).toEqual(['', '']);
    expect(reset).toBeDisabled();
  });

  it('closes on Escape without applying what was typed', () => {
    const { onChange } = open({ range: { max: 100 } });
    type(maxField(), '50');
    fireEvent.keyDown(maxField(), { key: 'Escape' });
    expect(screen.queryByLabelText('Max')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    [{ keepsZero: true }, /start at zero/],
    [{ range: { max: 5 }, ignored: true }, /shows none of the values/],
    [{ range: { min: 500, max: 600 }, showsNothing: true }, /All values are outside/],
  ])('explains why a value has no effect: %j', (info, hint) => {
    open(info);
    expect(screen.getByText(hint)).toBeInTheDocument();
  });
});
