// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import {
  applyLayoutOp,
  clearSheet,
  isDashboard,
  layoutSheetIds,
  removeTile,
  sanitizeLayout,
  setSplitSizes,
  splitTile,
} from './dashboardLayout';
import { DashboardNode, DashboardSplitNode, DashboardTileNode } from '../types/dashboard';

const tile = (id: string, sheetId: string | null = null): DashboardTileNode => ({ type: 'tile', id, sheetId });
const split = (
  id: string,
  orientation: DashboardSplitNode['orientation'],
  children: DashboardNode[],
  sizes: number[],
): DashboardSplitNode => ({ type: 'split', id, orientation, children, sizes });

const asSplit = (node: DashboardNode): DashboardSplitNode => {
  if (node.type !== 'split') throw new Error(`expected a split, got tile ${node.id}`);
  return node;
};

describe('splitTile', () => {
  it('turns a lone tile into a split with a new empty tile after it', () => {
    const a = tile('a', 's1');
    const root = asSplit(splitTile(a, 'a', 'horizontal'));

    expect(root.orientation).toBe('horizontal');
    expect(root.sizes).toEqual([50, 50]);
    expect(root.children[0]).toBe(a);
    expect(root.children[1]).toMatchObject({ type: 'tile', sheetId: null });
    expect(root.children[1].id).not.toBe('a');
  });

  it('joins a split running the same way and takes half of the tile\'s share', () => {
    const root = split('r', 'horizontal', [tile('a'), tile('b')], [60, 40]);
    const next = asSplit(splitTile(root, 'a', 'horizontal'));

    expect(next.children.map((child) => child.id).slice(0, 1)).toEqual(['a']);
    expect(next.children[2].id).toBe('b');
    expect(next.sizes).toEqual([30, 30, 40]);
  });

  it('nests a split running the other way and leaves the sibling untouched', () => {
    const b = tile('b');
    const root = split('r', 'horizontal', [tile('a'), b], [50, 50]);
    const next = asSplit(splitTile(root, 'a', 'vertical'));

    const nested = asSplit(next.children[0]);
    expect(nested.orientation).toBe('vertical');
    expect(nested.children[0].id).toBe('a');
    expect(next.children[1]).toBe(b);
    expect(next.sizes).toEqual([50, 50]);
  });

  it('returns the same tree for an unknown tile', () => {
    const root = split('r', 'horizontal', [tile('a'), tile('b')], [50, 50]);
    expect(splitTile(root, 'nope', 'vertical')).toBe(root);
  });
});

describe('removeTile', () => {
  it('lets the siblings share the removed tile\'s space', () => {
    const root = split('r', 'horizontal', [tile('a'), tile('b'), tile('c')], [50, 30, 20]);
    const next = asSplit(removeTile(root, 'a'));

    expect(next.children.map((child) => child.id)).toEqual(['b', 'c']);
    expect(next.sizes[0]).toBeCloseTo(60);
    expect(next.sizes[1]).toBeCloseTo(40);
  });

  it('replaces a split left with one child by that child', () => {
    const inner = split('i', 'vertical', [tile('b'), tile('c')], [50, 50]);
    const root = split('r', 'horizontal', [tile('a'), inner], [40, 60]);
    const next = asSplit(removeTile(root, 'b'));

    expect(next.children[1]).toMatchObject({ type: 'tile', id: 'c' });
    expect(next.sizes).toEqual([40, 60]);
  });

  it('keeps unchanged branches as they are', () => {
    const left = split('l', 'vertical', [tile('a'), tile('b')], [50, 50]);
    const root = split('r', 'horizontal', [left, tile('c'), tile('d')], [40, 30, 30]);
    const next = asSplit(removeTile(root, 'd'));

    expect(next.children[0]).toBe(left);
  });

  it('leaves one empty tile when the last tile goes', () => {
    const next = removeTile(tile('a', 's1'), 'a');
    expect(next).toMatchObject({ type: 'tile', sheetId: null });
    expect(next.id).not.toBe('a');
  });
});

describe('applyLayoutOp setSheet', () => {
  const root = split('r', 'horizontal', [tile('a', 's1'), tile('b')], [50, 50]);

  it('puts a sheet into a tile', () => {
    const next = applyLayoutOp(root, { kind: 'setSheet', tileId: 'b', sheetId: 's2' });
    expect(layoutSheetIds(next)).toEqual(['s1', 's2']);
  });

  it('refuses a sheet that is already on the dashboard', () => {
    expect(applyLayoutOp(root, { kind: 'setSheet', tileId: 'b', sheetId: 's1' })).toBe(root);
  });

  it('can empty a tile', () => {
    const next = applyLayoutOp(root, { kind: 'setSheet', tileId: 'a', sheetId: null });
    expect(layoutSheetIds(next)).toEqual([]);
  });
});

describe('setSplitSizes', () => {
  const root = split('r', 'horizontal', [tile('a'), split('i', 'vertical', [tile('b'), tile('c')], [50, 50])], [50, 50]);

  it('sets a nested split\'s sizes, scaled to 100', () => {
    const next = asSplit(setSplitSizes(root, 'i', [1, 3]));
    expect(asSplit(next.children[1]).sizes).toEqual([25, 75]);
    expect(next.children[0]).toBe(root.children[0]);
  });

  it('ignores sizes that do not match the children', () => {
    expect(setSplitSizes(root, 'i', [100])).toBe(root);
  });
});

describe('clearSheet', () => {
  it('empties the tiles of a sheet and keeps the others', () => {
    const root = split('r', 'horizontal', [tile('a', 's1'), tile('b', 's2')], [50, 50]);
    expect(layoutSheetIds(clearSheet(root, 's1'))).toEqual(['s2']);
  });
});

describe('sanitizeLayout', () => {
  it('empties tiles of unknown sheets and later tiles of a repeated sheet', () => {
    const root = split('r', 'horizontal', [tile('a', 's1'), tile('b', 'gone'), tile('c', 's1')], [40, 30, 30]);
    const next = asSplit(sanitizeLayout(root, new Set(['s1'])));

    expect(next.children.map((child) => (child as DashboardTileNode).sheetId)).toEqual(['s1', null, null]);
  });

  it('spreads sizes evenly when they do not fit the children', () => {
    const root = split('r', 'vertical', [tile('a'), tile('b')], [70]);
    expect(asSplit(sanitizeLayout(root, new Set())).sizes).toEqual([50, 50]);
  });

  it('drops empty splits and replaces a split with one child by it', () => {
    const root = split('r', 'horizontal', [split('e', 'vertical', [], []), tile('a')], [50, 50]);
    expect(sanitizeLayout(root, new Set())).toMatchObject({ type: 'tile', id: 'a' });
  });
});

describe('isDashboard', () => {
  const valid = { id: 'd', name: 'Dashboard 1', root: split('r', 'horizontal', [tile('a', 's1'), tile('b')], [50, 50]) };

  it('accepts a well-formed dashboard', () => {
    expect(isDashboard(valid)).toBe(true);
  });

  it.each([
    ['no name', { ...valid, name: undefined }],
    ['no root', { ...valid, root: undefined }],
    ['an unknown node type', { ...valid, root: { type: 'panel', id: 'x' } }],
    ['a bad orientation', { ...valid, root: { ...valid.root, orientation: 'diagonal' } }],
    ['a tile without a sheet field', { ...valid, root: { type: 'tile', id: 'x' } }],
  ])('rejects %s', (_label, value) => {
    expect(isDashboard(value)).toBe(false);
  });
});
