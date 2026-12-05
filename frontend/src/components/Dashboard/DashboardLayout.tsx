// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Panel, Group as PanelGroup } from 'react-resizable-panels';
import type { Layout, LayoutChangedMeta, PanelImperativeHandle } from 'react-resizable-panels';
import styles from './Dashboard.module.css';
import SplitHandle from '../Layout/SplitHandle';
import { PanelConstraints, usePanelSplit } from '../Layout/usePanelSplit';
import DashboardTile, { DashboardTileActions } from './DashboardTile';
import { Box, TileDragState, TileDropTarget, useTileDrag } from './useTileDrag';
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

/**
 * Renders a dashboard's split tree as nested panel groups of tiles. A tile is
 * moved by dragging its header onto another tile or an outer edge
 * (`useTileDrag`).
 */
const DashboardLayout: React.FC<DashboardLayoutProps> = ({ dashboard }) => {
  const { state, updateDashboardLayout, setActiveSheet } = useSheetContext();
  const dashboardId = dashboard.id;
  const layoutRef = useRef<HTMLDivElement>(null);

  const handleDrop = useCallback((tileId: string, { targetId, side }: TileDropTarget) => {
    updateDashboardLayout(dashboardId, { kind: 'move', tileId, targetId, side });
  }, [updateDashboardLayout, dashboardId]);
  const { drag, startDrag } = useTileDrag(layoutRef, handleDrop);

  const usedSheetIds = useMemo(() => new Set(layoutSheetIds(dashboard.root)), [dashboard.root]);
  const canShowGlobalFilters = !hasGlobalFilterPanel(dashboard.root);
  const actions = useMemo<DashboardTileActions>(() => ({
    sheets: state.sheets,
    availableSheets: state.sheets.filter((sheet) => !usedSheetIds.has(sheet.id)),
    canShowGlobalFilters,
    apply: (op: DashboardLayoutOp) => updateDashboardLayout(dashboardId, op),
    openInEditor: setActiveSheet,
    startTileDrag: startDrag,
  }), [state.sheets, usedSheetIds, canShowGlobalFilters, updateDashboardLayout, dashboardId, setActiveSheet, startDrag]);

  // Drag feedback re-renders this component on every target change; the tiles must not re-render with it.
  const tree = useMemo(() => <LayoutNode node={dashboard.root} actions={actions} />, [dashboard.root, actions]);

  return (
    <div ref={layoutRef} className={styles.layout}>
      {tree}
      {drag && createPortal(<TileDragFeedback drag={drag} />, document.body)}
    </div>
  );
};

const boxStyle = (box: Box): React.CSSProperties => ({
  left: box.left,
  top: box.top,
  width: box.width,
  height: box.height,
});

/** A layer over the page while a tile is dragged: the dragged tile dimmed, and where it would land. */
const TileDragFeedback: React.FC<{ drag: TileDragState }> = ({ drag }) => (
  <div className={styles.dragLayer}>
    <div className={styles.dragSource} style={boxStyle(drag.source)} />
    {drag.landing && <div className={styles.dropLanding} style={boxStyle(drag.landing)} />}
  </div>
);

interface LayoutNodeProps {
  node: DashboardNode;
  actions: DashboardTileActions;
}

// Keyed by split id: a move can put the same tiles into a new split, which
// must not inherit the old panel group's sizes or orientation.
const LayoutNode: React.FC<LayoutNodeProps> = ({ node, actions }) =>
  node.type === 'tile'
    ? <DashboardTile tile={node} actions={actions} />
    : <LayoutSplit key={node.id} split={node} actions={actions} />;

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
