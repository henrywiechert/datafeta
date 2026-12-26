// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import BinConfigDialog from './BinConfigDialog';
import { BinSource } from './useBinPreview';
import { fetchBinCounts, fetchFieldStats } from '../../apiService';
import { createBinnedFieldDefinition } from '../../utils/binningUtils';

jest.mock('../../apiService', () => ({ fetchFieldStats: jest.fn(), fetchBinCounts: jest.fn() }));

const mockStats = fetchFieldStats as jest.Mock;
const mockCounts = fetchBinCounts as jest.Mock;
const source: BinSource = { field: 'orders.amount', isInteger: true, table: 'orders' };

const setup = (props: Partial<React.ComponentProps<typeof BinConfigDialog>> = {}) => {
  const onSave = jest.fn();
  render(<BinConfigDialog source={source} existingNames={['orders.amount']} onSave={onSave} onCancel={jest.fn()} {...props} />);
  return onSave;
};
const widthInput = () => screen.getByRole('spinbutton', { name: 'Width' });
const typeWidth = (value: string) => fireEvent.change(widthInput(), { target: { value } });

beforeEach(() => {
  mockStats.mockReset().mockResolvedValue({ min: 0, max: 900, rowCount: 1000 });
  // Counted with a width of 1: 60 rows with the value 5, 40 with 899
  mockCounts.mockReset().mockResolvedValue(new Map([[5, 60], [899, 40]]));
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  (console.error as jest.Mock).mockRestore();
});

it('previews the suggested width and creates the bins', async () => {
  const onSave = setup();

  expect(await screen.findByText('10 bins')).toBeInTheDocument();
  expect(widthInput()).toHaveValue(100);
  expect(screen.getByText('0 – 100: 60')).toBeInTheDocument();
  expect(screen.getByText('800 – 900: 40')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
  expect(onSave).toHaveBeenCalledWith(createBinnedFieldDefinition('orders.amount', 100, 'orders_amount_bin'));
});

it('needs no further query for the widths of the slider', async () => {
  setup();
  await screen.findByText('10 bins');

  fireEvent.change(screen.getByRole('slider', { name: 'Bin width' }), { target: { value: 7 } });

  expect(widthInput()).toHaveValue(200);
  expect(screen.getByText('0 – 200: 60')).toBeInTheDocument();
  expect(mockCounts).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Use suggested width 100' }));
  expect(widthInput()).toHaveValue(100);
});

it('counts anew for a width that is no multiple of the finest one', async () => {
  setup();
  await screen.findByText('10 bins');

  mockCounts.mockResolvedValue(new Map([[2, 60], [359, 40]]));
  typeWidth('2.5');

  expect(await screen.findByText(/^5 – 7[.,]5: 60$/)).toBeInTheDocument();
  expect(mockCounts).toHaveBeenLastCalledWith('orders', 'orders.amount', 2.5, undefined, undefined, expect.any(AbortSignal));
});

it('shows a failed count only for its own width', async () => {
  setup();
  await screen.findByText('10 bins');

  mockCounts.mockRejectedValue(new Error('Timeout'));
  typeWidth('2.5');
  expect(await screen.findByText(/Timeout/)).toBeInTheDocument();

  typeWidth('100');
  expect(screen.queryByText(/Timeout/)).not.toBeInTheDocument();
  expect(screen.getByText('0 – 100: 60')).toBeInTheDocument();
});

it('keeps what was typed while the statistics were loading', async () => {
  let answer: (stats: unknown) => void = () => {};
  mockStats.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  setup();
  typeWidth('50');
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'my_bins' } });

  await act(async () => answer({ min: 0, max: 900, rowCount: 1000 }));

  expect(await screen.findByText('0 – 50: 60')).toBeInTheDocument();
  expect(widthInput()).toHaveValue(50);
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('my_bins');
});

it('neither queries nor saves an invalid width', async () => {
  const onSave = setup();
  await screen.findByText('10 bins');

  for (const invalid of ['', '0', '-5']) {
    typeWidth(invalid);
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
    expect(screen.getByText('Enter a width greater than 0')).toBeInTheDocument();
  }
  typeWidth('0.01');
  expect(screen.getByText('Too many bins for a preview')).toBeInTheDocument();
  expect(mockCounts).toHaveBeenCalledTimes(1);
  expect(onSave).not.toHaveBeenCalled();
});

it('creates bins without statistics, with a width entered by hand', async () => {
  mockStats.mockRejectedValue(new Error('The field has no values'));
  const onSave = setup();

  expect(await screen.findByText(/The field has no values/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
  typeWidth('25');
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ expression: 'FLOOR("orders.amount" / 25) * 25' }));
});

it('edits existing bins, which stay bins', async () => {
  const column = createBinnedFieldDefinition('orders.amount', 20, 'amount_bins');
  const onSave = setup({ column });

  expect(await screen.findByText('0 – 20: 60')).toBeInTheDocument();
  expect(screen.getByText(/apply to all sheets/)).toBeInTheDocument();
  typeWidth('50');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave).toHaveBeenCalledWith(createBinnedFieldDefinition('orders.amount', 50, 'amount_bins'));
});

it('rejects a name that is taken', async () => {
  setup();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Create' })).toBeEnabled());
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'orders.amount' } });
  expect(screen.getByText('A field with this name already exists')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
});
