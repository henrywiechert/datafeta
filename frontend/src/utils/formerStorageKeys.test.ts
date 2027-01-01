// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/** The script in public/index.html that moves browser storage from the app's former name. */
import fs from 'fs';
import path from 'path';

const html = fs.readFileSync(path.join(process.cwd(), 'public/index.html'), 'utf8');
const script = html.split('<script>').map((part) => part.split('</script>')[0])
  .find((part) => part.includes('former name'))!;
// eslint-disable-next-line no-new-func
const migrate = new Function(script);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

test('moves every former key to the current name', () => {
  localStorage.setItem('data-slicer-sheets', '{"sheets":[]}');
  localStorage.setItem('dataslicer.themeMode', 'dark');
  localStorage.setItem('dataslicer.themeScheme-dark', 'dim');
  localStorage.setItem('dataslicer.tablePageSize', '50');
  sessionStorage.setItem('data-slicer-tab-id', 'tab-1');

  migrate();

  expect({ ...localStorage }).toEqual({
    'datafeta-sheets': '{"sheets":[]}',
    'datafeta.themeMode': 'dark',
    'datafeta.themeScheme-dark': 'dim',
    'datafeta.tablePageSize': '50',
  });
  expect({ ...sessionStorage }).toEqual({ 'datafeta-tab-id': 'tab-1' });
});

test('keeps what is already stored under the current name, and other keys', () => {
  localStorage.setItem('data-slicer-sheets', 'old');
  localStorage.setItem('datafeta-sheets', 'new');
  localStorage.setItem('filterPanel.expanded', 'true');

  migrate();

  expect({ ...localStorage }).toEqual({ 'datafeta-sheets': 'new', 'filterPanel.expanded': 'true' });
});
