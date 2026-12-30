// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { inkOnFill } from './cellInk';

const DARK_PAGE = '#1e1e1e';
const LIGHT_PAGE = '#ffffff';

describe('inkOnFill', () => {
  it('keeps the page ink without a fill and on a pale tint', () => {
    expect(inkOnFill(null, DARK_PAGE)).toBeUndefined();
    expect(inkOnFill('rgba(78, 121, 167, 0.12)', DARK_PAGE)).toBeUndefined();
  });

  it('contrasts with the fill as it looks over the page, not with the pure colour', () => {
    // A mid blue at 60 %: dark over a dark page, light over a light one.
    expect(inkOnFill('rgba(78, 121, 167, 0.6)', DARK_PAGE)).toBe('white');
    expect(inkOnFill('rgba(78, 121, 167, 0.6)', LIGHT_PAGE)).toBe('black');
  });

  it('follows the fill itself when it is opaque or the page colour is unknown', () => {
    expect(inkOnFill('rgba(247, 251, 255, 1)', DARK_PAGE)).toBe('black');
    expect(inkOnFill('rgba(8, 48, 107, 0.6)', '')).toBe('white');
  });
});
