// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useId, useRef, RefObject } from 'react';
import { SERIES_END_LABEL_CLASS } from '../../../../observable-plot-generator/utils/seriesEndLabels';
import { encodeCatValue } from '../../stampColorCategories';
import { LEGEND_STACK_ATTR } from '../../Legend/LegendStack';
import { OVERLAY_NO_HIGHLIGHT_CLASS } from '../../../../observable-plot-generator/overlays/types';

// ---------------------------------------------------------------------------
// Attribute-based highlight strategy
//
// SVG mark elements are stamped with `data-cat` attributes at render time
// (see stampColorCategories.ts).  This hook builds a CSS sheet that dims all
// data marks except those whose `data-cat` value matches a selected category.
//
// Matching by category value (not fill colour) is critical because the
// palette wraps when there are more categories than colours, so multiple
// categories can share the same colour.
// ---------------------------------------------------------------------------

// The attribute's value is the hook instance's id: the stylesheet lives in
// <head>, so its rules must match only this instance's container when several
// charts are on the page.
const HL_ATTR = 'data-series-hl';

// ---------------------------------------------------------------------------
// CSS generation
// ---------------------------------------------------------------------------

/** Escape a string for use inside a CSS `[attr="…"]` value. */
function cssEscapeAttrValue(s: string): string {
  // Escape backslashes/double-quotes, then escape ASCII control chars by codepoint.
  const escaped = s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  let out = '';
  for (let i = 0; i < escaped.length; i += 1) {
    const ch = escaped[i];
    const code = ch.charCodeAt(0);
    out += code <= 0x1f ? `\\${code.toString(16)} ` : ch;
  }
  return out;
}

function buildHighlightCSS(values: any[], instanceId: string): string {
  const hlSel = `[${HL_ATTR}="${cssEscapeAttrValue(instanceId)}"]`;

  // 1. Dim every data mark inside the container
  const dimSelectors = [
    `${hlSel} svg circle[fill]`,
    `${hlSel} svg rect[fill]`,
    `${hlSel} svg path[fill]:not([fill="none"])`,
    `${hlSel} svg path[stroke]:not([stroke="none"])`,
    `${hlSel} svg line[stroke]:not([stroke="none"])`,
    // Series-end labels are per-series too, so they must dim with their line.
    `${hlSel} svg g.${SERIES_END_LABEL_CLASS} text`,
  ];

  // 2. Restore marks that match one of the selected category values
  const restoreSelectors: string[] = [];
  for (const v of values) {
    const encoded = cssEscapeAttrValue(encodeCatValue(v));
    restoreSelectors.push(
      `${hlSel} svg circle[data-cat="${encoded}"]`,
      `${hlSel} svg rect[data-cat="${encoded}"]`,
      `${hlSel} svg path[data-cat="${encoded}"]`,
      `${hlSel} svg line[data-cat="${encoded}"]`,
      `${hlSel} svg text[data-cat="${encoded}"]`,
    );
  }

  // 3. Slightly un-dim a mark when the tooltip highlight class is present
  const hoverSelectors = [
    `${hlSel} svg circle[fill].chart-mark--highlighted`,
    `${hlSel} svg rect[fill].chart-mark--highlighted`,
    `${hlSel} svg path.chart-mark--highlighted`,
    `${hlSel} svg line.chart-mark--highlighted`,
  ];

  // 4. Never dim grid / axis / frame decoration, nor the legends
  const protectSelectors = [
    `${hlSel} svg [aria-label*="grid" i] *`,
    `${hlSel} svg [aria-label*="axis" i] *`,
    `${hlSel} svg [aria-label*="frame" i] *`,
    // Overlays that summarise the cell or aggregate rows (reference lines, hexbin).
    `${hlSel} svg g.${OVERLAY_NO_HIGHLIGHT_CLASS} *`,
    // The legends sit in the container too: their size and shape swatches are no marks.
    `${hlSel} [${LEGEND_STACK_ATTR}] svg *`,
  ];

  const rules: string[] = [
    `${dimSelectors.join(',\n')} {\n  opacity: 0.04;\n}`,
    `${hoverSelectors.join(',\n')} {\n  opacity: 0.18;\n}`,
  ];

  if (restoreSelectors.length > 0) {
    rules.push(`${restoreSelectors.join(',\n')} {\n  opacity: 1 !important;\n}`);
  }

  rules.push(`${protectSelectors.join(',\n')} {\n  opacity: 1 !important;\n}`);

  return rules.join('\n');
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/**
 * Dim chart marks whose category value does not match the highlighted set.
 *
 * The heavy lifting is done at render time by `stampColorCategories` which
 * writes `data-cat` attributes on SVG elements.  This hook only needs to
 * inject a CSS stylesheet that targets those attributes — no JavaScript
 * iteration over DOM elements is required at highlight time.
 */
export function useSeriesHighlight(
  containerRef: RefObject<HTMLDivElement | null>,
  highlightedValues: any[] | null,
  colorFieldName: string | null,
  onClear?: () => void,
): void {
  const styleElRef = useRef<HTMLStyleElement | null>(null);
  const instanceId = useId();
  const active = !!(highlightedValues && highlightedValues.length > 0 && colorFieldName);

  // --- Apply / clear the highlight stylesheet ----------------------------
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    if (!active) {
      container.removeAttribute(HL_ATTR);
      if (styleElRef.current) styleElRef.current.textContent = '';
      return;
    }

    // Lazily create the <style> element once
    if (!styleElRef.current) {
      styleElRef.current = document.createElement('style');
      styleElRef.current.setAttribute('data-series-highlight', '');
      document.head.appendChild(styleElRef.current);
    }

    styleElRef.current.textContent = buildHighlightCSS(highlightedValues!, instanceId);
    container.setAttribute(HL_ATTR, instanceId);
  }, [containerRef, highlightedValues, colorFieldName, active, instanceId]);

  // --- Remove <style> on unmount -----------------------------------------
  useEffect(() => {
    const container = containerRef.current;
    return () => {
      container?.removeAttribute(HL_ATTR);
      if (styleElRef.current) {
        styleElRef.current.remove();
        styleElRef.current = null;
      }
    };
  }, [containerRef]);

  // --- Escape key clears the highlight -----------------------------------
  useEffect(() => {
    if (!active || !onClear) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClear();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [active, onClear]);
}
