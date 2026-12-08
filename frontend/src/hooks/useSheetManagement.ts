// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useState, useCallback } from 'react';
import { Dashboard, Sheet } from '../types';

/** Context needed by the sheet management hook. */
export interface SheetManagementOptions {
  /** Sheet CRUD operations from SheetContext. */
  addSheet: () => void;
  renameSheet: (sheetId: string, name: string) => void;
  duplicateSheet: (sheetId: string) => void;
  removeSheet: (sheetId: string) => void;
  setActiveSheet: (sheetId: string) => void;
  /** Move a tab to the position of another tab of the same kind. */
  reorderTab: (kind: TabKind, tabId: string, targetId: string) => void;
  sheets: Sheet[];

  /** Dashboard operations from SheetContext. */
  addDashboard: () => void;
  renameDashboard: (dashboardId: string, name: string) => void;
  removeDashboard: (dashboardId: string) => void;
  setActiveDashboard: (dashboardId: string) => void;
  dashboards: Dashboard[];

  /** Router primitives for tab-based navigation. */
  navigate: (to: string) => void;
  isVisualizationPage: boolean;
}

/** A tab in the bottom bar: a sheet or a dashboard. */
export type TabKind = 'sheet' | 'dashboard';

/** Internal state for the context menu. */
export interface ContextMenuState {
  mouseX: number;
  mouseY: number;
  tabId: string;
  kind: TabKind;
}

/** Internal state for the rename dialog. */
export interface RenameDialogState {
  open: boolean;
  tabId: string;
  kind: TabKind;
  currentName: string;
}

/** Drag-and-drop visual state of one tab. */
export interface TabDragState {
  /** This tab is the one being dragged. */
  dragging: boolean;
  /** Edge of this tab where the dragged tab would land, if it is the drop target. */
  dropSide: 'left' | 'right' | null;
}

/** HTML5 drag-and-drop props that make a tab draggable and a drop target. */
export interface TabDragProps {
  draggable: true;
  onDragStart: (event: React.DragEvent) => void;
  onDragOver: (event: React.DragEvent) => void;
  onDrop: (event: React.DragEvent) => void;
  onDragEnd: () => void;
}

/** Return value of useSheetManagement. */
export interface UseSheetManagementReturn {
  // --- Context menu state ---
  contextMenu: ContextMenuState | null;
  closeContextMenu: () => void;

  // --- Rename dialog state ---
  renameDialog: RenameDialogState;
  newName: string;
  setNewName: (name: string) => void;
  closeRenameDialog: () => void;

  // --- Handlers ---
  /** Open the context menu at absolute coordinates. Used by JSX for keyboard shortcuts. */
  openSheetMenu: (tabId: string, mouseX: number, mouseY: number, kind?: TabKind) => void;
  /** Switch tab (datasources, sheet or dashboard) and navigate if needed. */
  handleTabChange: (event: React.SyntheticEvent, tabId: string) => void;
  /** Create a new sheet and navigate to visualization page. */
  handleAddSheet: (event: React.MouseEvent) => void;
  /** Create a new dashboard and navigate to visualization page. */
  handleAddDashboard: (event: React.MouseEvent) => void;
  /** Open the context menu for a sheet or dashboard tab. */
  handleContextMenu: (event: React.MouseEvent, tabId: string, kind?: TabKind) => void;
  /** Open the rename dialog from the context menu. */
  handleRenameClick: () => void;
  /** Confirm the rename operation. */
  handleRenameConfirm: () => void;
  /** Duplicate the context-menu sheet. */
  handleDuplicateClick: () => void;
  /** Delete the context-menu sheet (protected: last sheet) or dashboard. */
  handleDeleteClick: () => void;

  // --- Tab reordering (drag and drop, within sheets or within dashboards) ---
  getTabDragProps: (tabId: string, kind: TabKind) => TabDragProps;
  getTabDragState: (tabId: string, kind: TabKind) => TabDragState;
}

/**
 * Encapsulates all sheet-management state and handlers that were
 * previously inline in App.tsx's AppContent component.
 *
 * Extracted responsibilities:
 * - Context menu (open, close)
 * - Rename dialog (open, confirm, close)
 * - Tab switching (datasources, sheet or dashboard)
 * - Sheet CRUD actions (add, duplicate, delete) and dashboard add, rename, delete
 */
export function useSheetManagement(
  options: SheetManagementOptions,
): UseSheetManagementReturn {
  const {
    addSheet,
    renameSheet,
    duplicateSheet,
    removeSheet,
    setActiveSheet,
    reorderTab,
    sheets,
    addDashboard,
    renameDashboard,
    removeDashboard,
    setActiveDashboard,
    dashboards,
    navigate,
    isVisualizationPage,
  } = options;

  // --- Context menu state ---
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const openSheetMenu = useCallback(
    (tabId: string, mouseX: number, mouseY: number, kind: TabKind = 'sheet') => {
      setContextMenu({ mouseX, mouseY, tabId, kind });
    },
    [],
  );

  const handleContextMenu = useCallback(
    (event: React.MouseEvent, tabId: string, kind: TabKind = 'sheet') => {
      event.preventDefault();
      event.stopPropagation();
      openSheetMenu(tabId, event.clientX - 2, event.clientY - 4, kind);
    },
    [openSheetMenu],
  );

  // --- Rename dialog state ---
  const [renameDialog, setRenameDialog] = useState<RenameDialogState>({
    open: false,
    tabId: '',
    kind: 'sheet',
    currentName: '',
  });

  const [newName, setNewName] = useState('');

  const closeRenameDialog = useCallback(() => {
    setRenameDialog({ open: false, tabId: '', kind: 'sheet', currentName: '' });
    setNewName('');
  }, []);

  const handleRenameClick = useCallback(() => {
    if (!contextMenu) return;
    const items: Array<{ id: string; name: string }> = contextMenu.kind === 'dashboard' ? dashboards : sheets;
    const item = items.find((candidate) => candidate.id === contextMenu.tabId);
    if (item) {
      setNewName(item.name);
      setRenameDialog({
        open: true,
        tabId: contextMenu.tabId,
        kind: contextMenu.kind,
        currentName: item.name,
      });
    }
    closeContextMenu();
  }, [contextMenu, sheets, dashboards, closeContextMenu]);

  const handleRenameConfirm = useCallback(() => {
    if (newName.trim() && renameDialog.tabId) {
      const rename = renameDialog.kind === 'dashboard' ? renameDashboard : renameSheet;
      rename(renameDialog.tabId, newName.trim());
    }
    closeRenameDialog();
  }, [newName, renameDialog.tabId, renameDialog.kind, renameSheet, renameDashboard, closeRenameDialog]);

  const handleDuplicateClick = useCallback(() => {
    if (contextMenu?.kind === 'sheet') {
      duplicateSheet(contextMenu.tabId);
    }
    closeContextMenu();
  }, [contextMenu, duplicateSheet, closeContextMenu]);

  const handleDeleteClick = useCallback(() => {
    if (contextMenu?.kind === 'dashboard') {
      removeDashboard(contextMenu.tabId);
    } else if (contextMenu && sheets.length > 1) {
      removeSheet(contextMenu.tabId);
    }
    closeContextMenu();
  }, [contextMenu, sheets.length, removeSheet, removeDashboard, closeContextMenu]);

  // --- Tab switching ---
  const handleTabChange = useCallback(
    (_event: React.SyntheticEvent, newValue: string) => {
      if (newValue === 'datasources') {
        navigate('/');
        return;
      }
      if (dashboards.some((dashboard) => dashboard.id === newValue)) {
        setActiveDashboard(newValue);
      } else {
        setActiveSheet(newValue);
      }
      if (!isVisualizationPage) {
        navigate('/visualize');
      }
    },
    [navigate, setActiveSheet, setActiveDashboard, dashboards, isVisualizationPage],
  );

  const handleAddSheet = useCallback(
    (event: React.MouseEvent) => {
      event.stopPropagation();
      addSheet();
      if (!isVisualizationPage) {
        navigate('/visualize');
      }
    },
    [addSheet, isVisualizationPage, navigate],
  );

  const handleAddDashboard = useCallback(
    (event: React.MouseEvent) => {
      event.stopPropagation();
      addDashboard();
      if (!isVisualizationPage) {
        navigate('/visualize');
      }
    },
    [addDashboard, isVisualizationPage, navigate],
  );

  // --- Tab reordering ---
  const [drag, setDrag] = useState<{ id: string; kind: TabKind; overId: string | null } | null>(null);

  const getTabDragProps = useCallback(
    (tabId: string, kind: TabKind): TabDragProps => ({
      draggable: true,
      onDragStart: (event) => {
        event.dataTransfer.effectAllowed = 'move';
        // Firefox only starts a drag when some data is set.
        event.dataTransfer.setData('text/plain', tabId);
        setDrag({ id: tabId, kind, overId: null });
      },
      onDragOver: (event) => {
        // Only tabs of the same kind accept the drop.
        if (!drag || drag.kind !== kind) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (drag.overId !== tabId) setDrag({ ...drag, overId: tabId });
      },
      onDrop: (event) => {
        if (!drag || drag.kind !== kind) return;
        event.preventDefault();
        if (drag.id !== tabId) reorderTab(kind, drag.id, tabId);
        setDrag(null);
      },
      onDragEnd: () => setDrag(null),
    }),
    [drag, reorderTab],
  );

  const getTabDragState = useCallback(
    (tabId: string, kind: TabKind): TabDragState => {
      if (!drag || drag.kind !== kind) return { dragging: false, dropSide: null };
      if (drag.overId !== tabId || drag.id === tabId) {
        return { dragging: drag.id === tabId, dropSide: null };
      }
      const items: Array<{ id: string }> = kind === 'dashboard' ? dashboards : sheets;
      const from = items.findIndex((item) => item.id === drag.id);
      const to = items.findIndex((item) => item.id === tabId);
      return { dragging: false, dropSide: from < to ? 'right' : 'left' };
    },
    [drag, sheets, dashboards],
  );

  return {
    contextMenu,
    openSheetMenu,
    closeContextMenu,
    renameDialog,
    newName,
    setNewName,
    closeRenameDialog,
    handleTabChange,
    handleAddSheet,
    handleAddDashboard,
    handleContextMenu,
    handleRenameClick,
    handleRenameConfirm,
    handleDuplicateClick,
    handleDeleteClick,
    getTabDragProps,
    getTabDragState,
  };
}
