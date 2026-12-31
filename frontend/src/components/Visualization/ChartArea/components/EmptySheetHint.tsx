// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Box, Link, Typography } from '@mui/material';
import { useDataSource } from '../../../../contexts/DataSourceContext';
import { useTabletUi } from '../../../../hooks/useTabletUi';
import { useHelpPanelStore } from '../../../../stores';

const DRAG_STEPS = [
  <>Drag a field from <b>Fields</b> on the left to the upper shelf above, the X axis.</>,
  <>Drag another one to the lower shelf, the Y axis.</>,
  <>Open <b>Field Overrides</b> and drop a third one on <b>Color</b> to split the chart.</>,
];
/** Fields are not dragged by touch. */
const TAP_STEPS = [
  <>Tap a field under <b>Fields</b> and choose <b>X Axis</b>.</>,
  <>Tap another one and choose <b>Y Axis</b>.</>,
  <>Tap a third one and choose <b>Color</b> to split the chart.</>,
];

/** Shown in the editor instead of a chart while a sheet has no field on X or Y. */
const EmptySheetHint: React.FC = () => {
  const { dataSource } = useDataSource();
  const { isTablet } = useTabletUi();
  const openHelpPage = useHelpPanelStore((state) => state.openPage);

  return (
    <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', p: 3 }}>
      <Box sx={{ maxWidth: 480, textAlign: 'left', color: 'text.secondary' }}>
        <Typography component="h2" variant="h6" color="text.primary">Start your chart</Typography>
        {dataSource.selectedTable ? (
          <Box component="ol" sx={{ pl: 2.5, my: 1, '& li': { mb: 0.75 } }}>
            {(isTablet ? TAP_STEPS : DRAG_STEPS).map((step, index) => (
              <Typography key={index} component="li" variant="body1">{step}</Typography>
            ))}
          </Box>
        ) : (
          <Typography variant="body1" sx={{ my: 1 }}>
            Choose a table under <b>Data Source</b> on the left first.
          </Typography>
        )}
        <Typography variant="body2">
          With a short clip for each step:{' '}
          <Link component="button" variant="body2" onClick={() => openHelpPage('building-charts')} sx={{ verticalAlign: 'baseline' }}>
            Build a chart
          </Link>
        </Typography>
        <Typography variant="body2">
          How to zoom, filter and more: <b>?</b> at the top left, then <b>Chart controls</b>.
        </Typography>
      </Box>
    </Box>
  );
};

export default EmptySheetHint;
