// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { Box } from '@mui/material';
import PublicIcon from '@mui/icons-material/Public';
import { PropertyDropZone } from '../Properties/PropertyDropZone';
import { Field } from '../../../types';
import FieldChip from '../FieldChip';
import { parseDragData } from './overrideUtils';
import { resolveSingleEncodingDropField } from '../../../utils/singleEncodingZone';

interface RegionFieldControlProps {
  field: Field | null;
  onDrop: (field: Field) => void;
  onRemove: (fieldIds: string[]) => void;
}

/**
 * The map's Regions shelf: a discrete field whose values name the regions
 * (countries, states, or the user's own shapes) that the map fills.
 */
const RegionFieldControl: React.FC<RegionFieldControlProps> = ({ field, onDrop, onRemove }) => {
  const handleDrop = (e: React.DragEvent) => {
    const { field: droppedField, source } = parseDragData(e);
    if (!droppedField) return;
    const fieldToSet = resolveSingleEncodingDropField({
      field: droppedField,
      source,
      zoneSource: 'REGION_ZONE',
      requiredFlavour: 'discrete',
    });
    if (!fieldToSet) {
      console.warn('Regions field must be discrete (names or codes). Continuous fields are not supported.');
      return;
    }
    onDrop(fieldToSet);
  };

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', alignItems: 'center', gap: 0.5 }}>
      <Box sx={{ width: 28, height: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'text.secondary' }}>
        <PublicIcon fontSize="small" />
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <PropertyDropZone
          hasContent={field !== null}
          emptyMessage="Regions (names or codes)"
          variant="plain"
          onDrop={handleDrop}
        >
          {field && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0, width: '100%' }}>
              <FieldChip
                field={field}
                source="REGION_ZONE"
                onRemoveFromZone={(fieldIds) => onRemove(fieldIds)}
                onUpdate={(updatedField: Field | Field[]) => {
                  const nextField = Array.isArray(updatedField) ? updatedField[0] : updatedField;
                  onDrop(nextField);
                }}
              />
            </Box>
          )}
        </PropertyDropZone>
      </Box>
    </Box>
  );
};

export default RegionFieldControl;
