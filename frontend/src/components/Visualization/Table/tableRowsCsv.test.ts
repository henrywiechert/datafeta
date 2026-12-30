// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { tableRowsToCsv } from './tableRowsCsv';

test('writes datetimes as the table shows them and numbers without separators', () => {
  const csv = tableRowsToCsv(
    [
      { name: 'time', type: 'DateTime' },
      { name: 'magnitude', type: 'Float64' },
      { name: 'place', type: 'String' },
    ],
    [
      { time: Date.UTC(2025, 2, 1, 12, 30) / 1000, magnitude: 12345.5, place: 'Kyoto, Japan' },
      { time: null, magnitude: null, place: null },
    ],
  );

  expect(csv).toBe('time,magnitude,place\r\n2025-03-01 12:30:00,12345.5,"Kyoto, Japan"\r\n,,\r\n');
});
