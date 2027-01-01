// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import VirtualColumnEditor from './VirtualColumnEditor';
import { apiService } from '../../services/api';

jest.mock('../../services/api', () => ({ apiService: { checkVirtualColumn: jest.fn() } }));

const mockCheck = apiService.checkVirtualColumn as jest.Mock;
const source = { table: 'penguins', database: undefined, virtualTable: undefined };

const setup = (props: Partial<React.ComponentProps<typeof VirtualColumnEditor>> = {}) => {
  const onSave = jest.fn();
  const view = render(
    <VirtualColumnEditor
      open
      column={null}
      availableColumns={['Body mass (g)', 'Species']}
      source={source}
      existingNames={[]}
      onSave={onSave}
      onCancel={jest.fn()}
      {...props}
    />,
  );
  return { onSave, ...view };
};
const expressionInput = () => screen.getByLabelText('SQL expression') as HTMLTextAreaElement;
const fill = (name: string, expression: string) => {
  fireEvent.change(screen.getByLabelText('Column name'), { target: { value: name } });
  fireEvent.change(expressionInput(), { target: { value: expression } });
};
const create = () => fireEvent.click(screen.getByRole('button', { name: 'Create' }));

beforeEach(() => {
  mockCheck.mockReset().mockResolvedValue({ type: 'DOUBLE', error: null });
});

it('takes the type of an Auto column from the database', async () => {
  const { onSave } = setup();
  fill('half', '"Body mass (g)" / 2');
  create();

  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  expect(mockCheck).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'half', expression: '"Body mass (g)" / 2' }), 'penguins', undefined, undefined,
  );
  expect(onSave.mock.calls[0][0]).toMatchObject({ name: 'half', inferred_type: 'numeric' });
  expect(onSave.mock.calls[0][0].output_type).toBeUndefined();
});

it('keeps a type the user chose', async () => {
  const { onSave } = setup({ column: { name: 'half', expression: 'a / 2', output_type: 'text' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  expect(onSave.mock.calls[0][0]).toMatchObject({ output_type: 'text' });
  expect(onSave.mock.calls[0][0].inferred_type).toBeUndefined();
});

it('shows what is wrong and does not save', async () => {
  mockCheck.mockResolvedValue({ type: null, error: 'There is no column named Mass.' });
  const { onSave } = setup();
  fill('half', 'Mass / 2');
  create();

  expect(await screen.findByText('There is no column named Mass.')).toBeInTheDocument();
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Create' })).toBeEnabled();

  fireEvent.change(expressionInput(), { target: { value: '1' } });
  expect(screen.queryByText('There is no column named Mass.')).not.toBeInTheDocument();
});

it('shows a failed check', async () => {
  mockCheck.mockRejectedValue(new Error('Not connected'));
  const { onSave } = setup();
  fill('half', 'a / 2');
  create();

  expect(await screen.findByText('Not connected')).toBeInTheDocument();
  expect(onSave).not.toHaveBeenCalled();
});

it('saves nothing when it was closed during the check', async () => {
  let answer: (result: { type: string; error: null }) => void = () => {};
  mockCheck.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  const { onSave, unmount } = setup();
  fill('half', 'a / 2');
  create();
  expect(screen.getByRole('button', { name: 'Checking…' })).toBeDisabled();

  unmount();
  await act(async () => answer({ type: 'DOUBLE', error: null }));
  expect(onSave).not.toHaveBeenCalled();
});

it('saves without a check while no table is selected', () => {
  const { onSave } = setup({ source: { table: '' } });
  fill('half', 'a / 2');
  create();

  expect(onSave).toHaveBeenCalledTimes(1);
  expect(mockCheck).not.toHaveBeenCalled();
});

it('accepts a quoted column whose name contains a forbidden word', async () => {
  const { onSave } = setup();
  fill('seen', '"Last update"');
  create();

  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
});

it('quotes an inserted column name that needs it', () => {
  setup();
  fireEvent.mouseDown(screen.getByPlaceholderText('Insert column (2 available)'));
  fireEvent.click(within(screen.getByRole('listbox')).getByText('Body mass (g)'));

  expect(expressionInput()).toHaveValue('"Body mass (g)"');
  // All columns are offered again for the next one
  expect(screen.getByPlaceholderText('Insert column (2 available)')).toHaveValue('');
  fireEvent.mouseDown(screen.getByPlaceholderText('Insert column (2 available)'));
  expect(within(screen.getByRole('listbox')).getByText('Species')).toBeInTheDocument();
});
