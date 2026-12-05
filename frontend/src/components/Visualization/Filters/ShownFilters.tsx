// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useCallback, useEffect, useRef } from 'react';
import { IconButton } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import PublicIcon from '@mui/icons-material/Public';
import { Field, FilterConfig, FilterMetadata } from '../../../types';
import { FilterControlsApi, useFilterControls } from '../../../contexts/FilterControlsContext';
import { useFieldDisplayName } from '../../../hooks/useFieldDisplayName';
import { isSameFilterConfig } from '../../../utils/filterApplyPending';
import FilterControl from './FilterControl';
import legendStyles from '../Legend/LegendPanel.module.css';
import styles from './ShownFilters.module.css';

/** Quiet time after the last edit before a shown filter is applied to the chart. */
const APPLY_DEBOUNCE_MS = 400;

interface ShownFilterCardProps {
  field: Field;
  config: FilterConfig | undefined;
  metadata: FilterMetadata | undefined;
  isSession: boolean;
  isDisabled: boolean;
  api: FilterControlsApi;
}

const ShownFilterCard: React.FC<ShownFilterCardProps> = ({
  field,
  config,
  metadata,
  isSession,
  isDisabled,
  api,
}) => {
  const getDisplayName = useFieldDisplayName();
  const fieldId = field.id;

  const apiRef = useRef(api);
  apiRef.current = api;
  const configRef = useRef(config);
  configRef.current = config;

  // The controls also report their value from effects, not only from user
  // input: DateTimeRangeFilter does so when it mounts. Since a shown filter
  // applies without an Apply button, those reports are ignored until the user
  // has touched the card, so showing a filter or switching to a sheet never
  // re-queries by itself. Pointer, key and input events all count as touching:
  // a value synced from props fires none of them.
  const interactedRef = useRef(false);
  const markInteracted = useCallback(() => {
    interactedRef.current = true;
  }, []);

  const pendingRef = useRef<FilterConfig | null>(null);
  const timerRef = useRef<number | null>(null);

  const flushPending = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (pending) apiRef.current.applyFilterConfig(fieldId, pending);
  }, [fieldId]);

  const scheduleApply = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(flushPending, APPLY_DEBOUNCE_MS);
  }, [flushPending]);

  useEffect(() => flushPending, [flushPending]);

  const handleConfigChange = useCallback((next: FilterConfig) => {
    if (!interactedRef.current || isSameFilterConfig(next, configRef.current)) return;

    apiRef.current.updateFilterConfig(fieldId, next);
    pendingRef.current = next;

    // The range control commits on release, blur or Enter, so each change is
    // already a finished edit. The others report every click or keystroke.
    if (next.type === 'continuous') {
      flushPending();
    } else {
      scheduleApply();
    }
  }, [fieldId, flushPending, scheduleApply]);

  const displayName = getDisplayName(field);
  const title = isDisabled ? `${displayName} (disabled)` : displayName;
  const { toggleFilterShown } = api;

  return (
    <div
      className={`${styles.card}${isDisabled ? ` ${styles.disabled}` : ''}`}
      onPointerDownCapture={markInteracted}
      onKeyDownCapture={markInteracted}
      onInputCapture={markInteracted}
    >
      <div className={`${legendStyles.header} ${styles.header}`}>
        {isSession && (
          <span className={styles.scopeIcon} title="Global filter (applies to all sheets)">
            <PublicIcon sx={{ fontSize: 14 }} />
          </span>
        )}
        <span className={`${legendStyles.title} ${styles.title}`} title={title}>
          {title}
        </span>
        {toggleFilterShown && (
          <IconButton
            size="small"
            className={styles.hideButton}
            aria-label={`Hide filter ${displayName}`}
            title="Hide filter"
            onClick={() => toggleFilterShown(fieldId)}
          >
            <CloseIcon sx={{ fontSize: 14 }} />
          </IconButton>
        )}
      </div>
      <div className={styles.body}>
        <FilterControl
          field={field}
          filterConfig={config}
          filterMetadata={metadata}
          onConfigChange={handleConfigChange}
          variant="list"
        />
      </div>
    </div>
  );
};

/**
 * The filters a sheet shows next to its chart, one card each, in the order of
 * the Filters panel. A discrete filter is a plain multi-select value list; its
 * list options stay in the panel. Changes apply to the chart without the Apply
 * button.
 * Renders nothing when no filter is shown.
 */
const ShownFilters: React.FC = () => {
  const api = useFilterControls();
  if (!api) return null;

  const { effective } = api;
  const shownFields = effective.fields.filter((field) => effective.shownFilterIds.has(field.id));

  return (
    <>
      {shownFields.map((field) => (
        <ShownFilterCard
          key={field.id}
          field={field}
          config={effective.configurations[field.id]}
          metadata={effective.metadata[field.id]}
          isSession={effective.sessionFilterIds.has(field.id)}
          isDisabled={effective.disabledFilterIds.has(field.id)}
          api={api}
        />
      ))}
    </>
  );
};

export default ShownFilters;
