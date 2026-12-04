// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useCallback, useMemo, useRef } from 'react';
import { Panel, Group as PanelGroup } from 'react-resizable-panels';
import type { Layout, LayoutChangedMeta, PanelImperativeHandle } from 'react-resizable-panels';
import styles from './Dashboard.module.css';
import SplitHandle from '../Layout/SplitHandle';
import { PanelConstraints, usePanelSplit } from '../Layout/usePanelSplit';
import DashboardTile, { DashboardTileActions } from './DashboardTile';
import { useSheetContext } from '../../contexts/SheetContext';
import { Dashboard, DashboardLayoutOp, DashboardNode, DashboardSplitNode } from '../../types';
import { hasGlobalFilterPanel, layoutSheetIds } from '../../utils/dashboardLayout';

/** A tile stays usable down to a header and a small chart. */
const TILE_PANEL: PanelConstraints = { minPx: 160, maxPercent: 90 };

/** Stored sizes closer than this to the panels' are left alone. */
const SIZE_TOLERANCE_PERCENT = 0.5;

interface DashboardLayoutProps {
  dashboard: Dashboard;
}

/** Renders a dashboard's split tree as nested panel groups of tiles. */
const DashboardLayout: React.FC<DashboardLayoutProps> = ({ dashboard }) => {
  const { state, updateDashboardLayout, setActiveSheet } = useSheetContext();
  const dashboardId = dashboard.id;

  const usedSheetIds = useMemo(() => new Set(layoutSheetIds(dashboard.root)), [dashboard.root]);
  const canShowGlobalFilters = !hasGlobalFilterPanel(dashboard.root);
  const actions = useMemo<DashboardTileActions>(() => ({
    sheets: state.sheets,
    availableSheets: state.sheets.filter((sheet) => !usedSheetIds.has(sheet.id)),
    canShowGlobalFilters,
    apply: (op: DashboardLayoutOp) => updateDashboardLayout(dashboardId, op),
    openInEditor: setActiveSheet,
  }), [state.sheets, usedSheetIds, canShowGlobalFilters, updateDashboardLayout, dashboardId, setActiveSheet]);

  return (
    <div className={styles.layout}>
      <LayoutNode node={dashboard.root} actions={actions} />
    </div>
  );
};

interface LayoutNodeProps {
  node: DashboardNode;
  actions: DashboardTileActions;
}

const LayoutNode: React.FC<LayoutNodeProps> = ({ node, actions }) =>
  node.type === 'tile'
    ? <DashboardTile tile={node} actions={actions} />
    : <LayoutSplit split={node} actions={actions} />;

const LayoutSplit: React.FC<{ split: DashboardSplitNode; actions: DashboardTileActions }> = ({ split, actions }) => {
  const { apply } = actions;
  const handleLayoutChanged = useCallback((layout: Layout, meta?: LayoutChangedMeta) => {
    // SplitHandle resizes through the imperative API, so the library does not
    // report it as a user interaction; compare with the stored sizes instead.
    const requested = meta?.requestedLayout ?? layout;
    const sizes = split.children.map((child) => requested[child.id]);
    if (sizes.some((size) => size === undefined)) return;
    if (sizes.every((size, index) => Math.abs(size - split.sizes[index]) < SIZE_TOLERANCE_PERCENT)) return;
    apply({ kind: 'setSizes', splitId: split.id, sizes });
  }, [split, apply]);

  return (
    <PanelGroup orientation={split.orientation} onLayoutChanged={handleLayoutChanged}>
      {split.children.map((child, index) => (
        <SplitChild
          key={child.id}
          node={child}
          size={split.sizes[index]}
          orientation={split.orientation}
          isLast={index === split.children.length - 1}
          actions={actions}
        />
      ))}
    </PanelGroup>
  );
};

interface SplitChildProps {
  node: DashboardNode;
  size: number;
  orientation: DashboardSplitNode['orientation'];
  isLast: boolean;
  actions: DashboardTileActions;
}

/** One panel of a split, with the handle that resizes it against the next one. */
const SplitChild: React.FC<SplitChildProps> = ({ node, size, orientation, isLast, actions }) => {
  const panelRef = useRef<PanelImperativeHandle>(null);
  const panelSplit = usePanelSplit(panelRef, TILE_PANEL);

  return (
    <>
      <Panel
        id={node.id}
        panelRef={panelRef}
        defaultSize={`${size}%`}
        minSize={`${TILE_PANEL.minPx}px`}
        maxSize={`${TILE_PANEL.maxPercent}%`}
        style={{ overflow: 'hidden' }}
      >
        <LayoutNode node={node} actions={actions} />
      </Panel>
      {!isLast && (
        <SplitHandle
          inGroup
          variant="gap"
          // A row of tiles is divided by vertical lines, and the other way round.
          orientation={orientation === 'horizontal' ? 'vertical' : 'horizontal'}
          ariaLabel="Resize tile"
          getBounds={panelSplit.getBounds}
          onCommitPx={panelSplit.onCommitPx}
        />
      )}
    </>
  );
};

export default DashboardLayout;
