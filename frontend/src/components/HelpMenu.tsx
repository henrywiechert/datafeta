// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useState } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Menu,
  MenuItem,
  Tooltip,
  Typography,
} from '@mui/material';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import { useTabletUi } from '../hooks/useTabletUi';
import { IS_MAC } from '../utils/platform';
import { useHelpPanelStore, type HelpPage } from '../stores';
import { chartControls, TABLET_CHART_CONTROLS } from './chartControls';

/** The manual pages that open beside the chart, under the title of each page. */
const HELP_PAGES: [HelpPage, string][] = [
  ['field-basics', 'Field basics'],
  ['building-charts', 'Build a chart'],
  ['filtering', 'Filter your data'],
  ['combining-tables', 'Combine tables'],
  ['calculated-columns', 'Calculate new columns'],
  ['sheets-dashboards', 'Sheets and dashboards'],
  ['saving-sharing', 'Save and share'],
];

/** The ? button: help beside the chart, an overview of the chart controls, and the user manual. */
export default function HelpMenu() {
  const { isTablet } = useTabletUi();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [showControls, setShowControls] = useState(false);
  const openPage = useHelpPanelStore((state) => state.openPage);
  const closeMenu = () => setAnchor(null);
  const closeControls = () => setShowControls(false);

  return (
    <>
      <Tooltip title="Help">
        <IconButton
          size="small"
          aria-label="Help"
          aria-haspopup="menu"
          onClick={(event) => setAnchor(event.currentTarget)}
          sx={{ color: 'text.secondary' }}
        >
          <HelpOutlineIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Menu open={anchor !== null} anchorEl={anchor} onClose={closeMenu}>
        {HELP_PAGES.map(([page, title]) => (
          <MenuItem
            key={page}
            onClick={() => {
              closeMenu();
              openPage(page);
            }}
          >
            {title}
          </MenuItem>
        ))}
        <MenuItem
          onClick={() => {
            closeMenu();
            setShowControls(true);
          }}
        >
          Chart controls
        </MenuItem>
        <MenuItem
          onClick={() => {
            closeMenu();
            window.open('/help/', '_blank', 'noopener,noreferrer');
          }}
        >
          User manual
        </MenuItem>
      </Menu>
      <Dialog open={showControls} onClose={closeControls} maxWidth="md" fullWidth aria-labelledby="chart-controls-title">
        <DialogTitle id="chart-controls-title">Chart controls</DialogTitle>
        <DialogContent dividers>
          {(isTablet ? TABLET_CHART_CONTROLS : chartControls(IS_MAC)).map((group) => (
            <Box key={group.title} component="section" sx={{ mb: 2.5, '&:last-child': { mb: 0 } }}>
              <Typography component="h3" variant="subtitle1" sx={{ fontWeight: 600 }}>{group.title}</Typography>
              {group.note && <Typography variant="body2" color="text.secondary">{group.note}</Typography>}
              <Box
                component="dl"
                sx={{ display: 'grid', gridTemplateColumns: '2fr 3fr', columnGap: 3, rowGap: 1, mt: 1, mb: 0 }}
              >
                {group.controls.map((control) => (
                  <React.Fragment key={control.action}>
                    <Typography component="dt" variant="body2">{control.action}</Typography>
                    <Box component="dd" sx={{ m: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{control.how}</Typography>
                      {control.note && (
                        <Typography variant="body2" color="text.secondary">{control.note}</Typography>
                      )}
                    </Box>
                  </React.Fragment>
                ))}
              </Box>
            </Box>
          ))}
        </DialogContent>
        <DialogActions>
          <Button onClick={closeControls}>Close</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
