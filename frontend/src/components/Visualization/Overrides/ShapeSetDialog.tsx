// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * ShapeSetDialog – loads the user's own region shapes (GeoJSON or TopoJSON)
 * for the map's choropleth. The file is read in the browser; nothing is
 * uploaded. Before anything is drawn, the dialog shows how many of the data's
 * region values the chosen properties match, since a wrong property is the
 * likeliest mistake.
 */
import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  TextField,
  Typography,
} from '@mui/material';
import { registerShapeSet, type ShapeSet } from '../../../utils/mapShapeSets';
import {
  buildShapeSet,
  countRepeatedCodes,
  countShapeMatches,
  readShapeFile,
  ShapeImportError,
  suggestShapeProperties,
  type ParsedShapes,
} from '../../../utils/shapeImport';

const NO_NAME = '';

interface ShapeSetDialogProps {
  open: boolean;
  onClose: () => void;
  /** The region column's distinct values, to preselect and check the properties against. */
  values: string[];
  onLoaded: (set: ShapeSet) => void;
}

export default function ShapeSetDialog({ open, onClose, values, onLoaded }: ShapeSetDialogProps) {
  const [parsed, setParsed] = useState<ParsedShapes | null>(null);
  const [fileName, setFileName] = useState('');
  const [name, setName] = useState('');
  const [source, setSource] = useState('');
  const [codeProperty, setCodeProperty] = useState('');
  const [nameProperty, setNameProperty] = useState(NO_NAME);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setParsed(null);
    setFileName('');
    setName('');
    setSource('');
    setError(null);
  }, [open]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const result = await readShapeFile(file);
      const suggestion = suggestShapeProperties(result, values);
      setParsed(result);
      setFileName(file.name);
      setName(file.name.replace(/\.[^.]*$/, ''));
      setCodeProperty(suggestion.codeProperty);
      setNameProperty(suggestion.nameProperty ?? NO_NAME);
    } catch (err) {
      setParsed(null);
      setError(err instanceof ShapeImportError ? err.message : 'The file could not be read.');
    }
  };

  const handleLoad = () => {
    if (!parsed) return;
    try {
      const set = buildShapeSet(parsed, {
        name: name.trim() || fileName,
        source: source.trim(),
        codeProperty,
        nameProperty: nameProperty === NO_NAME ? null : nameProperty,
      });
      registerShapeSet(set);
      onLoaded(set);
      onClose();
    } catch (err) {
      setError(err instanceof ShapeImportError ? err.message : 'The shapes could not be loaded.');
    }
  };

  const matched = parsed
    ? countShapeMatches(parsed, nameProperty === NO_NAME ? [codeProperty] : [codeProperty, nameProperty], values)
    : 0;
  const repeated = parsed ? countRepeatedCodes(parsed, codeProperty) : 0;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth aria-labelledby="shape-set-title">
      <DialogTitle id="shape-set-title">Load own shapes</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          A GeoJSON or TopoJSON file with the areas to fill (districts, postcodes, sales territories), in longitude and
          latitude. It is read in your browser and saved with the configuration.
        </Typography>
        {error && <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError(null)}>{error}</Alert>}
        <Button variant="outlined" component="label" size="small">
          {parsed ? 'Choose another file' : 'Choose file…'}
          <input
            hidden
            type="file"
            accept=".geojson,.json,.topojson,application/json,application/geo+json"
            onChange={(e) => {
              handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </Button>
        {parsed && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, mt: 2 }}>
            <Typography variant="body2">
              {parsed.shapes.length.toLocaleString('en-US')} shapes in {fileName}
              {parsed.skipped > 0 && ` (${parsed.skipped} without an area skipped)`}
            </Typography>
            <TextField
              select
              size="small"
              label="Code property"
              value={codeProperty}
              onChange={(e) => setCodeProperty(e.target.value)}
            >
              {parsed.properties.map((property) => (
                <MenuItem key={property} value={property}>{property}</MenuItem>
              ))}
            </TextField>
            <TextField
              select
              size="small"
              label="Name property (optional)"
              value={nameProperty}
              onChange={(e) => setNameProperty(e.target.value)}
            >
              <MenuItem value={NO_NAME}>(none)</MenuItem>
              {parsed.properties.map((property) => (
                <MenuItem key={property} value={property}>{property}</MenuItem>
              ))}
            </TextField>
            <Alert severity={values.length === 0 || matched === 0 ? 'warning' : matched < values.length ? 'info' : 'success'}>
              {values.length === 0
                ? 'There are no region values in the data to check against.'
                : `${matched.toLocaleString('en-US')} of ${values.length.toLocaleString('en-US')} values match these shapes.`}
            </Alert>
            {repeated > 0 && (
              <Alert severity="warning">
                {repeated.toLocaleString('en-US')} shapes share their code with another shape, so they become one
                region each. A name used as the code merges shapes such as a city and its surrounding district.
              </Alert>
            )}
            <TextField size="small" label="Name of the set" value={name} onChange={(e) => setName(e.target.value)} />
            <TextField
              size="small"
              label="Source (shown on the map)"
              placeholder="e.g. © GeoBasis-DE / BKG"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            />
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={handleLoad} disabled={!parsed || !codeProperty}>Load</Button>
      </DialogActions>
    </Dialog>
  );
}
