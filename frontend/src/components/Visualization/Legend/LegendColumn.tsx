// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useCallback, useRef, useState } from 'react';
import { Panel } from 'react-resizable-panels';
import type { PanelImperativeHandle } from 'react-resizable-panels';
import SplitHandle from '../../Layout/SplitHandle';
import CollapseRail from '../../Layout/CollapseRail';
import { COLLAPSE_RAIL_THICKNESS_PX } from '../../Layout/layoutTokens';
import { usePanelSplit } from '../../Layout/usePanelSplit';
import { useBoundSheet } from '../../../hooks/useBoundSheet';
import { CHART_COLUMN_PANELS, DEFAULT_LEGEND_WIDTH_PX } from '../ChartArea/chartColumnLayout';
import type { SheetPanelLayout } from '../../../types/sheet';
import LegendStack from './LegendStack';

interface LegendColumnProps {
  children: React.ReactNode;
}

/**
 * The legend column beside a chart: the shared `SplitHandle` plus a collapsible
 * `Panel` holding the `LegendStack`. Render it after the plot's `Panel` inside a
 * horizontal panel group.
 *
 * Width and collapsed state are per sheet (`panelLayout.legendWidth` /
 * `legendCollapsed`), so the editor and a dashboard tile showing the same sheet
 * share them. A collapsed column keeps its last expanded width on record, so
 * expanding restores it.
 */
const LegendColumn: React.FC<LegendColumnProps> = ({ children }) => {
  const { sheet, updatePanelLayout } = useBoundSheet();
  // Read once: the column is remounted with its sheet, and later reads would
  // fight react-resizable-panels.
  const [initialWidth] = useState(() => sheet?.panelLayout?.legendWidth ?? DEFAULT_LEGEND_WIDTH_PX);
  const [initialCollapsed] = useState(() => sheet?.panelLayout?.legendCollapsed ?? false);
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  const panelRef = useRef<PanelImperativeHandle>(null);
  const split = usePanelSplit(panelRef, CHART_COLUMN_PANELS.legend);

  const lastWidthRef = useRef(initialWidth);
  const lastCollapsedRef = useRef(initialCollapsed);
  const persistLayout = useCallback((isCollapsed: boolean, width: number) => {
    const layout: Partial<SheetPanelLayout> = {};
    if (isCollapsed !== lastCollapsedRef.current) {
      lastCollapsedRef.current = isCollapsed;
      layout.legendCollapsed = isCollapsed;
    }
    const rounded = Math.round(width);
    if (!isCollapsed && rounded > 0 && rounded !== lastWidthRef.current) {
      lastWidthRef.current = rounded;
      layout.legendWidth = rounded;
    }
    if (Object.keys(layout).length > 0) {
      updatePanelLayout(layout);
    }
  }, [updatePanelLayout]);

  // Expanding resizes to the remembered width rather than calling `expand()`,
  // which has nothing to restore when the column was collapsed at mount.
  const toggle = useCallback(() => {
    const panel = panelRef.current;
    if (!panel) return;
    if (panel.isCollapsed()) {
      panel.resize(`${lastWidthRef.current}px`);
    } else {
      panel.collapse();
    }
    setCollapsed(panel.isCollapsed());
  }, []);

  return (
    <>
      <SplitHandle
        inGroup
        orientation="vertical"
        panelSide="after"
        ariaLabel="Resize legend"
        getBounds={split.getBounds}
        onCommitPx={split.onCommitPx}
        onToggle={toggle}
        collapseLabel={collapsed ? undefined : 'Hide legend'}
      />
      <Panel
        panelRef={panelRef}
        // A collapsed start asks for 0%, which the library snaps to the rail.
        defaultSize={initialCollapsed ? '0%' : `${initialWidth}px`}
        minSize={`${CHART_COLUMN_PANELS.legend.minPx}px`}
        maxSize={`${CHART_COLUMN_PANELS.legend.maxPercent}%`}
        collapsible
        collapsedSize={`${COLLAPSE_RAIL_THICKNESS_PX}px`}
        style={{ overflow: 'hidden' }}
        onResize={(size) => {
          const isCollapsed = panelRef.current?.isCollapsed()
            ?? size.inPixels <= COLLAPSE_RAIL_THICKNESS_PX + 1;
          setCollapsed(isCollapsed);
          persistLayout(isCollapsed, size.inPixels);
        }}
      >
        {collapsed ? (
          <CollapseRail label="Legend" onExpand={toggle} side="right" />
        ) : (
          <LegendStack>{children}</LegendStack>
        )}
      </Panel>
    </>
  );
};

export default LegendColumn;
