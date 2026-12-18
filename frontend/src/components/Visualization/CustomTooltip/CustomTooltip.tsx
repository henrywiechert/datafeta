// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FilterScope,
  TooltipField,
  TooltipFilterAction,
  TooltipRangeAction,
  PinnedTooltipComparison,
} from '../../../types';
import { sanitizeLinkHref } from '../../../utils/linkColumnUrl';
import { useTooltipPreferencesStore } from '../../../stores/tooltipPreferencesStore';
import './CustomTooltip.css';

// Re-export for backward compatibility
export type { TooltipField } from '../../../types';

interface CustomTooltipProps {
  x: number;
  y: number;
  fields: TooltipField[];
  visible: boolean;
  colorHex?: string; // Optional color mark representing the hovered chart element color
  pinnedComparison?: PinnedTooltipComparison;
  pinned?: boolean;
  onUnpin?: () => void;
  onFilterAction?: (action: TooltipFilterAction, field: TooltipField, scope?: FilterScope) => void;
  /** Show the "filter to visible values" action. Scatter charts set this. */
  allowFilterVisible?: boolean;
  autoExpandPinnedComparison?: boolean;
  onAutoExpandPinnedComparisonChange?: (enabled: boolean) => void;
  /** Column names whose values are URLs; rendered as links while pinned. */
  linkColumns?: string[];
}

function formatPercentDifference(value: number | undefined): string | null {
  if (value === undefined || !Number.isFinite(value)) return null;
  const rounded = Math.abs(value) >= 100 ? value.toFixed(0) : value.toFixed(1);
  return `${value > 0 ? '+' : ''}${rounded}%`;
}

/** Inline SVG icon for "keep only" filter (funnel) – 14×14 */
const KeepIcon: React.FC = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M10 18h4v-2h-4v2zM3 6v2h18V6H3zm3 7h12v-2H6v2z" />
  </svg>
);

/** Inline SVG icon for "exclude" filter (circle-slash) – 14×14 */
const ExcludeIcon: React.FC = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zM4 12c0-4.42 3.58-8 8-8 1.85 0 3.55.63 4.9 1.69L5.69 16.9A7.902 7.902 0 014 12zm8 8c-1.85 0-3.55-.63-4.9-1.69L18.31 7.1A7.902 7.902 0 0120 12c0 4.42-3.58 8-8 8z" />
  </svg>
);

/** Inline SVG icon for "filter visible" (funnel with list) – 14×14 */
const FilterVisibleIcon: React.FC = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M10 18h4v-2h-4v2zM3 6v2h18V6H3zm3 7h12v-2H6v2z" />
    <rect x="17" y="14" width="5" height="1.5" rx="0.5" />
    <rect x="17" y="17" width="5" height="1.5" rx="0.5" />
    <rect x="17" y="20" width="5" height="1.5" rx="0.5" />
  </svg>
);

const RANGE_ACTIONS: { action: TooltipRangeAction; glyph: string }[] = [
  { action: 'lte', glyph: '≤' },
  { action: 'eq', glyph: '=' },
  { action: 'gte', glyph: '≥' },
];

/** Inline SVG external-link icon – 11×11 */
const ExternalLinkIcon: React.FC = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z" />
    <path d="M19 19H5V5h6V3H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-6h-2v6z" />
  </svg>
);

/**
 * Global-filter modifier: Cmd on Mac, Ctrl on Windows and Linux.
 * Ctrl-click on a Mac opens the browser context menu, so Ctrl there stays a sheet filter.
 */
function usesCommandForGlobalFilter(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform);
}

function isGlobalFilterModifierDown(event: { ctrlKey: boolean; metaKey: boolean }): boolean {
  return usesCommandForGlobalFilter() ? event.metaKey : event.ctrlKey;
}

function isGlobalFilterModifierKey(event: KeyboardEvent): boolean {
  return event.key === (usesCommandForGlobalFilter() ? 'Meta' : 'Control');
}

/** Inline SVG close icon – 16×16 */
const CloseIconSvg: React.FC = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
    <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
  </svg>
);

/**
 * Custom HTML tooltip component with full CSS control.
 * Replaces Observable Plot's built-in SVG tooltips for better formatting.
 * Supports both normal and fullscreen modes.
 * When pinned, displays inline "keep only" / "exclude" filter action icons
 * for discrete fields and ≤ / = / ≥ buttons for continuous numeric fields.
 */
export const CustomTooltip: React.FC<CustomTooltipProps> = ({ 
  x, 
  y, 
  fields, 
  visible,
  colorHex,
  pinnedComparison,
  pinned = false,
  onUnpin,
  onFilterAction,
  autoExpandPinnedComparison = false,
  onAutoExpandPinnedComparisonChange,
  linkColumns,
  allowFilterVisible = false,
}) => {
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ x: number; y: number; anchor: string }>({ 
    x, 
    y, 
    anchor: 'right' 
  });
  // Preview only. The click event's modifier is what chooses sheet vs session,
  // so a keyup landing in the same moment as the click cannot desync them.
  const [globalModifier, setGlobalModifier] = useState(false);

  useEffect(() => {
    if (!pinned) {
      setGlobalModifier(false);
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (isGlobalFilterModifierKey(event)) setGlobalModifier(true);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (isGlobalFilterModifierKey(event)) setGlobalModifier(false);
    };
    const onBlur = () => setGlobalModifier(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [pinned]);

  // Smart positioning to prevent tooltip from going off-screen
  useEffect(() => {
    if (!visible || !tooltipRef.current) return;
    // Skip repositioning while pinned — keep the tooltip where it was pinned
    if (pinned) return;

    const tooltip = tooltipRef.current;
    const rect = tooltip.getBoundingClientRect();
    
    // Check if we're in fullscreen mode
    const fullscreenElement = (
      document.fullscreenElement ||
      (document as any).webkitFullscreenElement ||
      (document as any).mozFullScreenElement ||
      (document as any).msFullscreenElement
    ) as HTMLElement | null;

    // If in fullscreen, calculate bounds relative to fullscreen element
    // Otherwise, use viewport bounds
    const bounds = fullscreenElement 
      ? fullscreenElement.getBoundingClientRect()
      : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };

    const viewportWidth = bounds.width;
    const viewportHeight = bounds.height;
    
    let newX = x;
    let newY = y;
    let anchor = 'right';

    // Adjust coordinates if in fullscreen to be relative to fullscreen element
    if (fullscreenElement) {
      newX = x - bounds.left;
      newY = y - bounds.top;
    }

    // Check horizontal overflow
    if (newX + rect.width + 15 > viewportWidth) {
      // Position to left of cursor
      anchor = 'left';
    }

    // Check vertical overflow
    if (newY + rect.height / 2 > viewportHeight) {
      // Move up
      newY = viewportHeight - rect.height / 2 - 10;
    } else if (newY - rect.height / 2 < 0) {
      // Move down
      newY = rect.height / 2 + 10;
    }

    setPosition({ x: newX, y: newY, anchor });
  }, [x, y, visible, pinned]);

  // Always stay mounted to avoid repeated DOM insertions/deletions that would
  // trigger Bitwarden's shadow-root MutationObserver (getShadowRoot) on every hover.
  const hidden = !visible || fields.length === 0;

  /** Whether a field row should show filter action buttons */
  const isFilterable = (field: TooltipField) =>
    pinned && onFilterAction && field.sourceField?.flavour === 'discrete' && field.rawValue != null;

  /**
   * Whether a field row should show the ≤ / = / ≥ buttons.
   * Datetimes are left out: their range filter compares dates, not the number the row carries.
   * Synthetic Measure Values and table calculations have no column or alias a filter can target.
   */
  const isRangeFilterable = (field: TooltipField) => {
    const source = field.sourceField;
    return pinned && onFilterAction && source?.flavour === 'continuous'
      && source.dataType !== 'datetime' && !source.isSynthetic && !source.windowCalc
      && typeof field.rawValue === 'number' && Number.isFinite(field.rawValue);
  };

  const linkColumnSet = useMemo(() => new Set(linkColumns ?? []), [linkColumns]);

  /**
   * Whether a field row is a link column whose value is a usable http(s) URL.
   * Values that fail validation degrade to plain text.
   */
  const isLinkRow = (field: TooltipField): boolean => {
    const columnName = field.sourceField?.columnName;
    if (!columnName || !linkColumnSet.has(columnName)) return false;
    return sanitizeLinkHref(field.rawValue ?? field.value) !== undefined;
  };

  /**
   * Resolve a field's value to a safe href, or undefined to render plain text.
   *
   * Returns a value only while pinned: the tooltip is `pointer-events: none`
   * on hover and only `.custom-tooltip--pinned` re-enables them, so an anchor
   * rendered on hover would be unclickable. On hover the row still gets the
   * link styling as an affordance (see `isLinkRow`), it just is not an <a>.
   *
   * Also suppressed when `extraCount` is set: the cell aggregates several
   * distinct values, so the one displayed is not an unambiguous target.
   */
  const resolveHref = (field: TooltipField): string | undefined => {
    if (!isLinkRow(field)) return undefined;
    if (!pinned) return undefined;
    if (field.extraCount != null && field.extraCount > 0) return undefined;
    return sanitizeLinkHref(field.rawValue ?? field.value);
  };

  const stopTooltipControlPropagation = (event: React.SyntheticEvent) => {
    event.stopPropagation();
  };

  const handleUnpinClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    stopTooltipControlPropagation(event);
    onUnpin?.();
  };

  const handleFilterActionClick = (
    action: TooltipFilterAction,
    field: TooltipField,
    event: React.MouseEvent<HTMLButtonElement>
  ) => {
    stopTooltipControlPropagation(event);
    const scope: FilterScope = isGlobalFilterModifierDown(event) ? 'session' : 'sheet';
    onFilterAction?.(action, field, scope);
  };

  const keepTitle = globalModifier ? 'Keep only, all sheets' : 'Keep only';
  const excludeTitle = globalModifier ? 'Exclude, all sheets' : 'Exclude';
  const filterVisibleTitle = globalModifier
    ? 'Filter to all visible values, all sheets'
    : 'Filter to all visible values';

  const handleAutoExpandPinnedComparisonToggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    stopTooltipControlPropagation(event);
    onAutoExpandPinnedComparisonChange?.(!autoExpandPinnedComparison);
  };

  const hoverDisabled = useTooltipPreferencesStore((s) => s.hoverDisabled);
  const setHoverDisabled = useTooltipPreferencesStore((s) => s.setHoverDisabled);

  const handleHoverDisabledToggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    stopTooltipControlPropagation(event);
    setHoverDisabled(!hoverDisabled);
  };

  const showComparisonToggle = pinned && Boolean(pinnedComparison);
  const showComparisonPanel = Boolean(pinnedComparison && autoExpandPinnedComparison);

  const comparisonPanel = pinnedComparison ? (
    <div className="custom-tooltip__comparison-panel">
      <div className="custom-tooltip__comparison-title">{pinnedComparison.title}</div>
      <div className="custom-tooltip__comparison-subtitle">
        {pinnedComparison.xLabel}: {pinnedComparison.xFormattedValue}
      </div>
      <div className="custom-tooltip__comparison-list">
        {pinnedComparison.items.map((item) => {
          const formattedDelta = formatPercentDifference(item.percentDifference);
          return (
            <div
              key={`${item.seriesKey}-${item.formattedValue}`}
              className={`custom-tooltip__comparison-item${item.isSelected ? ' custom-tooltip__comparison-item--selected' : ''}`}
            >
              <span
                className="custom-tooltip__comparison-swatch"
                style={item.colorHex ? { backgroundColor: item.colorHex } : undefined}
              />
              <span className="custom-tooltip__comparison-series">{item.seriesLabel}</span>
              <span className="custom-tooltip__comparison-value">{item.formattedValue ?? item.value}</span>
              {formattedDelta && (
                <span className="custom-tooltip__comparison-delta">{formattedDelta}</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  ) : null;

  return (
    <div 
      ref={tooltipRef}
      className={`custom-tooltip custom-tooltip--${position.anchor}${pinned ? ' custom-tooltip--pinned' : ''}`}
      // data-form-type hints password-manager extensions (Bitwarden, 1Password, etc.)
      // to skip scanning this element for autofill targets.
      data-form-type="other"
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
        display: hidden ? 'none' : 'block',
        // Vertical color bar on the left when colorHex is provided
        ...(colorHex && !hidden ? { borderLeft: `8px solid ${colorHex}`, paddingLeft: 12 } : {})
      }}
    >
      {/* Close button for pinned tooltip */}
      {pinned && onUnpin && (
        <button
          className="custom-tooltip__close"
          type="button"
          onClick={handleUnpinClick}
          onMouseDown={stopTooltipControlPropagation}
          aria-label="Close tooltip"
        >
          <CloseIconSvg />
        </button>
      )}

      {fields.map((field, idx) => {
        const href = resolveHref(field);
        const linkStyled = isLinkRow(field);
        const displayValue = field.formattedValue !== undefined ? field.formattedValue : field.value;
        return (
        <div key={idx} className="custom-tooltip__row">
          <span className="custom-tooltip__label">{field.label}:</span>
          <span className={`custom-tooltip__value${linkStyled ? ' custom-tooltip__value--link' : ''}`}>
            {href ? (
              <a
                className="custom-tooltip__link"
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                title={href}
                onMouseDown={stopTooltipControlPropagation}
                onClick={stopTooltipControlPropagation}
              >
                <span className="custom-tooltip__link-text">{displayValue}</span>
                <ExternalLinkIcon />
              </a>
            ) : linkStyled ? (
              // Pin the tooltip to make this clickable — see resolveHref.
              <span className="custom-tooltip__link-hint" title="Pin the tooltip to open this link">
                <span className="custom-tooltip__link-text">{displayValue}</span>
                <ExternalLinkIcon />
              </span>
            ) : (
              displayValue
            )}
            {field.extraCount != null && field.extraCount > 0 && (
              <span className="custom-tooltip__extra-count" title={`${field.extraCount} more value${field.extraCount === 1 ? '' : 's'} exist for this cell`}>
                {' '}(+{field.extraCount} more)
              </span>
            )}
          </span>
          {/* Inline filter action icons for discrete fields when pinned */}
          {isFilterable(field) && (
            <span className={`custom-tooltip__actions${globalModifier ? ' custom-tooltip__actions--global' : ''}`}>
              <button
                className="custom-tooltip__action-btn custom-tooltip__action-btn--keep"
                title={keepTitle}
                type="button"
                onClick={(event) => handleFilterActionClick('keep', field, event)}
                onMouseDown={stopTooltipControlPropagation}
              >
                <KeepIcon />
              </button>
              <button
                className="custom-tooltip__action-btn custom-tooltip__action-btn--exclude"
                title={excludeTitle}
                type="button"
                onClick={(event) => handleFilterActionClick('exclude', field, event)}
                onMouseDown={stopTooltipControlPropagation}
              >
                <ExcludeIcon />
              </button>
              {allowFilterVisible && (
                <button
                  className="custom-tooltip__action-btn custom-tooltip__action-btn--filter-visible"
                  title={filterVisibleTitle}
                  type="button"
                  onClick={(event) => handleFilterActionClick('filter-visible', field, event)}
                  onMouseDown={stopTooltipControlPropagation}
                >
                  <FilterVisibleIcon />
                </button>
              )}
            </span>
          )}
          {isRangeFilterable(field) && (
            <span className={`custom-tooltip__actions${globalModifier ? ' custom-tooltip__actions--global' : ''}`}>
              {RANGE_ACTIONS.map(({ action, glyph }) => (
                <button
                  key={action}
                  className="custom-tooltip__action-btn custom-tooltip__action-btn--range"
                  title={`Keep values ${glyph} ${displayValue}${globalModifier ? ', all sheets' : ''}`}
                  type="button"
                  onClick={(event) => handleFilterActionClick(action, field, event)}
                  onMouseDown={stopTooltipControlPropagation}
                >
                  {glyph}
                </button>
              ))}
            </span>
          )}
        </div>
        );
      })}

      {(pinned || showComparisonPanel) && (
        <div className="custom-tooltip__comparison">
          {pinned && (
            <div className="custom-tooltip__toggles">
              {showComparisonToggle && (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={autoExpandPinnedComparison}
                  aria-label="Show all values"
                  className="custom-tooltip__comparison-mode"
                  onMouseDown={stopTooltipControlPropagation}
                  onClick={handleAutoExpandPinnedComparisonToggle}
                >
                  <span className={`custom-tooltip__comparison-mode-box${autoExpandPinnedComparison ? ' custom-tooltip__comparison-mode-box--checked' : ''}`} aria-hidden="true" />
                  <span className="custom-tooltip__comparison-mode-label">Show all values</span>
                </button>
              )}
              <button
                type="button"
                role="checkbox"
                aria-checked={hoverDisabled}
                aria-label="Disable Tooltip"
                title="Show tooltips only when clicking a mark"
                className="custom-tooltip__comparison-mode"
                onMouseDown={stopTooltipControlPropagation}
                onClick={handleHoverDisabledToggle}
              >
                <span className={`custom-tooltip__comparison-mode-box${hoverDisabled ? ' custom-tooltip__comparison-mode-box--checked' : ''}`} aria-hidden="true" />
                <span className="custom-tooltip__comparison-mode-label">Disable Tooltip</span>
              </button>
            </div>
          )}
          {showComparisonPanel && comparisonPanel}
        </div>
      )}
    </div>
  );
};

