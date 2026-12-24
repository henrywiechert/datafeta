// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import ValueAxisStartControl, { FieldValueAxisStartControl } from './ValueAxisStartControl';

describe('ValueAxisStartControl', () => {
  test('explains the current choice', () => {
    render(<ValueAxisStartControl value="auto" onChange={jest.fn()} />);
    expect(screen.getByText('Bars, areas, filled lines and charts over a discrete field start at zero; other lines and points fit the data.')).toBeInTheDocument();
  });

  test('reports a new choice', () => {
    const onChange = jest.fn();
    render(<ValueAxisStartControl value="auto" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fit to data' }));
    expect(onChange).toHaveBeenCalledWith('fit');
  });

  test('keeps the choice when the pressed button is clicked again', () => {
    const onChange = jest.fn();
    render(<ValueAxisStartControl value="fit" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fit to data' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('FieldValueAxisStartControl', () => {
  test('follows the sheet setting and names it', () => {
    render(<FieldValueAxisStartControl value={undefined} sheetValue="fit" onChange={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Sheet' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('As set for the sheet: Fit to data.')).toBeInTheDocument();
  });

  test('reports an own choice and the way back to the sheet', () => {
    const onChange = jest.fn();
    const { rerender } = render(<FieldValueAxisStartControl value={undefined} sheetValue="fit" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Auto' }));
    expect(onChange).toHaveBeenLastCalledWith('auto');
    rerender(<FieldValueAxisStartControl value="auto" sheetValue="fit" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sheet' }));
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });
});
