// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { getChartTypeDescriptor } from '../observable-plot-generator/chartTypeRegistry';
import { isMeasureNamesField, isMeasureValuesField } from '../utils/syntheticFields';
import { getQueryTypeFromFields } from '../queryBuilder/queryBuilder';
import { getResultColumnName } from '../utils/fieldUtils';
import { listEncodingFields } from '../utils/encodingFields';
import { Field } from '../types';
import { mapBinField, mapBinningFields, mapContinuousLonLat, MapBinningSpec } from './mapBinning';
import { planMapRegionLayer, withoutMapRegionLayerFields } from './mapRegionLayer';
import {
  BuildViewSpecInput,
  DomainPolicyMode,
  MarkFamilyCompatibilityIssue,
  MarkFamilyMemberSpec,
  MeasureGroupSpec,
  RenderPlan,
  SelectionSpec,
  ViewGrain,
  ViewSpec,
} from './types';

/**
 * Axis shelf fields that participate in query/render.
 * Disabled pills stay on the shelf for UI but are excluded here.
 */
export function activeAxisFields(fields: Field[]): Field[] {
  return fields.filter((field) => !field.disabled);
}

function withAxis(field: Field, axis: 'x' | 'y'): Field {
  return { ...field, axis };
}

function defaultAggregationFor(field: Field): Field['aggregation'] {
  return field.flavour === 'continuous' ? 'sum' : 'count';
}

function hasAggregatedMeasures(fields: Field[]): boolean {
  return fields.some((field) => field.type === 'measure' && field.aggregation);
}

function normalizeFieldWithDefaultAgg(
  field: Field,
  needsDefaultAgg: boolean,
  referenceFields: Field[],
): Field {
  if (
    field.type === 'measure' &&
    !field.aggregation &&
    needsDefaultAgg &&
    hasAggregatedMeasures(referenceFields)
  ) {
    return { ...field, aggregation: 'sum' };
  }
  return field;
}

function dedupeFieldsById(fields: Field[]): Field[] {
  const out: Field[] = [];
  const seen = new Set<string>();
  for (const field of fields) {
    if (seen.has(field.id)) continue;
    seen.add(field.id);
    out.push(field);
  }
  return out;
}

function getFieldOutputIdentity(field: Field): string {
  return [
    getResultColumnName(field),
    field.sourceTable || '',
    field.syntheticType || '',
  ].join('|');
}

function dedupeFieldsByOutputIdentity(fields: Field[]): Field[] {
  const out: Field[] = [];
  const seen = new Set<string>();
  for (const field of fields) {
    const key = getFieldOutputIdentity(field);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(field);
  }
  return out;
}

function qualifiesForBoxPlotSummaryQuery(xAxisFields: Field[], yAxisFields: Field[]): boolean {
  const axisFields = [...xAxisFields, ...yAxisFields];
  if (axisFields.some((field) => field.type === 'measure')) {
    return false;
  }

  const xContinuous = xAxisFields.filter((field) => field.type === 'dimension' && field.flavour === 'continuous');
  const yContinuous = yAxisFields.filter((field) => field.type === 'dimension' && field.flavour === 'continuous');

  return (xContinuous.length > 0) !== (yContinuous.length > 0);
}

export function buildQueryFieldsFromViewInput(input: BuildViewSpecInput): Field[] {
  const xFields = input.xAxisFields.map((field) => withAxis(field, 'x'));
  const yFields = input.yAxisFields.map((field) => withAxis(field, 'y'));
  const shouldDefaultTableLabelMeasureAgg = input.globalChartType === 'table-refactor';

  const xHasMeasure = xFields.some((field) => field.type === 'measure');
  const yHasMeasure = yFields.some((field) => field.type === 'measure');
  // For the table, an axis measure becomes a value band rendered at its own
  // grain, so measures on *either or both* axes must be aggregated (unlike the
  // single-axis-only default used by most chart types). `pie` shares that
  // "aggregate whichever axis carries a measure" behavior.
  const shouldDefaultAxisMeasureAgg = (input.globalChartType === 'pie' || input.globalChartType === 'table-refactor')
    ? (xHasMeasure || yHasMeasure)
    : xHasMeasure !== yHasMeasure;

  const normalizedXFields = shouldDefaultAxisMeasureAgg && xHasMeasure
    ? xFields.map((field) => field.type === 'measure' && !field.aggregation
      ? { ...field, aggregation: defaultAggregationFor(field) }
      : field)
    : xFields;

  const normalizedYFields = shouldDefaultAxisMeasureAgg && yHasMeasure
    ? yFields.map((field) => field.type === 'measure' && !field.aggregation
      ? { ...field, aggregation: defaultAggregationFor(field) }
      : field)
    : yFields;

  const allFields: Field[] = [...normalizedXFields, ...normalizedYFields];
  const axisFields = [...input.xAxisFields, ...input.yAxisFields];
  const singleFields = listEncodingFields(input);

  for (const field of singleFields) {
    const entry = normalizeFieldWithDefaultAgg(field, true, axisFields);
    if (!allFields.some((candidate) => getFieldOutputIdentity(candidate) === getFieldOutputIdentity(entry))) {
      allFields.push(entry);
    }
  }

  for (const field of [
    ...(input.additionalColorFields || []),
    ...(input.additionalSizeFields || []),
    ...(input.additionalLabelFields || []),
  ]) {
    if (!allFields.some((candidate) => candidate.id === field.id)) {
      allFields.push(normalizeFieldWithDefaultAgg(field, true, axisFields));
    }
  }

  const normalizedLabelFields = (input.labelFields || []).map((field) =>
    shouldDefaultTableLabelMeasureAgg && field.type === 'measure' && !field.aggregation
      ? { ...field, aggregation: defaultAggregationFor(field) }
      : field
  );

  return dedupeFieldsByOutputIdentity([
    ...allFields,
    ...normalizedLabelFields,
  ]);
}

function deriveGrain(input: BuildViewSpecInput, queryFields: Field[]): ViewGrain {
  const axisFields = [...input.xAxisFields, ...input.yAxisFields];

  const chartTypeDescriptor = getChartTypeDescriptor(input.globalChartType);
  if (
    chartTypeDescriptor?.grain &&
    chartTypeDescriptor.isAllowed(input.xAxisFields, input.yAxisFields, input.colorField)
  ) {
    return chartTypeDescriptor.grain;
  }

  if (
    input.distributionVariant === 'box-plot' &&
    qualifiesForBoxPlotSummaryQuery(input.xAxisFields, input.yAxisFields)
  ) {
    return 'boxPlotSummary';
  }

  if (axisFields.some((field) => isMeasureValuesField(field) || isMeasureNamesField(field))) {
    return 'measureGroupLongForm';
  }

  return getQueryTypeFromFields(queryFields) === 'aggregated' ? 'grouped' : 'rawRows';
}

function planMapBinning(input: BuildViewSpecInput, grain: ViewGrain): MapBinningSpec | undefined {
  const fields = mapBinningFields({
    globalChartType: input.globalChartType,
    xAxisFields: input.xAxisFields,
    yAxisFields: input.yAxisFields,
    mapParams: input.mapParams,
    aggregates: grain === 'grouped',
  });
  if (!fields) return undefined;
  const fixedWidth = input.mapParams?.binWidth ?? null;
  if (fixedWidth !== null) return { ...fields, width: fixedWidth };
  if (input.mapViewBinning) {
    return { ...fields, width: input.mapViewBinning.width, region: input.mapViewBinning.region };
  }
  return { ...fields, width: input.mapAutoBinWidth ?? null };
}

/** A map that is not binned: its points, limited to the view's region when zoomed in. */
function planMapPoints(input: BuildViewSpecInput): MapBinningSpec | undefined {
  const fields = mapContinuousLonLat(input);
  if (!fields) return undefined;
  const view = input.mapViewBinning;
  return view ? { ...fields, width: view.width, region: view.region } : { ...fields, width: null };
}

/** Query fields with lon/lat replaced by the hidden bin columns, once the width is known. */
function withMapBinFields(queryFields: Field[], binning: MapBinningSpec): Field[] {
  if (binning.width === null) return queryFields;
  return queryFields.map((field) => {
    if (field.id === binning.lonField.id) return mapBinField('lon', binning.lonField);
    if (field.id === binning.latField.id) return mapBinField('lat', binning.latField);
    return field;
  });
}

function queryModeForGrain(grain: ViewGrain): ViewSpec['queryMode'] {
  if (grain === 'cdf') return 'cdf';
  if (grain === 'boxPlotSummary') return 'box_plot';
  if (grain === 'grouped' || grain === 'measureGroupLongForm') return 'aggregated';
  return 'raw';
}

function deriveDomainPolicy(input: BuildViewSpecInput, hasMeasureGroup: boolean) {
  const policyFor = (axis: 'x' | 'y'): DomainPolicyMode => {
    if (input.independentDomains?.[axis]) return 'independent';
    if (hasMeasureGroup) return 'measureGroupShared';
    return 'shared';
  };

  return {
    x: policyFor('x'),
    y: policyFor('y'),
  };
}

const SUPPORTED_MEASURE_GROUP_MARK_TYPES = new Set(['bar', 'line', 'scatter', 'tick']);

function getMeasureValuesAxis(input: BuildViewSpecInput): 'x' | 'y' | null {
  const onX = input.xAxisFields.some(isMeasureValuesField);
  const onY = input.yAxisFields.some(isMeasureValuesField);
  if (onX === onY) return null;
  return onX ? 'x' : 'y';
}

function buildMeasureGroupCompatibility(args: {
  input: BuildViewSpecInput;
  members: MarkFamilyMemberSpec[];
  valueAxis: 'x' | 'y' | null;
  comparisonAxis: 'x' | 'y' | null;
}): MarkFamilyCompatibilityIssue[] {
  const { input, members, valueAxis, comparisonAxis } = args;
  const issues: MarkFamilyCompatibilityIssue[] = [];

  if (!valueAxis) {
    issues.push({
      code: 'measure_values_missing',
      severity: 'error',
      message: 'MeasureValues must be placed on exactly one positional axis for a Measure Group mark family.',
    });
  }

  if (members.length < 2) {
    issues.push({
      code: 'too_few_measures',
      severity: 'warning',
      message: 'A Measure Group mark family is most useful with at least two source measures.',
    });
  }

  for (const member of members) {
    if (member.field.type !== 'measure') {
      issues.push({
        code: 'non_measure_member',
        severity: 'error',
        message: `${member.field.columnName} is not a measure.`,
      });
    }
    if (member.field.flavour !== 'continuous') {
      issues.push({
        code: 'non_continuous_member',
        severity: 'error',
        message: `${member.field.columnName} is not continuous.`,
      });
    }
    if (member.markType && !SUPPORTED_MEASURE_GROUP_MARK_TYPES.has(member.markType)) {
      issues.push({
        code: 'unsupported_mark_type',
        severity: 'error',
        message: `${member.field.columnName} uses unsupported Measure Group mark type "${member.markType}".`,
      });
    }
  }

  if (comparisonAxis && input.independentDomains?.[comparisonAxis]) {
    issues.push({
      code: 'independent_comparison_domain',
      severity: 'error',
      message: `Measure Group comparison axis ${comparisonAxis.toUpperCase()} must use a shared domain.`,
    });
  }

  return issues;
}

function buildMeasureGroupSpec(input: BuildViewSpecInput): MeasureGroupSpec[] {
  // measureValuesSourceFields fallback covers the transient state before an
  // empty group is auto-populated at query time.
  const fields = dedupeFieldsById(
    input.measureGroupMembers?.length
      ? input.measureGroupMembers
      : input.measureValuesSourceFields || []
  );

  if (fields.length === 0) {
    return [];
  }

  const valueAxis = getMeasureValuesAxis(input);
  const comparisonAxis = valueAxis === 'x' ? 'y' : valueAxis === 'y' ? 'x' : null;
  const comparisonFields = comparisonAxis === 'x'
    ? input.xAxisFields.filter((field) => !isMeasureValuesField(field))
    : comparisonAxis === 'y'
      ? input.yAxisFields.filter((field) => !isMeasureValuesField(field))
      : [];
  const valueDomainPolicy: DomainPolicyMode = valueAxis && input.independentDomains?.[valueAxis]
    ? 'independent'
    : 'measureGroupShared';
  const comparisonDomainPolicy: DomainPolicyMode = comparisonAxis && input.independentDomains?.[comparisonAxis]
    ? 'independent'
    : 'shared';

  const members: MarkFamilyMemberSpec[] = fields.map((field) => {
    const override = input.fieldOverrides?.[field.id];
    return {
      field,
      valueAxis,
      aggregation: field.aggregation || 'sum',
      markType: override?.chartType,
      manualColor: override?.manualColor,
      colorField: override?.colorField,
      sizeField: override?.sizeField,
      labelFields: override?.labelFields,
      domainPolicy: valueDomainPolicy,
    };
  });

  const issues = buildMeasureGroupCompatibility({
    input,
    members,
    valueAxis,
    comparisonAxis,
  });
  const errorIssues = issues.filter((issue) => issue.severity === 'error');

  return [{
    kind: 'measureGroup',
    fields,
    members,
    usesSyntheticMeasureValues: [...input.xAxisFields, ...input.yAxisFields].some(isMeasureValuesField),
    valueAxis,
    comparisonAxis,
    comparisonFields,
    domainPolicy: {
      comparison: comparisonDomainPolicy,
      value: valueDomainPolicy,
    },
    compatibility: {
      canSharePane: errorIssues.length === 0,
      reasons: issues.map((issue) => issue.message),
      issues,
    },
  }];
}

function buildSelectionSpecs(input: BuildViewSpecInput): SelectionSpec[] {
  const filterConfigs = input.appliedFilterConfigurations || input.filterConfigurations || {};
  return Object.entries(filterConfigs)
    .filter(([, config]) => config.isZoomFilter)
    .map(([id, config]) => ({
      id,
      kind: config.type === 'discrete' ? 'category' : 'range',
      source: 'brush',
      filter: config,
      appliesAsFilter: true,
    }));
}

export function buildViewSpec(input: BuildViewSpecInput): ViewSpec {
  // Single choke point for axis-field disable: everything downstream (grain,
  // facets, query fields, chart-type eligibility) sees only active fields.
  const activeInput: BuildViewSpecInput = {
    ...input,
    xAxisFields: activeAxisFields(input.xAxisFields),
    yAxisFields: activeAxisFields(input.yAxisFields),
  };

  // Discrete measures (Tableau-style "convert to discrete") behave like discrete
  // dimensions here: they facet/header, they don't get a continuous in-pane axis.
  const xDiscrete = activeInput.xAxisFields.filter((field) => field.flavour === 'discrete');
  const yDiscrete = activeInput.yAxisFields.filter((field) => field.flavour === 'discrete');
  const xInPane = activeInput.xAxisFields.filter((field) => field.flavour === 'continuous');
  const yInPane = activeInput.yAxisFields.filter((field) => field.flavour === 'continuous');
  const measureGroups = buildMeasureGroupSpec(activeInput);
  // Points over region fills: the fills have their own query, so the points
  // query (and its grain and binning) leaves out the Regions and Fill by
  // fields. Only that layer queries Fill by.
  const mapRegionLayer = planMapRegionLayer(activeInput);
  const queryInput = mapRegionLayer
    ? withoutMapRegionLayerFields(activeInput)
    : { ...activeInput, regionFillField: null };
  const plannedQueryFields = buildQueryFieldsFromViewInput(queryInput);
  const grain = deriveGrain(queryInput, plannedQueryFields);
  const mapBinning = planMapBinning(queryInput, grain);
  const mapPoints = mapBinning ? undefined : planMapPoints(queryInput);
  const queryFields = mapBinning ? withMapBinFields(plannedQueryFields, mapBinning) : plannedQueryFields;

  return {
    axes: {
      x: activeInput.xAxisFields,
      y: activeInput.yAxisFields,
    },
    panePartition: {
      rows: yDiscrete,
      columns: xDiscrete,
    },
    inPaneAxes: {
      x: xInPane,
      y: yInPane,
    },
    encodings: {
      color: activeInput.colorField || null,
      size: activeInput.sizeField || null,
      shape: activeInput.shapeField || null,
      label: activeInput.labelFields || [],
      tooltip: activeInput.tooltipFields || [],
      facetBackground: activeInput.facetBackgroundField || null,
    },
    grain,
    domainPolicy: deriveDomainPolicy(activeInput, measureGroups.length > 0),
    measureGroups,
    selections: buildSelectionSpecs(activeInput),
    queryFields,
    queryMode: queryModeForGrain(grain),
    ...(mapBinning && { mapBinning }),
    ...(mapPoints && { mapPoints }),
    ...(mapRegionLayer && { mapRegionLayer }),
    chart: {
      globalChartType: activeInput.globalChartType,
      distributionVariant: activeInput.distributionVariant,
    },
  };
}

export function buildRenderPlan(viewSpec: ViewSpec): RenderPlan {
  return {
    panePartition: viewSpec.panePartition,
    inPaneAxes: viewSpec.inPaneAxes,
    domainPolicy: viewSpec.domainPolicy,
    facetFields: [
      ...viewSpec.panePartition.rows,
      ...viewSpec.panePartition.columns,
    ],
  };
}
