// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useEffect, useRef, useState } from 'react';
import { Box, Button, Popover, TextField, Typography } from '@mui/material';
import type { AxisRange } from '../../../types';
import { useFullscreenPortalTarget } from '../../../hooks/useFullscreenPortalTarget';
import AxisStackingFields, { type AxisStackingFieldsProps } from './AxisStackingFields';
import AxisStartFields, { type AxisStartFieldsProps } from './AxisStartFields';
import { LABEL_POPOVER_PAPER_PROPS, LabelPopoverBody, LabelPopoverTitle } from './labelPopoverControls';

type End = 'min' | 'max';

const NOT_A_NUMBER = 'Enter a number, or leave it empty';
const WRONG_ORDER = 'Min must be below Max';

/** Percentages are stored as fractions. The rounding hides 0.07 * 100 = 7.000000000000001. */
const scaled = (value: number, factor: number) => Number((value * factor).toPrecision(12));

const toText = (value: number | undefined, percent: boolean) =>
  value === undefined ? '' : String(percent ? scaled(value, 100) : value);

/** The number typed in; undefined for an empty field, NaN for anything else. */
function parseEnd(text: string, percent: boolean): number | undefined {
  const raw = (percent ? text.replace(/%\s*$/, '') : text).trim();
  if (raw === '') return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value)) return NaN;
  return percent ? scaled(value, 0.01) : value;
}

interface RangeSetting {
  value: AxisRange | undefined;
  hint?: string;
  /** Undefined makes both ends automatic. */
  onChange: (range: AxisRange | undefined) => void;
}

interface AxisRangeFieldsProps extends RangeSetting {
  /** The axis shows fractions as percentages. */
  percent: boolean;
}

/**
 * A value is applied on Enter or when the field loses focus, so that one entry
 * is one undo step. Escape drops what was typed since.
 */
const AxisRangeFields: React.FC<AxisRangeFieldsProps> = ({ value: range, percent, hint, onChange }) => {
  const [texts, setTexts] = useState(() => ({ min: toText(range?.min, percent), max: toText(range?.max, percent) }));
  const [errors, setErrors] = useState<Partial<Record<End, string>>>({});
  // The chart follows later than the entry, so `range` can't tell what was applied last.
  const applied = useRef<{ texts: Record<End, string>; range: AxisRange }>({ texts, range: range ?? {} });
  const discarded = useRef(false);

  // Not `autoFocus`: StrictMode repeats the effects of the popover's focus trap, which
  // then finds the focus outside. This effect is repeated with it, and runs first.
  const minInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    minInput.current?.focus();
    minInput.current?.select();
  }, []);

  const apply = (next: AxisRange, nextTexts: Record<End, string>) => {
    const { min, max } = applied.current.range;
    applied.current = { texts: nextTexts, range: next };
    if (next.min === min && next.max === max) return;
    onChange(next.min === undefined && next.max === undefined ? undefined : next);
  };

  const commit = () => {
    if (discarded.current) return;
    if (texts.min === applied.current.texts.min && texts.max === applied.current.texts.max) {
      setErrors({});
      return;
    }
    const min = parseEnd(texts.min, percent);
    const max = parseEnd(texts.max, percent);
    const nextErrors: typeof errors = {
      ...(Number.isNaN(min) && { min: NOT_A_NUMBER }),
      ...(Number.isNaN(max) && { max: NOT_A_NUMBER }),
      ...(min !== undefined && max !== undefined && min >= max && { min: WRONG_ORDER }),
    };
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    apply({ ...(min !== undefined && { min }), ...(max !== undefined && { max }) }, texts);
  };

  const reset = () => {
    const empty = { min: '', max: '' };
    setTexts(empty);
    setErrors({});
    apply({}, empty);
  };

  const field = (end: End, name: string) => (
    <TextField
      label={name}
      size="small"
      value={texts[end]}
      placeholder="automatic"
      error={errors[end] !== undefined}
      inputRef={end === 'min' ? minInput : undefined}
      onChange={(e) => setTexts({ ...texts, [end]: e.target.value })}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        // The popover closes, which takes the focus from the field.
        if (e.key === 'Escape') discarded.current = true;
      }}
      InputLabelProps={{ shrink: true }}
      inputProps={{ inputMode: 'decimal', style: { fontSize: '0.75rem', padding: '5px 8px' } }}
      sx={{ flex: 1, minWidth: 0 }}
    />
  );

  const error = errors.min ?? errors.max;

  return (
    <>
      <Box sx={{ display: 'flex', gap: 1, mt: 0.5 }}>
        {field('min', 'Min')}
        {field('max', 'Max')}
      </Box>
      {/* Keeps its line when empty: a message must not push the popover over the scale. */}
      <Typography
        variant="caption"
        role={error ? 'alert' : undefined}
        sx={{ color: error ? 'error.main' : 'text.secondary', fontSize: '0.65rem', lineHeight: 1.3, minHeight: '1.3em' }}
      >
        {error ?? hint}
      </Typography>
      <Button
        size="small"
        onClick={reset}
        disabled={texts.min === '' && texts.max === ''}
        sx={{ alignSelf: 'flex-start', py: 0, px: 0.5, fontSize: '0.65rem', textTransform: 'none', lineHeight: 1.6 }}
      >
        Reset to automatic
      </Button>
    </>
  );
};

interface AxisRangePopoverProps extends Pick<AxisRangeFieldsProps, 'percent'> {
  axis: 'x' | 'y';
  /** Where the scale was clicked; the popover opens next to it, over the plot. */
  position: { top: number; left: number };
  /** The measure whose axis it is. */
  label?: string;
  /** Absent for an axis that can't have a range. */
  range?: RangeSetting;
  /** Absent for an axis that always starts at zero. */
  start?: AxisStartFieldsProps;
  /** Absent for an axis whose marks have no parts to stack. */
  stacking?: AxisStackingFieldsProps;
  onClose: () => void;
}

/** Sets the fixed ends of a value axis, where it starts otherwise, and what its stacks show. Mount it to open it. */
const AxisRangePopover: React.FC<AxisRangePopoverProps> = ({ axis, position, label, percent, range, start, stacking, onClose }) => {
  const portalTarget = useFullscreenPortalTarget();
  return (
    <Popover
      open
      anchorReference="anchorPosition"
      anchorPosition={position}
      onClose={onClose}
      container={portalTarget}
      transformOrigin={axis === 'y' ? { vertical: 'center', horizontal: 'left' } : { vertical: 'bottom', horizontal: 'center' }}
      PaperProps={LABEL_POPOVER_PAPER_PROPS}
    >
      <LabelPopoverBody>
        <LabelPopoverTitle title={percent ? 'Value axis (%)' : 'Value axis'} scopeLabel={label} />
        {range && <AxisRangeFields {...range} percent={percent} />}
        {start && <AxisStartFields {...start} />}
        {stacking && <AxisStackingFields {...stacking} />}
      </LabelPopoverBody>
    </Popover>
  );
};

export default AxisRangePopover;
