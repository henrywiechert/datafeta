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

const makeActions = () => ({ onRangeChange: jest.fn(), onStartChange: jest.fn(), onStartChangeForAll: jest.fn(), onSharesChange: jest.fn() });
const minField = () => screen.getByLabelText('Min') as HTMLInputElement;
const maxField = () => screen.getByLabelText('Max') as HTMLInputElement;
const type = (field: HTMLInputElement, value: string) => fireEvent.change(field, { target: { value } });
const pins = () => screen.queryAllByTestId(/^axis-range-pin/).map((pin) => pin.getAttribute('data-testid'));

function open(info: Partial<ValueAxisInfo> = {}, scale: object = {}) {
  const onChange = jest.fn();
  const view = render(<AxisRangeControl options={cell(info, scale)} axis="y" actions={{ ...makeActions(), onRangeChange: onChange }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Value axis of AVG(score)' }));
  return { onChange, ...view };
}

describe('AxisRangeControl', () => {
  it.each([
    ['an axis no chart declares', cell(null)],
    ['a measure that is a date', cell({}, { domain: [new Date(0), new Date(1)] })],
    ['an empty gutter', undefined],
  ])('leaves out %s', (_name, options) => {
    const { container } = render(<AxisRangeControl options={options} axis="y" actions={makeActions()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a pin at each fixed end', () => {
    const { rerender } = render(<AxisRangeControl options={cell({})} axis="y" actions={makeActions()} />);
    expect(pins()).toEqual([]);
    rerender(<AxisRangeControl options={cell({ range: { max: 100 } })} axis="y" actions={makeActions()} />);
    expect(pins()).toEqual(['axis-range-pin-y-max']);
    expect(screen.getByTestId('axis-range-pin-y-max').style.top).toBe('12px');
    rerender(<AxisRangeControl options={cell({ range: { max: 100 } }, { reverse: true })} axis="y" actions={makeActions()} />);
    expect(screen.getByTestId('axis-range-pin-y-max').style.bottom).toBe('12px');
    rerender(<AxisRangeControl options={cell({ range: { min: 0, max: 100 } }, {}, 'x')} axis="x" actions={makeActions()} />);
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
        <AxisRangeControl options={cell({ range: { min: 25 } })} axis="y" actions={makeActions()} />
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

describe('what the stacks show', () => {
  const stackingOf = (info: Partial<ValueAxisInfo>) => {
    const actions = makeActions();
    const view = render(<AxisRangeControl options={cell(info)} axis="y" actions={actions} />);
    fireEvent.click(screen.getByRole('button', { name: 'Value axis of AVG(score)' }));
    return { actions, ...view };
  };
  const choice = (name: string) => screen.getByRole('button', { name });

  it('can be switched next to the range of stacked values', () => {
    const { actions } = stackingOf({ keepsZero: true, shares: false });
    expect(minField()).toBeInTheDocument();
    expect(choice('Values')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(choice('100%'));
    expect(actions.onSharesChange.mock.calls).toEqual([[true]]);
    // At once, before the new chart arrives.
    expect(choice('100%')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('For all axes')).toBeNull();
  });

  it('is all that can be set for an axis of shares, and stays open when the chart arrives', () => {
    const { actions, rerender } = stackingOf({ noRange: true, keepsZero: true, shares: true });
    expect(screen.getByTitle('Click to switch between values and 100%')).toBeInTheDocument();
    expect(screen.queryByLabelText('Min')).toBeNull();
    expect(screen.queryByText('Axis start')).toBeNull();
    expect(screen.queryByTestId(/^axis-range-drag/)).toBeNull();
    fireEvent.click(choice('Values'));
    expect(actions.onSharesChange.mock.calls).toEqual([[false]]);
    rerender(<AxisRangeControl options={cell({ keepsZero: true, shares: false })} axis="y" actions={actions} />);
    expect(choice('Values')).toHaveAttribute('aria-pressed', 'true');
    expect(minField()).toBeInTheDocument();
  });

  it('says that the other axes follow', () => {
    stackingOf({ keepsZero: true, shares: false, oneOfSeveral: true });
    expect(screen.getByText('For all axes')).toBeInTheDocument();
  });

  it('is left out where nothing stacks', () => {
    stackingOf({ keepsZero: true });
    expect(screen.queryByText('Stacking')).toBeNull();
  });

  it('is not offered on a dashboard', () => {
    const { container } = render(<AxisRangeControl options={cell({ noRange: true, keepsZero: true, shares: true })} axis="y" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('where the axis starts', () => {
  const startOf = (info: Partial<ValueAxisInfo>) => {
    const actions = makeActions();
    render(<AxisRangeControl options={cell(info)} axis="y" actions={actions} />);
    fireEvent.click(screen.getByRole('button', { name: 'Value axis of AVG(score)' }));
    return actions;
  };
  const choice = (name: string) => screen.getByRole('button', { name });

  it('can be chosen next to the range', () => {
    const actions = startOf({});
    expect(choice('Auto')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(choice('Fit to data'));
    expect(actions.onStartChange.mock.calls).toEqual([['score', 'fit']]);
    // At once, before the new chart arrives.
    expect(choice('Fit to data')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/unless they stack/)).toBeInTheDocument();
    fireEvent.click(choice('Fit to data'));
    expect(actions.onStartChange).toHaveBeenCalledTimes(1);
    expect(actions.onRangeChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Apply to all axes' })).toBeNull();
  });

  it('can be applied to the other axes of the chart', () => {
    const actions = startOf({ start: 'zero', oneOfSeveral: true });
    fireEvent.click(choice('Apply to all axes'));
    expect(actions.onStartChangeForAll.mock.calls).toEqual([['zero']]);
    expect(choice('Apply to all axes')).toBeDisabled();
    fireEvent.click(choice('Auto'));
    expect(choice('Apply to all axes')).toBeEnabled();
  });

  it('is left out where the marks always start at zero', () => {
    startOf({ keepsZero: true });
    expect(minField()).toBeInTheDocument();
    expect(screen.queryByText('Axis start')).toBeNull();
  });

  it('is all that can be set for an axis without a range', () => {
    startOf({ noRange: true });
    expect(choice('From zero')).toBeInTheDocument();
    expect(screen.queryByLabelText('Min')).toBeNull();
    expect(screen.queryByTestId(/^axis-range-drag/)).toBeNull();
  });

  it('leaves out the scale if there is nothing to set', () => {
    const { container } = render(<AxisRangeControl options={cell({ noRange: true, keepsZero: true })} axis="y" actions={makeActions()} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('dragging an end of the scale', () => {
  const HEIGHT = 200;
  /** jsdom has no PointerEvent, so the pointer's type is set on a plain event. */
  const press = (end: 'min' | 'max', clientY: number, pointerType = 'mouse', axis = 'y') => {
    const zone = screen.getByTestId(`axis-range-drag-${axis}-${end}`);
    zone.parentElement!.getBoundingClientRect = () => ({ left: 0, right: 40, top: 0, bottom: HEIGHT, width: 40, height: HEIGHT }) as DOMRect;
    const event = new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 20, clientY });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    fireEvent(zone, event);
  };
  const move = (clientY: number) => fireEvent.pointerMove(document, { clientX: 20, clientY });
  const zones = () => screen.queryAllByTestId(/^axis-range-drag/).map((zone) => zone.getAttribute('data-testid'));

  function setup(info: Partial<ValueAxisInfo> = {}, scale: object = {}, props: object = {}) {
    const onChange = jest.fn();
    const onPreview = jest.fn();
    render(<AxisRangeControl options={cell(info, { domain: [0, 100], ...scale })} axis="y" actions={{ ...makeActions(), onRangeChange: onChange }} onPreview={onPreview} {...props} />);
    return { onChange, onPreview };
  }

  it('previews the value while dragging and applies it on release', () => {
    const { onChange, onPreview } = setup({ range: { min: 0 } });
    press('max', 20);
    move(60);
    // The 90 was grabbed at a tenth from the top and is now at 70% of the height.
    expect(onPreview).toHaveBeenLastCalledWith({ fieldId: 'score', end: 'max', value: 130 });
    expect(screen.getByText('Max 130')).toBeInTheDocument();
    move(60.1);
    expect(onPreview).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.pointerUp(document);
    expect(onChange.mock.calls).toEqual([['score', { min: 0, max: 130 }]]);
    expect(screen.queryByText('Max 130')).toBeNull();
    move(100);
    expect(onPreview).toHaveBeenCalledTimes(1);
  });

  it('drags the minimum at the other end', () => {
    const { onChange } = setup();
    press('min', 180);
    move(140);
    fireEvent.pointerUp(document);
    expect(onChange.mock.calls).toEqual([['score', { min: -30 }]]);
  });

  it('drags the maximum at the bottom of a flipped axis', () => {
    const { onChange } = setup({}, { reverse: true });
    expect(screen.getByTestId('axis-range-drag-y-max').style.bottom).toBe('0px');
    press('max', 180);
    move(140);
    fireEvent.pointerUp(document);
    expect(onChange.mock.calls).toEqual([['score', { max: 130 }]]);
  });

  it('still opens the popover when the mouse hardly moves, but not after a drag', () => {
    setup();
    const button = screen.getByRole('button');
    press('max', 20);
    move(60);
    fireEvent.pointerUp(document);
    fireEvent.click(button, { detail: 1 });
    expect(screen.queryByLabelText('Min')).toBeNull();

    press('max', 20);
    move(22);
    fireEvent.pointerUp(document);
    fireEvent.click(button, { detail: 1 });
    expect(minField()).toBeInTheDocument();
  });

  it('is cancelled with Escape', () => {
    const { onChange, onPreview } = setup();
    press('max', 20);
    move(60);
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    fireEvent(document.body, escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(onPreview).toHaveBeenLastCalledWith(null);
    fireEvent.pointerUp(document);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('changes nothing when it ends where the range already is', () => {
    const { onChange, onPreview } = setup({ range: { max: 100 } });
    press('max', 20);
    move(60);
    move(20);
    fireEvent.pointerUp(document);
    expect(onChange).not.toHaveBeenCalled();
    expect(onPreview).toHaveBeenLastCalledWith(null);
  });

  it.each(['touch', 'pen'])('leaves the scale to taps: %s', (pointerType) => {
    const { onPreview } = setup();
    press('max', 20, pointerType);
    move(60);
    expect(onPreview).not.toHaveBeenCalled();
  });

  it('is offered only where an end can move', () => {
    const both = ['axis-range-drag-y-min', 'axis-range-drag-y-max'];
    const view = (info: Partial<ValueAxisInfo>, domain: number[], props: object = {}) => {
      const { unmount } = render(<AxisRangeControl options={cell(info, { domain })} axis="y" actions={makeActions()} onPreview={jest.fn()} {...props} />);
      const found = zones();
      unmount();
      return found;
    };
    expect(view({}, [0, 100])).toEqual(both);
    expect(view({ keepsZero: true }, [0, 100])).toEqual(['axis-range-drag-y-max']);
    expect(view({ keepsZero: true }, [-100, 0])).toEqual(['axis-range-drag-y-min']);
    expect(view({ keepsZero: true }, [-10, 100])).toEqual(both);
    expect(view({}, [60, 60])).toEqual([]);
    expect(view({}, [0, 100], { zoomed: true })).toEqual([]);
    expect(view({}, [0, 100], { actions: undefined })).toEqual([]);
  });
});
