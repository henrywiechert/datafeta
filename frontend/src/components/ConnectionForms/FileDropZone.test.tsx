// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { FileDropZone } from './FileDropZone';

function setup(multiple: boolean, disabled = false) {
  const onFiles = jest.fn();
  render(
    <FileDropZone label="Files" accept=".csv,.gz" multiple={multiple} disabled={disabled} onFiles={onFiles} />
  );
  const zone = screen.getByText('Files').parentElement as HTMLElement;
  const drop = (...names: string[]) =>
    fireEvent.drop(zone, { dataTransfer: { files: names.map((name) => new File(['x'], name)) } });
  return { onFiles, drop };
}

describe('FileDropZone', () => {
  it('passes dropped files that match accept', () => {
    const { onFiles, drop } = setup(true);
    drop('a.csv', 'b.txt', 'C.CSV.GZ');

    expect(onFiles.mock.calls[0][0].map((f: File) => f.name)).toEqual(['a.csv', 'C.CSV.GZ']);
  });

  it('keeps only the first file in single mode', () => {
    const { onFiles, drop } = setup(false);
    drop('a.csv', 'b.csv');

    expect(onFiles.mock.calls[0][0].map((f: File) => f.name)).toEqual(['a.csv']);
  });

  it('rejects unsupported files with a message', () => {
    const { onFiles, drop } = setup(true);
    drop('notes.txt');

    expect(onFiles).not.toHaveBeenCalled();
    expect(screen.getByText('Unsupported file type.')).toBeInTheDocument();
  });

  it('ignores drops while disabled', () => {
    const { onFiles, drop } = setup(true, true);
    drop('a.csv');

    expect(onFiles).not.toHaveBeenCalled();
  });
});
