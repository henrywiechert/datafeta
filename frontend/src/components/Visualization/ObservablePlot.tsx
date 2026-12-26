// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useContext, useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import * as Plot from '@observablehq/plot';
import ChartErrorMessage from './ChartErrorMessage';
import { CustomTooltip } from './CustomTooltip/CustomTooltip';
import { useChartTooltip } from '../../hooks/useChartTooltip';
import { useFullscreenPortalTarget } from '../../hooks/useFullscreenPortalTarget';
import { useElementSize } from '../../hooks/useElementSize';
import { CustomTooltipConfig } from '../../types';
import { addTooltipListeners } from './CustomTooltip/addTooltipListeners';
import { deOverlapSeriesLabels } from './deOverlapSeriesLabels';
import { stampColorCategories } from './stampColorCategories';
import { flattenSymbolTransforms } from './flattenSymbolTransforms';
import { frameAreaFromOptions, scaleMarkSizes, type PlotSize } from './scaleMarkSizes';
import { hoistPlotStyles } from './hoistPlotStyles';
import { PREVIEW_LAYER_ATTR } from './ChartGrid/viewport/previewLayer';
import { attachCrosshairSync, CrosshairSyncContext } from './crosshairSync';
import type { CrosshairSpec } from '../../observable-plot-generator/overlays/types';

interface FrameExtras {
  /**
   * Drawn with assets still loading (a map's outlines): draw again once this
   * settles successfully. A new draw supersedes it.
   */
  __redrawWhen?: Promise<unknown>;
}

interface ObservablePlotProps {
  options: Plot.PlotOptions & {
    __customTooltip?: CustomTooltipConfig;
    __crosshair?: CrosshairSpec;
    /**
     * Options that depend on the final plot size, merged in before drawing
     * (a map fits its projection and basemap to the frame).
     */
    __forFrame?: (width: number, height: number) => Partial<Plot.PlotOptions> & FrameExtras;
  };
  plotId?: string; // Unique ID for tracking rendering. Axis strips have none, and show no error message.
  onRenderComplete?: (plotId: string) => void; // Callback when rendering is done
  onPlotReady?: (plot: SVGSVGElement | HTMLElement) => void;
  autoExpandPinnedComparison?: boolean;
  onAutoExpandPinnedComparisonChange?: (enabled: boolean) => void;
  /**
   * Size the marks were designed for. When the plot renders larger, dots and
   * line strokes are enlarged accordingly (Zoom facet).
   */
  markScaleReference?: PlotSize;
}

const ObservablePlot: React.FC<ObservablePlotProps> = ({
  options,
  plotId,
  onRenderComplete,
  onPlotReady,
  autoExpandPinnedComparison = false,
  onAutoExpandPinnedComparisonChange,
  markScaleReference,
}) => {
  const referenceWidth = markScaleReference?.width;
  const referenceHeight = markScaleReference?.height;
  const containerRef = useRef<HTMLDivElement>(null);
  // Holds the plot; the live pan/zoom preview transforms it, not the svg.
  const layerRef = useRef<HTMLDivElement>(null);
  // Shared singleton ResizeObserver across all chart cells (one observer, N targets).
  const dimensions = useElementSize(containerRef);
  // Shared across all chart cells: one set of fullscreenchange listeners total.
  const portalTarget = useFullscreenPortalTarget();
  // Another element is fullscreen (e.g. a dashboard tile): this chart is covered, and the
  // viewport growing re-sizes every tile. Redrawing it then is wasted work, so the effect
  // below waits until fullscreen ends. Not a dependency for the fullscreen element's own charts.
  const behindFullscreen =
    portalTarget instanceof Node &&
    portalTarget !== document.body &&
    !!containerRef.current &&
    !portalTarget.contains(containerRef.current);
  const { tooltip, showTooltip, hideTooltip, updatePosition, pinTooltip, unpinTooltip, pinnedRef } = useChartTooltip();
  const cleanupFunctionsRef = useRef<Array<() => void>>([]);
  const crosshairSync = useContext(CrosshairSyncContext);
  // Bumped when assets an earlier draw lacked have loaded (__redrawWhen).
  const [assetsVersion, setAssetsVersion] = useState(0);
  const [drawError, setDrawError] = useState<string | null>(null);

  useEffect(() => {
    if (!containerRef.current || !layerRef.current) return;
    if (behindFullscreen) return;
    let superseded = false;
    
    const observedWidth = dimensions.width;
    const observedHeight = dimensions.height;
    // Size not reported yet, but the element has one: useElementSize's
    // pre-paint measurement is about to re-render us. Wait instead of drawing
    // at the 400×300 fallback and immediately redrawing at full size. A truly
    // zero-sized (hidden) container still gets the fallback render.
    const needsObservedSize = options.width === undefined || options.height === undefined;
    if (needsObservedSize && observedWidth === 0 && observedHeight === 0) {
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) return;
    }

    const finalWidth = options.width !== undefined ? options.width : (observedWidth > 0 ? observedWidth : 400);
    const finalHeight = options.height !== undefined ? options.height : (observedHeight > 0 ? observedHeight : 300);

    // Debug logging disabled for performance with large faceted grids

    // Only render if we have valid dimensions to prevent errors.
    if (finalWidth > 0 && finalHeight > 0) {
      // IMPORTANT: Hide tooltip before clearing DOM to prevent stuck tooltips
      hideTooltip();
      
      // Clean up any existing event listeners from previous render
      cleanupFunctionsRef.current.forEach(cleanup => cleanup());
      cleanupFunctionsRef.current = [];
      
      try {
        const { __redrawWhen: redrawWhen, ...frameOptions } = options.__forFrame?.(finalWidth, finalHeight) ?? {};
        redrawWhen?.then(
          () => { if (!superseded) setAssetsVersion((version) => version + 1); },
          (error) => console.error('ObservablePlot - Loading chart assets failed:', error),
        );

        // Create fresh options object with final dimensions
        // CRITICAL: Spread options to ensure Observable Plot doesn't use cached results
        const newOptions = {
          ...options,
          ...frameOptions,
          width: finalWidth,
          height: finalHeight,
          // Avoid clipping of tooltips beyond the plot frame
          style: { ...(options as any).style, overflow: 'visible' } as any,
        } as Plot.PlotOptions;

        // Force Observable Plot to create fresh plot (no caching)
        const plot = Plot.plot(newOptions);

        // Before flattenSymbolTransforms: symbol paths must still be 0,0-centred.
        if (referenceWidth && referenceHeight) {
          const target = { width: finalWidth, height: finalHeight };
          scaleMarkSizes(plot, {
            reference: { width: referenceWidth, height: referenceHeight },
            target,
            frameArea: frameAreaFromOptions(newOptions as Record<string, any>, target),
          });
        }

        // Detached-tree cleanups that keep a dense plot cheap to restyle and layerize.
        hoistPlotStyles(plot, layerRef.current.ownerDocument);
        flattenSymbolTransforms(plot);

        // Use replaceChildren for better performance than innerHTML
        // This is a single synchronous operation that's faster for the browser to process
        layerRef.current.replaceChildren(plot);

        onPlotReady?.(plot);

        // Stamp data-cat attributes on mark elements for highlight matching.
        // Uses the same __data__ → datum resolution as the tooltip system.
        stampColorCategories(plot, options);

        // Series-end labels can only be de-overlapped once real text metrics
        // and the final plot size exist.
        deOverlapSeriesLabels(plot);

        // Add custom tooltip event listeners if configured
        const customTooltipConfig = options.__customTooltip;
        if (customTooltipConfig?.enabled) {
          const cleanup = addTooltipListeners(
            plot, customTooltipConfig, showTooltip, hideTooltip, updatePosition,
            pinTooltip, unpinTooltip, pinnedRef
          );
          cleanupFunctionsRef.current.push(cleanup);
        }

        // Mirror the crosshair into the other cells of the grid
        if (crosshairSync && options.__crosshair) {
          cleanupFunctionsRef.current.push(attachCrosshairSync(plot, options.__crosshair, crosshairSync));
        }

        setDrawError(null);

        // Notify that rendering is complete - use requestAnimationFrame to ensure DOM is updated
        if (plotId && onRenderComplete) {
          requestAnimationFrame(() => {
            if (process.env.NODE_ENV === 'development') {
              console.log('[ObservablePlot] Render complete for plot:', plotId);
            }
            onRenderComplete(plotId);
          });
        }
      } catch (error) {
        console.error('ObservablePlot - Error creating plot:', error);
        // The old chart, without its tooltips, would pass for the current one.
        layerRef.current.replaceChildren();
        setDrawError(error instanceof Error ? error.message : String(error));
        // Still notify completion even on error to prevent hanging
        if (plotId && onRenderComplete) {
          if (process.env.NODE_ENV === 'development') {
            console.log('[ObservablePlot] Render error for plot, marking complete:', plotId);
          }
          onRenderComplete(plotId);
        }
      }
    } else {
      if (process.env.NODE_ENV === 'development') {
        console.warn('[ObservablePlot] Skipping render - invalid dimensions:', { finalWidth, finalHeight });
      }
    }
    
    // Cleanup on unmount
    return () => {
      superseded = true;
      hideTooltip();
      cleanupFunctionsRef.current.forEach(cleanup => cleanup());
      cleanupFunctionsRef.current = [];
    };
  }, [options, dimensions, showTooltip, hideTooltip, updatePosition, pinTooltip, unpinTooltip, pinnedRef, onRenderComplete, plotId, onPlotReady, crosshairSync, referenceWidth, referenceHeight, behindFullscreen, assetsVersion]);

  const showsError = drawError !== null && plotId !== undefined;

  return (
    <>
      <div ref={containerRef} style={{ width: '100%', height: '100%', ...(showsError ? { position: 'relative' } : {}) }}>
        <div ref={layerRef} {...{ [PREVIEW_LAYER_ATTR]: '' }} style={{ width: '100%', height: '100%' }} />
        {showsError && <div style={{ position: 'absolute', inset: 0 }}><ChartErrorMessage detail={drawError} /></div>}
      </div>
      {/* Render tooltip using portal - to fullscreen element if in fullscreen, otherwise to body */}
      {portalTarget && ReactDOM.createPortal(
        <CustomTooltip
          x={tooltip.x}
          y={tooltip.y}
          fields={tooltip.fields}
          visible={tooltip.visible}
          colorHex={tooltip.colorHex}
          pinnedComparison={tooltip.pinnedComparison}
          pinned={tooltip.pinned}
          onUnpin={unpinTooltip}
          onFilterAction={options.__customTooltip?.onFilterAction}
          linkColumns={options.__customTooltip?.linkColumns}
          allowFilterVisible={options.__customTooltip?.allowFilterVisible}
          autoExpandPinnedComparison={autoExpandPinnedComparison}
          onAutoExpandPinnedComparisonChange={onAutoExpandPinnedComparisonChange}
        />,
        portalTarget
      )}
    </>
  );
};

// Memoize to prevent re-renders when options haven't changed
// CONSERVATIVE: Only skip render if options reference is identical
// This preserves performance for stable references while ensuring updates aren't missed
export default React.memo(ObservablePlot, (prevProps, nextProps) => {
  // Only skip if exact same object reference
  // Any new options object will trigger re-render
  return (
    prevProps.options === nextProps.options &&
    prevProps.autoExpandPinnedComparison === nextProps.autoExpandPinnedComparison &&
    prevProps.markScaleReference?.width === nextProps.markScaleReference?.width &&
    prevProps.markScaleReference?.height === nextProps.markScaleReference?.height &&
    prevProps.onAutoExpandPinnedComparisonChange === nextProps.onAutoExpandPinnedComparisonChange
  );
});
