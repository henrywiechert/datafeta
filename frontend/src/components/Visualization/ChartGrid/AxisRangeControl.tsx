// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * The part of an axis gutter that shows and edits the fixed range of a value
 * axis (`FieldOverrideState.axisRange`): a pin at each fixed end, and a button
 * over the scale that opens the popover, which also sets where the axis starts
 * otherwise (`valueAxisStart`) and whether stacks show values or shares (100%).
 * With the mouse, the ends of the scale can also be dragged.
 *
 * Only axes a chart declares with `declareValueAxis` have it, so category and
 * date axes stay as they are; shares and indexed lines have no range. Without `actions`
 * (dashboards) the pins are shown, but nothing can be edited.
 */
import React, { useState } from 'react';
import type * as Plot from '@observablehq/plot';
import { ButtonBase } from '@mui/material';
import PushPinIcon from '@mui/icons-material/PushPin';
import type { AxisRange } from '../../../types';
import { getValueAxes, type ValueAxisInfo } from '../../../observable-plot-generator/domains/axisRange';
import { formatPercent } from '../../../utils/valueFormat';
import type { ValueAxisActions } from '../../../utils/valueAxisActions';
import { T } from '../../../theme/tokens';
import AxisRangePopover from './AxisRangePopover';
import DragCursorLayer, { DragValueTag } from './DragCursorLayer';
import { useAxisRangeDrag } from './hooks/useAxisRangeDrag';
import { withDraggedEnd, type AxisEnd, type AxisRangePreview } from './utils/axisRangeDrag';

const COVER_GUTTER = { position: 'absolute', inset: 0 } as const;
const PIN_SIZE_PX = 10;
/** Clear of the zoom bar at the outer edge of the gutter (see AxisViewportBar). */
const PIN_INSET_PX = 7;
/** Clear of the number at the end of the scale, which a fixed end usually has. */
const PIN_END_OFFSET_PX = { x: 20, y: 12 };

/** The part of the scale at each end that drags it; between them it only reacts to clicks. */
const DRAG_ZONE = 'min(30%, 80px)';

function describeRange({ min, max }: AxisRange, format: (value: number) => string): string {
  if (min === undefined) return `up to ${format(max!)}`;
  return max === undefined ? `from ${format(min)}` : `${format(min)} to ${format(max)}`;
}

function hintFor(info: ValueAxisInfo): string | undefined {
  if (info.showsNothing) return 'All values are outside this range.';
  if (info.keepsZero) return 'These marks start at zero, so the axis always includes it.';
  if (info.ignored) return 'This range shows none of the values, so the axis stays automatic.';
  return undefined;
}

interface AxisRangeControlProps {
  /** Options of a plot cell sharing this gutter's axis. */
  options: Plot.PlotOptions | undefined;
  axis: 'x' | 'y';
  actions?: ValueAxisActions;
  /** While an end is dragged, for the numbers of the scales; null when it is over. Needed for dragging. */
  onPreview?: (preview: AxisRangePreview | null) => void;
  /** The scale shows a zoomed part of the axis, so its ends are not those of the range. */
  zoomed?: boolean;
}

const AxisRangeControl: React.FC<AxisRangeControlProps> = ({ options, axis, actions, onPreview, zoomed }) => {
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const info = getValueAxes(options)?.[axis];
  const scale = (options as any)?.[axis];
  const { drag, startDrag, takeDragClick } = useAxisRangeDrag({
    axis,
    domain: scale?.domain,
    reverse: Boolean(scale?.reverse),
    onPreview: (dragged) => onPreview?.(dragged && info ? { fieldId: info.fieldId, ...dragged } : null),
    onCommit: (end, value) => {
      if (!info || value === info.range?.[end]) onPreview?.(null);
      else actions?.onRangeChange(info.fieldId, withDraggedEnd(info.range, end, value));
    },
  });
  // Measures can be dates too (the latest order date); those have no range.
  if (!info || typeof scale?.domain?.[0] !== 'number') return null;

  const { fieldId, range, noRange, keepsZero, shares } = info;
  // Nothing to set: neither a range, nor another start than zero, nor what the stacks show.
  if (noRange && keepsZero && shares === undefined) return null;
  const percent = scale.tickFormat === formatPercent;
  const fixed = range && `Fixed axis range: ${describeRange(range, percent ? formatPercent : String)}`;

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    const endsDrag = takeDragClick();
    if (endsDrag && event.detail > 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    // A click made with the keyboard has no position.
    const pointer = event.detail > 0;
    setPosition(axis === 'y'
      ? { left: rect.right, top: pointer ? event.clientY : rect.top + rect.height / 2 }
      : { left: pointer ? event.clientX : rect.left + rect.width / 2, top: rect.top });
  };

  const [min, max] = scale.domain as [number, number];
  /** Whether an end is at the left or the bottom of the scale. */
  const isAtStart = (end: AxisEnd) => (end === 'min') !== Boolean(scale.reverse);
  const pins = (['min', 'max'] as const).filter((end) => range?.[end] !== undefined).map((end) => {
    const atStart = isAtStart(end);
    return (
      <PushPinIcon
        key={end}
        data-testid={`axis-range-pin-${axis}-${end}`}
        style={{
          position: 'absolute',
          ...(axis === 'y'
            ? { left: PIN_INSET_PX, [atStart ? 'bottom' : 'top']: PIN_END_OFFSET_PX.y }
            : { bottom: PIN_INSET_PX, [atStart ? 'left' : 'right']: PIN_END_OFFSET_PX.x }),
          width: PIN_SIZE_PX,
          height: PIN_SIZE_PX,
          color: T.textAccent,
        }}
      />
    );
  });

  if (!actions) {
    return pins.length > 0
      ? <div title={fixed} style={COVER_GUTTER}>{pins}</div>
      : null;
  }

  // The axis of a single value has no width to stretch, and marks that start at zero keep that end.
  const draggable = (['min', 'max'] as const).filter((end) =>
    onPreview && !noRange && !zoomed && min < max && !(keepsZero && (end === 'min' ? min : max) === 0));
  const cursor = axis === 'x' ? 'ew-resize' : 'ns-resize';
  const hint = noRange ? (keepsZero ? 'Click to switch between values and 100%' : 'Click to set where the axis starts') : `${draggable.length > 0 ? 'Drag an end of the scale or click' : 'Click'} to ${fixed ? 'change it' : 'set the axis range'}`;

  return (
    <>
      <ButtonBase
        disableRipple
        sx={{
          ...COVER_GUTTER,
          '&:hover': { backgroundColor: T.accentTintStrong },
          '&.Mui-focusVisible': { outline: `2px solid ${T.accentRing}`, outlineOffset: '-2px' },
        }}
        title={fixed ? `${fixed}. ${hint}` : hint}
        aria-label={`Value axis${scale.label ? ` of ${scale.label}` : ''}`}
        aria-haspopup="dialog"
        onClick={handleClick}
      >
        {pins}
        {draggable.map((end) => (
          <span
            key={end}
            data-testid={`axis-range-drag-${axis}-${end}`}
            onPointerDown={(e) => startDrag(e, end, e.currentTarget.parentElement!)}
            style={{
              position: 'absolute',
              cursor,
              ...(axis === 'y'
                ? { left: 0, right: 0, height: DRAG_ZONE, [isAtStart(end) ? 'bottom' : 'top']: 0 }
                : { top: 0, bottom: 0, width: DRAG_ZONE, [isAtStart(end) ? 'left' : 'right']: 0 }),
            }}
          />
        ))}
      </ButtonBase>
      {drag && (
        <DragCursorLayer cursor={cursor}>
          <DragValueTag clientX={drag.clientX} clientY={drag.clientY} axis={axis}>
            {`${drag.end === 'min' ? 'Min' : 'Max'} ${percent ? formatPercent(drag.value) : drag.value.toLocaleString('en-US', { maximumFractionDigits: 12 })}`}
          </DragValueTag>
        </DragCursorLayer>
      )}
      {position && (
        <AxisRangePopover
          axis={axis}
          position={position}
          label={scale.label}
          percent={percent}
          range={noRange ? undefined : {
            value: range,
            hint: hintFor(info),
            onChange: (next) => actions.onRangeChange(fieldId, next),
          }}
          start={keepsZero ? undefined : {
            value: info.start ?? 'auto',
            onChange: (next) => actions.onStartChange(fieldId, next),
            onApplyToAll: info.oneOfSeveral ? actions.onStartChangeForAll : undefined,
          }}
          stacking={shares === undefined ? undefined : {
            percent: shares,
            forAllAxes: info.oneOfSeveral,
            onChange: actions.onSharesChange,
          }}
          onClose={() => setPosition(null)}
        />
      )}
    </>
  );
};

export default AxisRangeControl;
