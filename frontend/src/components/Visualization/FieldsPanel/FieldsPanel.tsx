// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useMemo, useEffect, useRef, useCallback, useState } from 'react';
import { Button, Collapse } from '@mui/material';
import LabelIcon from '@mui/icons-material/Label';
import FieldsSearch from './FieldsSearch';
import FieldCategory from './FieldCategory';
import SectionHeader from '../Properties/SectionHeader';
import VirtualColumnManager from '../../VirtualColumns/VirtualColumnManager';
import BinConfigDialog, { FieldStats } from '../../VirtualColumns/BinConfigDialog';
import { Field, VirtualColumnDefinition, VirtualTableDefinition } from '../../../types';
import { useFieldsPanelDrag, RemoveFromZone } from '../../../hooks/useFieldsPanelDrag';
import styles from './FieldsPanel.module.css';
import { useSelectionStore } from '../../../stores/selectionStore';
import { fetchFieldStats } from '../../../apiService';

// Sorting the field lists calls the comparator O(n log n) times, and it re-runs
// on every field edit (a datetime part/mode change reallocates availableFields).
// String.prototype.localeCompare re-derives ICU collation state on each call and
// is 1-2 orders of magnitude slower than a reused collator, which stalls the main
// thread once the field count reaches the thousands. Reuse one collator instance.
const fieldNameCollator = new Intl.Collator(undefined, { sensitivity: 'variant' });

interface FieldsPanelProps {
  availableFields: Field[];
  fieldsSearch: string;
  onFieldsSearchChange: (search: string) => void;
  onFieldUpdate: (fields: Field | Field[]) => void;
  /** Removes chips dragged out of a zone (axis, filter, encoding, ...) and dropped on the panel. */
  onRemoveFromZone: RemoveFromZone;
  /**
   * Names the table the "Create Bins..." action fetches column statistics
   * from. Everything else about picking a data source now lives in the
   * Data Source card beside this one — see VisualizationPage.
   */
  selectedDatabase: string;
  selectedTable: string;
  /** The JOIN or UNION the statistics have to cover, if there is one. */
  virtualTable?: VirtualTableDefinition | null;
  // Virtual columns props
  virtualColumns?: VirtualColumnDefinition[];
  onAddVirtualColumn?: (column: VirtualColumnDefinition) => void;
  onUpdateVirtualColumn?: (index: number, column: VirtualColumnDefinition) => void;
  onRemoveVirtualColumn?: (index: number) => void;
}

const FIELDS_EXPANDED_KEY = 'fieldsPanel.fields.expanded';

const FieldsPanel: React.FC<FieldsPanelProps> = ({
  availableFields,
  fieldsSearch,
  onFieldsSearchChange,
  onFieldUpdate,
  onRemoveFromZone,
  selectedDatabase,
  selectedTable,
  virtualTable,
  // Virtual columns props
  virtualColumns = [],
  onAddVirtualColumn,
  onUpdateVirtualColumn,
  onRemoveVirtualColumn
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [useRegex, setUseRegex] = useState(false);
  const [fieldsExpanded, setFieldsExpanded] = useState(() => {
    const stored = localStorage.getItem(FIELDS_EXPANDED_KEY);
    return stored === null ? true : stored === 'true';
  });

  useEffect(() => {
    localStorage.setItem(FIELDS_EXPANDED_KEY, String(fieldsExpanded));
  }, [fieldsExpanded]);

  // The collapsed layout (`fieldsSectionCollapsed`) drops the height bound that
  // keeps the virtualized lists small. Applying it on click, while the Collapse
  // animation is still running, lets each list box grow to its full content
  // height (fields * row height), so react-window mounts every row (thousands
  // of chips) just to hide them. Apply it only once the animation has finished.
  const [collapseExited, setCollapseExited] = useState(!fieldsExpanded);
  const collapsedLayout = !fieldsExpanded && collapseExited;
  
  // State for bin config dialog
  const [binDialogOpen, setBinDialogOpen] = useState(false);
  const [binDialogField, setBinDialogField] = useState<Field | null>(null);
  const [binDialogStats, setBinDialogStats] = useState<FieldStats | null>(null);
  const [binDialogError, setBinDialogError] = useState<string | null>(null);
  const binStatsRequestRef = useRef<AbortController | null>(null);
  
  // Get clearSelection action (stable reference, never causes re-render)
  const clearSelection = useSelectionStore((s: any) => s.clearSelection);
  
  // Use our custom hook for drag and drop functionality
  const {
    isDragOver,
    handleDragOver,
    handleDragLeave,
    handleDrop
  } = useFieldsPanelDrag(onRemoveFromZone);
  
  // Handle keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearSelection();
      }
    };
    
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [clearSelection]);
  
  // Handle clicks on empty space to clear selection
  const handleContainerClick = useCallback((e: React.MouseEvent) => {
    // Only clear if clicking directly on the container or fields list
    if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains(styles.fieldsList)) {
      clearSelection();
    }
  }, [clearSelection]);

  // Handle "Create Bins..." menu action
  const handleCreateBins = useCallback(async (field: Field) => {
    setBinDialogField(field);
    setBinDialogStats(null);
    setBinDialogError(null);
    setBinDialogOpen(true);
    
    // Fetch field statistics for the dialog. A request for an earlier field
    // must not fill in the dialog of this one.
    binStatsRequestRef.current?.abort();
    const request = new AbortController();
    binStatsRequestRef.current = request;
    try {
      const stats = await fetchFieldStats(
        selectedTable,
        field.columnName,
        selectedDatabase || undefined,
        virtualTable || undefined,
        request.signal
      );
      if (!request.signal.aborted) setBinDialogStats(stats);
    } catch (error) {
      if (request.signal.aborted) return;
      console.error('Failed to fetch field stats for binning:', error);
      setBinDialogError(error instanceof Error ? error.message : String(error));
    }
  }, [selectedTable, selectedDatabase, virtualTable]);

  const closeBinDialog = useCallback(() => {
    binStatsRequestRef.current?.abort();
    setBinDialogOpen(false);
    setBinDialogField(null);
    setBinDialogStats(null);
    setBinDialogError(null);
  }, []);

  // Handle saving binned field
  const handleSaveBinnedField = useCallback((virtualColumn: VirtualColumnDefinition) => {
    if (onAddVirtualColumn) {
      onAddVirtualColumn(virtualColumn);
    }
    closeBinDialog();
  }, [onAddVirtualColumn, closeBinDialog]);

  const { compiledSearchRegex, regexError, normalizedSearchTerm } = useMemo(() => {
    const trimmedSearch = fieldsSearch.trim();

    if (!trimmedSearch) {
      return {
        compiledSearchRegex: null as RegExp | null,
        regexError: null as string | null,
        normalizedSearchTerm: '',
      };
    }

    if (!useRegex) {
      return {
        compiledSearchRegex: null as RegExp | null,
        regexError: null as string | null,
        normalizedSearchTerm: trimmedSearch.toLowerCase(),
      };
    }

    try {
      return {
        compiledSearchRegex: new RegExp(trimmedSearch),
        regexError: null,
        normalizedSearchTerm: '',
      };
    } catch (error: any) {
      return {
        compiledSearchRegex: null as RegExp | null,
        regexError: error?.message || 'Invalid regex',
        normalizedSearchTerm: '',
      };
    }
  }, [fieldsSearch, useRegex]);

  // Create filter function that works with search term
  const filterBySearch = useMemo(() => (field: Field) => {
    if (!fieldsSearch.trim()) {
      return true;
    }

    const searchTargets = [
      field.columnName,
      field.displayAlias,
      field.aggregation,
      field.dataType,
    ].filter((value): value is string => Boolean(value));

    if (useRegex) {
      if (!compiledSearchRegex || regexError) {
        return true;
      }

      return searchTargets.some((value) => compiledSearchRegex.test(value));
    }

    return searchTargets.some((value) => value.toLowerCase().includes(normalizedSearchTerm));
  }, [compiledSearchRegex, fieldsSearch, normalizedSearchTerm, regexError, useRegex]);

  // Memoized filtered fields for better performance
  const filteredDimensions = useMemo(() => (
    availableFields
      .filter(field => field.type === 'dimension')
      .filter(filterBySearch)
      .sort((a, b) => fieldNameCollator.compare(a.columnName, b.columnName))
  ), [availableFields, filterBySearch]);

  const filteredMeasures = useMemo(() => (
    availableFields
      .filter(field => field.type === 'measure')
      .filter(filterBySearch)
      .sort((a, b) => fieldNameCollator.compare(a.columnName, b.columnName))
  ), [availableFields, filterBySearch]);

  return (
    <div ref={containerRef} className={styles.container} onClick={handleContainerClick}>
      <div className={`${styles.fieldsSection} ${collapsedLayout ? styles.fieldsSectionCollapsed : ''}`}>
      {/* Title row and search, above the field lists */}
      <div className={styles.header}>
        <SectionHeader
          title="Fields"
          icon={<LabelIcon fontSize="small" />}
          expanded={fieldsExpanded}
          onToggle={() => setFieldsExpanded((current) => !current)}
          controls="fields-panel-content"
        />
        {fieldsExpanded && (
          <div className={styles.headerSearch}>
            <div className={styles.searchField}>
              <FieldsSearch
                value={fieldsSearch}
                onChange={onFieldsSearchChange}
                error={useRegex && !!regexError}
                helperText={useRegex ? regexError || '' : ''}
              />
            </div>
            {/*
              Beside the search field it modifies, rather than up in the
              SectionHeader. All sizing is in `sx`: MUI's own Button styles and
              a CSS-module class have the same specificity, so which one won
              came down to stylesheet order. `.regexToggle` keeps only the
              wrapping rule, and `.toggleActive` keeps the active colours —
              renaming that one would silently break three guards in App.css.
            */}
            <Button
              size="small"
              variant="text"
              color="primary"
              className={`${styles.regexToggle} ${useRegex ? styles.toggleActive : ''}`}
              sx={{
                fontSize: 10,
                lineHeight: 1.1,
                minWidth: 0,
                minHeight: 20,
                px: '5px',
                py: 0,
                flexShrink: 0,
              }}
              aria-pressed={useRegex}
              onClick={() => setUseRegex((current) => !current)}
            >
              Regex
            </Button>
          </div>
        )}
      </div>
      <Collapse
        in={fieldsExpanded}
        timeout={200}
        className={styles.fieldsCollapse}
        onEnter={() => setCollapseExited(false)}
        onExited={() => setCollapseExited(true)}
      >
      <div
        id="fields-panel-content"
        className={`${styles.fieldsList} df-drop-target df-drop-target-remove ${isDragOver ? styles.dragOver : styles.normal}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {/* Virtual Columns at the top of Fields */}
        {onAddVirtualColumn && onUpdateVirtualColumn && onRemoveVirtualColumn && (
          <VirtualColumnManager
            virtualColumns={virtualColumns}
            availableColumns={availableFields.map(f => f.columnName)}
            onAdd={onAddVirtualColumn}
            onEdit={onUpdateVirtualColumn}
            onDelete={onRemoveVirtualColumn}
          />
        )}
        
        {/* Use FieldCategory component to eliminate duplication */}
        <FieldCategory 
          title="Dimensions"
          fields={filteredDimensions}
          onUpdate={onFieldUpdate}
          onCreateBins={onAddVirtualColumn ? handleCreateBins : undefined}
        />
        
        <FieldCategory 
          title="Measures"
          fields={filteredMeasures}
          onUpdate={onFieldUpdate}
          onCreateBins={onAddVirtualColumn ? handleCreateBins : undefined}
        />
      </div>
      </Collapse>
      </div>
      
      {/* Bin Config Dialog */}
      {binDialogField && (
        <BinConfigDialog
          open={binDialogOpen}
          sourceField={binDialogField.columnName}
          fieldStats={binDialogStats}
          statsError={binDialogError}
          existingNames={[
            ...availableFields.map(f => f.columnName),
            ...virtualColumns.map(vc => vc.name),
          ]}
          onSave={handleSaveBinnedField}
          onCancel={closeBinDialog}
        />
      )}
    </div>
  );
};

// Memoize FieldsPanel to prevent unnecessary re-renders
// PERFORMANCE NOTE: Callbacks (onFieldUpdate, onRemoveFromZone, etc.) are NOT compared
// because they are now stable thanks to refs pattern in useDragDrop and useFieldOperations.
// This prevents FieldsPanel from re-rendering when chart state changes.
export default React.memo(FieldsPanel, (prevProps, nextProps) => {
  // Only re-render if actual data changes - callbacks are stable
  return (
    prevProps.availableFields === nextProps.availableFields &&
    prevProps.fieldsSearch === nextProps.fieldsSearch &&
    prevProps.selectedDatabase === nextProps.selectedDatabase &&
    prevProps.selectedTable === nextProps.selectedTable &&
    prevProps.virtualTable === nextProps.virtualTable &&
    prevProps.virtualColumns === nextProps.virtualColumns
    // Callbacks NOT compared - they are now stable (see useDragDrop.ts, useFieldOperations.ts)
    // The metadata/JOIN/UNION/partition props moved out with the Data Source
    // card, which is memo-free, so they no longer need a clause here.
  );
});
