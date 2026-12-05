// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Dashboard Types
 * A dashboard shows several sheets side by side in resizable tiles.
 */

/**
 * One tile of a dashboard: a live view of one sheet, the dashboard's global
 * filter panel (`globalFilters`, with `sheetId` null), or empty.
 */
export interface DashboardTileNode {
  type: 'tile';
  id: string;
  sheetId: string | null;
  globalFilters?: true;
}

/**
 * A split of the dashboard area. `horizontal` puts the children side by side,
 * `vertical` stacks them. `sizes` holds one percentage per child.
 */
export interface DashboardSplitNode {
  type: 'split';
  id: string;
  orientation: 'horizontal' | 'vertical';
  children: DashboardNode[];
  sizes: number[];
}

export type DashboardNode = DashboardTileNode | DashboardSplitNode;

/** Where a dragged tile lands: beside the target, or on it (`center`, a swap). */
export type DashboardDropSide = 'left' | 'right' | 'top' | 'bottom' | 'center';

/** A change to a dashboard's layout, applied by the sheet reducer to the latest tree. */
export type DashboardLayoutOp =
  | { kind: 'split'; tileId: string; orientation: DashboardSplitNode['orientation'] }
  | { kind: 'remove'; tileId: string }
  | { kind: 'setSheet'; tileId: string; sheetId: string | null }
  | { kind: 'showGlobalFilters'; tileId: string }
  /** `targetId` null: the whole dashboard, so the tile spans its full width or height. */
  | { kind: 'move'; tileId: string; targetId: string | null; side: DashboardDropSide }
  | { kind: 'setSizes'; splitId: string; sizes: number[] };

export interface Dashboard {
  id: string;
  name: string;
  root: DashboardNode;
  createdAt: number;
  lastModified: number;
}
