// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useState } from 'react';
import {
  Divider,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  ListSubheader,
  Menu,
  MenuItem,
  Tooltip,
  Typography,
} from '@mui/material';
import UndoIcon from '@mui/icons-material/Undo';
import RedoIcon from '@mui/icons-material/Redo';
import CenterFocusStrongIcon from '@mui/icons-material/CenterFocusStrong';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import styles from './Dashboard.module.css';
import SheetView, { SheetViewControls } from '../Visualization/SheetView/SheetView';
import { DashboardLayoutOp, DashboardTileNode, Sheet } from '../../types';

/** What every tile needs from its dashboard. */
export interface DashboardTileActions {
  sheets: Sheet[];
  /** Sheets not yet on this dashboard: a sheet may be shown only once. */
  availableSheets: Sheet[];
  apply: (op: DashboardLayoutOp) => void;
  openInEditor: (sheetId: string) => void;
}

interface DashboardTileProps {
  tile: DashboardTileNode;
  actions: DashboardTileActions;
}

/** A tile shows one sheet live; an empty tile offers the sheets to choose from. */
const DashboardTile: React.FC<DashboardTileProps> = ({ tile, actions }) => {
  const sheet = tile.sheetId ? actions.sheets.find((candidate) => candidate.id === tile.sheetId) : undefined;

  if (!sheet) {
    return (
      <div className={styles.tile}>
        <TileHeader title="Empty tile" tile={tile} actions={actions} />
        <div className={styles.picker}>
          {actions.availableSheets.length > 0 ? (
            <>
              <Typography variant="body2" color="text.secondary">
                Choose a sheet for this tile
              </Typography>
              <List dense aria-label="Sheets to show">
                {actions.availableSheets.map((candidate) => (
                  <ListItemButton
                    key={candidate.id}
                    onClick={() => actions.apply({ kind: 'setSheet', tileId: tile.id, sheetId: candidate.id })}
                  >
                    <ListItemText primary={candidate.name} />
                  </ListItemButton>
                ))}
              </List>
            </>
          ) : (
            <Typography variant="body2" color="text.secondary">
              Every sheet is already on this dashboard.
            </Typography>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.tile}>
      <SheetView
        sheetId={sheet.id}
        header={(controls) => (
          <TileHeader title={sheet.name} tile={tile} actions={actions} controls={controls} />
        )}
      />
    </div>
  );
};

interface TileHeaderProps {
  title: string;
  tile: DashboardTileNode;
  actions: DashboardTileActions;
  /** Present for a tile that shows a sheet. */
  controls?: SheetViewControls;
}

const TileHeader: React.FC<TileHeaderProps> = ({ title, tile, actions, controls }) => (
  <div className={styles.header}>
    <span className={styles.title} title={title}>
      {title}
    </span>
    <div className={styles.tools}>
      {controls && tile.sheetId && (
        <>
          <ToolButton label="Undo" disabled={!controls.canUndo} onClick={controls.onUndo}>
            <UndoIcon fontSize="small" />
          </ToolButton>
          <ToolButton label="Redo" disabled={!controls.canRedo} onClick={controls.onRedo}>
            <RedoIcon fontSize="small" />
          </ToolButton>
          <ToolButton label="Reset zoom" disabled={!controls.hasActiveZoomFilters} onClick={controls.onZoomReset}>
            <CenterFocusStrongIcon fontSize="small" />
          </ToolButton>
          <ToolButton label="Open in editor" onClick={() => actions.openInEditor(tile.sheetId!)}>
            <EditOutlinedIcon fontSize="small" />
          </ToolButton>
        </>
      )}
      <TileMenu title={title} tile={tile} actions={actions} />
    </div>
  </div>
);

interface ToolButtonProps {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

const ToolButton: React.FC<ToolButtonProps> = ({ label, disabled = false, onClick, children }) => (
  <Tooltip title={label}>
    {/* A disabled button fires no events, so the tooltip needs a wrapper. */}
    <span>
      <IconButton size="small" aria-label={label} disabled={disabled} onClick={onClick}>
        {children}
      </IconButton>
    </span>
  </Tooltip>
);

const TileMenu: React.FC<Omit<TileHeaderProps, 'controls'>> = ({ title, tile, actions }) => {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const run = (op: DashboardLayoutOp) => {
    setAnchor(null);
    actions.apply(op);
  };

  return (
    <>
      <Tooltip title="Tile menu">
        <IconButton size="small" aria-label={`Tile menu for ${title}`} onClick={(event) => setAnchor(event.currentTarget)}>
          <MoreVertIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Menu open={anchor !== null} anchorEl={anchor} onClose={() => setAnchor(null)}>
        {actions.availableSheets.length > 0 && (
          <ListSubheader>{tile.sheetId ? 'Change sheet' : 'Show sheet'}</ListSubheader>
        )}
        {actions.availableSheets.map((candidate) => (
          <MenuItem
            key={candidate.id}
            onClick={() => run({ kind: 'setSheet', tileId: tile.id, sheetId: candidate.id })}
          >
            {candidate.name}
          </MenuItem>
        ))}
        {actions.availableSheets.length > 0 && <Divider />}
        <MenuItem onClick={() => run({ kind: 'split', tileId: tile.id, orientation: 'horizontal' })}>
          Split right
        </MenuItem>
        <MenuItem onClick={() => run({ kind: 'split', tileId: tile.id, orientation: 'vertical' })}>
          Split below
        </MenuItem>
        <MenuItem onClick={() => run({ kind: 'remove', tileId: tile.id })}>Remove tile</MenuItem>
      </Menu>
    </>
  );
};

export default DashboardTile;
