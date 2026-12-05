// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Pure operations on a dashboard's split tree. Every function returns a new
 * tree and leaves unchanged branches as they are, so React keeps their tiles
 * mounted.
 */
import { v4 as uuidv4 } from 'uuid';
import {
  Dashboard,
  DashboardDropSide,
  DashboardLayoutOp,
  DashboardNode,
  DashboardSplitNode,
  DashboardTileNode,
} from '../types/dashboard';

type Orientation = DashboardSplitNode['orientation'];

export function createEmptyTile(): DashboardTileNode {
  return { type: 'tile', id: uuidv4(), sheetId: null };
}

function evenSizes(count: number): number[] {
  return Array.from({ length: count }, () => 100 / count);
}

/** Scales sizes to add up to 100; falls back to even sizes when they cannot. */
function normalizeSizes(sizes: number[]): number[] {
  const valid = sizes.every((size) => Number.isFinite(size) && size > 0);
  const total = sizes.reduce((sum, size) => sum + size, 0);
  if (!valid || total <= 0) return evenSizes(sizes.length);
  return sizes.map((size) => (size * 100) / total);
}

function mapChildren(
  node: DashboardSplitNode,
  visit: (child: DashboardNode) => DashboardNode,
): DashboardSplitNode {
  const children = node.children.map(visit);
  return children.every((child, index) => child === node.children[index])
    ? node
    : { ...node, children };
}

function mapTiles(
  node: DashboardNode,
  visit: (tile: DashboardTileNode) => DashboardTileNode,
): DashboardNode {
  if (node.type === 'tile') return visit(node);
  return mapChildren(node, (child) => mapTiles(child, visit));
}

/** Sheet ids shown by a layout, in tree order. */
export function layoutSheetIds(root: DashboardNode): string[] {
  if (root.type === 'tile') return root.sheetId ? [root.sheetId] : [];
  return root.children.flatMap(layoutSheetIds);
}

/** Whether the layout has its global filter panel. */
export function hasGlobalFilterPanel(root: DashboardNode): boolean {
  if (root.type === 'tile') return root.globalFilters === true;
  return root.children.some(hasGlobalFilterPanel);
}

/** Puts a sheet into a tile, or empties it (`null`); a filter panel stops being one. */
export function setTileSheet(root: DashboardNode, tileId: string, sheetId: string | null): DashboardNode {
  return mapTiles(root, (tile) => {
    if (tile.id !== tileId || (tile.sheetId === sheetId && !tile.globalFilters)) return tile;
    return { type: 'tile', id: tile.id, sheetId };
  });
}

/** Makes a tile the global filter panel, unless the layout already has one. */
export function showGlobalFilters(root: DashboardNode, tileId: string): DashboardNode {
  if (hasGlobalFilterPanel(root)) return root;
  return mapTiles(root, (tile) => (
    tile.id === tileId ? { type: 'tile', id: tile.id, sheetId: null, globalFilters: true } : tile
  ));
}

/** Empties every tile that shows the sheet. */
export function clearSheet(root: DashboardNode, sheetId: string): DashboardNode {
  return mapTiles(root, (tile) => (tile.sheetId === sheetId ? { ...tile, sheetId: null } : tile));
}

function findTile(node: DashboardNode, tileId: string): DashboardTileNode | null {
  if (node.type === 'tile') return node.id === tileId ? node : null;
  for (const child of node.children) {
    const found = findTile(child, tileId);
    if (found) return found;
  }
  return null;
}

function parentSplit(node: DashboardNode, childId: string): DashboardSplitNode | null {
  if (node.type === 'tile') return null;
  if (node.children.some((child) => child.id === childId)) return node;
  for (const child of node.children) {
    const found = parentSplit(child, childId);
    if (found) return found;
  }
  return null;
}

/**
 * Puts a node beside a tile: before or after it, side by side (`horizontal`)
 * or stacked (`vertical`). When the tile's split already runs that way, the
 * node joins it and takes half of the tile's share, so the tree stays flat.
 */
function insertBeside(
  root: DashboardNode,
  tileId: string,
  node: DashboardNode,
  orientation: Orientation,
  before: boolean,
): DashboardNode {
  if (root.type === 'tile') {
    if (root.id !== tileId) return root;
    return {
      type: 'split',
      id: uuidv4(),
      orientation,
      children: before ? [node, root] : [root, node],
      sizes: [50, 50],
    };
  }
  const index = root.children.findIndex((child) => child.type === 'tile' && child.id === tileId);
  if (index >= 0 && root.orientation === orientation) {
    const half = root.sizes[index] / 2;
    const at = before ? index : index + 1;
    return {
      ...root,
      children: [...root.children.slice(0, at), node, ...root.children.slice(at)],
      sizes: [...root.sizes.slice(0, index), half, half, ...root.sizes.slice(index + 1)],
    };
  }
  return mapChildren(root, (child) => insertBeside(child, tileId, node, orientation, before));
}

/** Puts a node along one edge of the whole layout, taking half of it. */
function insertAtEdge(root: DashboardNode, node: DashboardNode, orientation: Orientation, before: boolean): DashboardNode {
  if (root.type === 'split' && root.orientation === orientation) {
    const sizes = root.sizes.map((size) => size / 2);
    return {
      ...root,
      children: before ? [node, ...root.children] : [...root.children, node],
      sizes: before ? [50, ...sizes] : [...sizes, 50],
    };
  }
  return {
    type: 'split',
    id: uuidv4(),
    orientation,
    children: before ? [node, root] : [root, node],
    sizes: [50, 50],
  };
}

/**
 * Adds an empty tile after a tile: beside it (`horizontal`) or below it
 * (`vertical`). When the tile's split already runs that way, the new tile
 * joins it and takes half of the tile's share, so the tree stays flat.
 */
export function splitTile(root: DashboardNode, tileId: string, orientation: Orientation): DashboardNode {
  return insertBeside(root, tileId, createEmptyTile(), orientation, false);
}

/** Two tiles exchange what they show (a sheet, the filter panel or nothing); places and sizes stay. */
export function swapTiles(root: DashboardNode, firstId: string, secondId: string): DashboardNode {
  const first = findTile(root, firstId);
  const second = findTile(root, secondId);
  if (!first || !second || first === second) return root;
  const withContent = (id: string, from: DashboardTileNode): DashboardTileNode => (
    from.globalFilters ? { type: 'tile', id, sheetId: null, globalFilters: true } : { type: 'tile', id, sheetId: from.sheetId }
  );
  return mapTiles(root, (tile) => {
    if (tile.id === firstId) return withContent(firstId, second);
    if (tile.id === secondId) return withContent(secondId, first);
    return tile;
  });
}

/** Whether the tile already sits on that side of the target, in a split running that way. */
function isAlreadyThere(
  root: DashboardNode,
  tileId: string,
  targetId: string | null,
  orientation: Orientation,
  before: boolean,
): boolean {
  if (targetId === null) {
    if (root.type !== 'split' || root.orientation !== orientation) return false;
    const edge = before ? root.children[0] : root.children[root.children.length - 1];
    return edge.id === tileId;
  }
  const parent = parentSplit(root, tileId);
  if (!parent || parent.orientation !== orientation) return false;
  const index = parent.children.findIndex((child) => child.id === tileId);
  return parent.children[before ? index + 1 : index - 1]?.id === targetId;
}

/**
 * Moves a tile beside a target tile, or along an edge of the whole dashboard
 * (`targetId` null); it takes half of the target's space and keeps its id.
 * `center` swaps the two tiles instead. Dropping a tile on itself or where it
 * already is, or moving the only tile, changes nothing.
 */
export function moveTile(
  root: DashboardNode,
  tileId: string,
  targetId: string | null,
  side: DashboardDropSide,
): DashboardNode {
  const tile = findTile(root, tileId);
  if (!tile || tileId === targetId) return root;
  if (side === 'center') return targetId === null ? root : swapTiles(root, tileId, targetId);

  const orientation: Orientation = side === 'left' || side === 'right' ? 'horizontal' : 'vertical';
  const before = side === 'left' || side === 'top';
  if (isAlreadyThere(root, tileId, targetId, orientation, before)) return root;

  const rest = withoutTile(root, tileId);
  if (!rest) return root;
  if (targetId === null) return insertAtEdge(rest, tile, orientation, before);
  return findTile(rest, targetId) ? insertBeside(rest, targetId, tile, orientation, before) : root;
}

function withoutTile(node: DashboardNode, tileId: string): DashboardNode | null {
  if (node.type === 'tile') return node.id === tileId ? null : node;
  const children: DashboardNode[] = [];
  const sizes: number[] = [];
  let changed = false;
  node.children.forEach((child, index) => {
    const next = withoutTile(child, tileId);
    if (next !== child) changed = true;
    if (next) {
      children.push(next);
      sizes.push(node.sizes[index]);
    }
  });
  if (!changed) return node;
  if (children.length === 0) return null;
  if (children.length === 1) return children[0];
  return { ...node, children, sizes: normalizeSizes(sizes) };
}

/**
 * Removes a tile; its siblings share its space. A split left with one child
 * is replaced by that child, and removing the last tile leaves an empty one.
 */
export function removeTile(root: DashboardNode, tileId: string): DashboardNode {
  return withoutTile(root, tileId) ?? createEmptyTile();
}

/** Sets a split's sizes, one percentage per child. A wrong count is ignored. */
export function setSplitSizes(root: DashboardNode, splitId: string, sizes: number[]): DashboardNode {
  if (root.type === 'tile') return root;
  if (root.id === splitId) {
    return sizes.length === root.children.length ? { ...root, sizes: normalizeSizes(sizes) } : root;
  }
  return mapChildren(root, (child) => setSplitSizes(child, splitId, sizes));
}

/**
 * Applies one layout change. A sheet already on the dashboard is not put into
 * a second tile, and a second filter panel is refused (see `sanitizeLayout`).
 */
export function applyLayoutOp(root: DashboardNode, op: DashboardLayoutOp): DashboardNode {
  switch (op.kind) {
    case 'split':
      return splitTile(root, op.tileId, op.orientation);
    case 'remove':
      return removeTile(root, op.tileId);
    case 'setSheet':
      if (op.sheetId !== null && layoutSheetIds(root).includes(op.sheetId)) return root;
      return setTileSheet(root, op.tileId, op.sheetId);
    case 'showGlobalFilters':
      return showGlobalFilters(root, op.tileId);
    case 'move':
      return moveTile(root, op.tileId, op.targetId, op.side);
    case 'setSizes':
      return setSplitSizes(root, op.splitId, op.sizes);
  }
}

/** Checks the shape of a loaded node; values are made safe by `sanitizeLayout`. */
export function isDashboardNode(value: unknown): value is DashboardNode {
  if (!value || typeof value !== 'object') return false;
  const node = value as Record<string, unknown>;
  if (typeof node.id !== 'string') return false;
  if (node.type === 'tile') return node.sheetId === null || typeof node.sheetId === 'string';
  if (node.type !== 'split') return false;
  return (
    (node.orientation === 'horizontal' || node.orientation === 'vertical')
    && Array.isArray(node.sizes)
    && Array.isArray(node.children)
    && node.children.every(isDashboardNode)
  );
}

export function isDashboard(value: unknown): value is Dashboard {
  if (!value || typeof value !== 'object') return false;
  const dashboard = value as Record<string, unknown>;
  return typeof dashboard.id === 'string' && typeof dashboard.name === 'string' && isDashboardNode(dashboard.root);
}

/**
 * Makes a loaded layout safe to show. A sheet may be shown only once per
 * dashboard, because a live view owns its sheet's state: tiles of unknown
 * sheets and later tiles of a repeated sheet become empty. Only the first
 * filter panel is kept, and only on a tile without a sheet. Empty splits are
 * dropped, a split with one child is replaced by it, and sizes that do not
 * fit their children are spread evenly.
 */
export function sanitizeLayout(root: DashboardNode, knownSheetIds: ReadonlySet<string>): DashboardNode {
  const seen = new Set<string>();
  let hasPanel = false;
  const visit = (node: DashboardNode): DashboardNode | null => {
    if (node.type === 'tile') {
      if (node.sheetId === null) {
        if (node.globalFilters === undefined) return node;
        if (node.globalFilters === true && !hasPanel) {
          hasPanel = true;
          return node;
        }
        return { type: 'tile', id: node.id, sheetId: null };
      }
      if (knownSheetIds.has(node.sheetId) && !seen.has(node.sheetId)) {
        seen.add(node.sheetId);
        return node.globalFilters === undefined ? node : { type: 'tile', id: node.id, sheetId: node.sheetId };
      }
      return { type: 'tile', id: node.id, sheetId: null };
    }
    const children: DashboardNode[] = [];
    const sizes: number[] = [];
    node.children.forEach((child, index) => {
      const next = visit(child);
      if (next) {
        children.push(next);
        sizes.push(Number(node.sizes[index]));
      }
    });
    if (children.length === 0) return null;
    if (children.length === 1) return children[0];
    return { ...node, children, sizes: normalizeSizes(sizes) };
  };
  return visit(root) ?? createEmptyTile();
}
