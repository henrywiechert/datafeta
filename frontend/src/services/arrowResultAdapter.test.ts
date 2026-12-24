// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import * as Arrow from 'apache-arrow';
import { Type } from 'apache-arrow';
import { arrowTableToRows, normalizeArrowValue } from './arrowResultAdapter';

describe('arrowTableToRows temporal units', () => {
  // Epoch magnitudes of different units overlap for dates near 1970 (e.g. 1938-1990).
  const dates = [new Date(Date.UTC(1938, 4, 1)), new Date(Date.UTC(1743, 10, 1)), new Date(Date.UTC(1990, 0, 1))];
  const types: Record<string, any> = {
    date32: new Arrow.DateDay(),
    date64: new Arrow.DateMillisecond(),
    second: new Arrow.TimestampSecond(),
    milli: new Arrow.TimestampMillisecond(),
    micro: new Arrow.TimestampMicrosecond(),
    nano: new Arrow.TimestampNanosecond(),
  };

  test.each(Object.keys(types))('%s decodes to the exact Date regardless of magnitude', (key) => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      const table = new Arrow.Table({ c: Arrow.vectorFromArray(dates, types[key]) });
      const rows = arrowTableToRows(table);
      expect(rows.map((r) => (r.c as Date).getTime())).toEqual(dates.map((d) => d.getTime()));
    } finally {
      logSpy.mockRestore();
    }
  });
});

describe('arrowTableToRows sub-millisecond timestamps', () => {
  test('keeps two same-millisecond microsecond values apart', () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      const data = Arrow.makeData({
        type: new Arrow.TimestampMicrosecond(),
        length: 2,
        nullCount: 0,
        data: new BigInt64Array([BigInt('1700000000123100'), BigInt('1700000000123400')]),
      });
      const rows = arrowTableToRows(new Arrow.Table({ ts: Arrow.makeVector(data) }));
      const [a, b] = rows.map((r) => r.ts as Date);
      expect(a.getTime()).toBe(b.getTime());
      expect(+b - +a).toBeCloseTo(0.3, 3);
    } finally {
      logSpy.mockRestore();
    }
  });
});

describe('normalizeArrowValue', () => {
  test('coerces numeric strings for numeric Arrow fields', () => {
    const result = normalizeArrowValue('"42.5"', { typeId: Type.Float } as any, 'value');

    expect(result).toBe(42.5);
  });

  test('coerces aggregate strings even without numeric field metadata', () => {
    const result = normalizeArrowValue("'12'", undefined, 'sum(revenue)');

    expect(result).toBe(12);
  });

  test('coerces table calculation strings even without numeric field metadata', () => {
    // PCT_DIFF was missing from the hand-written prefix list; prefixes now come from WINDOW_CALCS.
    expect(normalizeArrowValue('0.05', undefined, 'PCT_DIFF(SUM(weight))')).toBe(0.05);
    expect(normalizeArrowValue('-3', undefined, 'DIFF(SUM(weight))')).toBe(-3);
  });

  test.each(['MIN(zip)', 'MAX(zip)', 'EARLIEST(zip)', 'FIRST_ONLY(MIN(zip))'])(
    'keeps the text of %s, which has the type of its column',
    (alias) => {
      expect(normalizeArrowValue('01234', new Arrow.Utf8(), alias)).toBe('01234');
    },
  );

  test('coerces MIN strings of a numeric column', () => {
    expect(normalizeArrowValue('12', new Arrow.Float64(), 'MIN(price)')).toBe(12);
  });

  test('preserves unsafe integer strings for integer fields', () => {
    const unsafe = String(Number.MAX_SAFE_INTEGER + 10);

    const result = normalizeArrowValue(unsafe, { typeId: Type.Int } as any, 'id');

    expect(result).toBe(unsafe);
  });

  test('converts typed array uint32 limb pairs into safe integers', () => {
    const result = normalizeArrowValue(new Uint32Array([5, 0]));

    expect(result).toBe(5);
  });

  test('converts numeric wrappers via valueOf and sanitizes non-finite numbers', () => {
    class DecimalBigNum {
      valueOf() {
        return 7;
      }
    }

    expect(normalizeArrowValue(new DecimalBigNum(), { typeId: Type.Decimal } as any, 'metric')).toBe(7);
    expect(normalizeArrowValue(Number.NaN)).toBeNull();
    expect(normalizeArrowValue(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('arrowTableToRows', () => {
  test('uses raw timestamp extraction when available and normalizes other fields', () => {
    const timestampVector = {
      data: [
        {
          length: 1,
          offset: 0,
          values: new BigInt64Array([BigInt(1700000000123)]),
          nullBitmap: new Uint8Array([1]),
          nullCount: 0,
        },
      ],
      get: jest.fn(() => new Date('2024-01-01T00:00:00.000Z')),
    };

    const amountVector = {
      get: jest.fn(() => '55'),
    };

    const table = {
      numRows: 1,
      schema: {
        fields: [
          { name: 'ts', type: { typeId: Type.Timestamp } },
          { name: 'amount', type: { typeId: Type.Int } },
        ],
      },
      getChild: jest.fn((name: string) => {
        if (name === 'ts') return timestampVector;
        if (name === 'amount') return amountVector;
        return undefined;
      }),
    } as any;

    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);

    try {
      expect(arrowTableToRows(table)).toEqual([
        {
          ts: 1700000000123,
          amount: 55,
        },
      ]);
      expect(table.getChild).toHaveBeenCalledWith('ts');
      expect(table.getChild).toHaveBeenCalledWith('amount');
    } finally {
      logSpy.mockRestore();
    }
  });
});

describe('arrowTableToRows decimals', () => {
  // A decimal128 column as Arrow carries it: 4 limbs per value, two's complement.
  const decimalColumn = (unscaled: bigint[], scale: number) => {
    const values = new Uint32Array(unscaled.length * 4);
    unscaled.forEach((value, row) => {
      let bits = BigInt.asUintN(128, value);
      for (let limb = 0; limb < 4; limb++) {
        values[row * 4 + limb] = Number(bits & BigInt(0xffffffff));
        bits >>= BigInt(32);
      }
    });
    const type = new Arrow.Decimal(scale, 38, 128);
    return Arrow.makeVector(Arrow.makeData({ type, length: unscaled.length, data: values }));
  };
  const rowsOf = (unscaled: bigint[], scale: number) => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      return arrowTableToRows(new Arrow.Table({ 'SUM(loss)': decimalColumn(unscaled, scale) })).map((row) => row['SUM(loss)']);
    } finally {
      logSpy.mockRestore();
    }
  };

  test('keeps the sign of a negative integer sum (decimal128(38, 0))', () => {
    expect(rowsOf([BigInt(-1848), BigInt(1848), BigInt(0), BigInt(-1)], 0)).toEqual([-1848, 1848, 0, -1]);
  });

  test('applies the scale', () => {
    expect(rowsOf([BigInt(123456), BigInt(-123456), BigInt(5), BigInt(-5)], 2)).toEqual([1234.56, -1234.56, 0.05, -0.05]);
  });

  test('appends zeros for a negative scale', () => {
    expect(rowsOf([BigInt(12), BigInt(-12), BigInt(0)], -2)).toEqual([1200, -1200, 0]);
  });

  test('reads values beyond 64 bits, as strings when they are not safe integers', () => {
    const big = BigInt('1180591620717411303424'); // 2^70
    expect(rowsOf([big, -big], 0)).toEqual(['1180591620717411303424', '-1180591620717411303424']);
    expect(rowsOf([big, -big], 3)).toEqual([1180591620717411303.424, -1180591620717411303.424]);
  });
});

