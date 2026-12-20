// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useMemo } from 'react';
import { Field } from '../types';
import { apiService } from '../apiService';
import { useConnection } from '../contexts/ConnectionContext';
import { useDataSource } from '../contexts/DataSourceContext';
import { ColorValueDomain, useColorValueDomainStore } from '../stores/colorValueDomainStore';
import { isSyntheticField } from '../utils/syntheticFields';
import { compareCategoryValues } from '../observable-plot-generator/utils/categoryColors';

/** Above this many values a field is not listed; its values get hashed palette slots instead. */
export const COLOR_VALUE_DOMAIN_MAX = 1000;

/** Keys of fetches in flight, so sheets and tiles showing one field ask once. */
const pending = new Set<string>();

/** Whether a field's values can be listed: discrete, from the data, not a full timestamp. */
function hasListableValues(field: Field | null): field is Field {
  if (!field || field.flavour === 'continuous' || isSyntheticField(field)) return false;
  if (field.type === 'measure' && field.aggregation) return false;
  if (field.dataType === 'datetime' && !field.dateTimePart) return false;
  return true;
}

/**
 * All values of a discrete color field, unfiltered and sorted like a color
 * domain, so each value has a fixed palette slot; 'too-many' above
 * COLOR_VALUE_DOMAIN_MAX values. Null while loading, for other fields, and
 * when the query failed.
 */
export function useColorValueDomain(field: Field | null): ColorValueDomain {
  const { connectionDetails } = useConnection();
  const { dataSource } = useDataSource();
  const { selectedTable, selectedDatabase, unionTables, virtualTable, virtualColumns } = dataSource;
  const listable = hasListableValues(field);

  const dbParam = connectionDetails?.type === 'clickhouse' ? selectedDatabase : undefined;
  const virtualExpression = listable
    ? virtualColumns.find((vc) => vc.name === field.columnName)?.expression
    : undefined;

  const key = useMemo(() => (listable ? JSON.stringify([
    dbParam ?? '', selectedTable, unionTables, virtualTable,
    field.columnName, field.dateTimePart ?? '', field.dateTimeMode ?? '', virtualExpression ?? '',
  ]) : null), [listable, dbParam, selectedTable, unionTables, virtualTable, field, virtualExpression]);

  const domain = useColorValueDomainStore((state) => (key ? state.domains[key] : undefined));

  useEffect(() => {
    if (!key || !field || !selectedTable || domain !== undefined || pending.has(key)) return;
    pending.add(key);
    const { setDomain } = useColorValueDomainStore.getState();
    apiService.getDistinctValues(
      field.columnName,
      selectedTable,
      dbParam,
      field.dateTimePart,
      field.dateTimeMode,
      undefined,
      COLOR_VALUE_DOMAIN_MAX + 1,
      undefined,
      unionTables.map((ut) => `${ut.database}/${ut.table_name}`),
      virtualColumns,
      virtualTable ?? undefined,
    )
      .then((values) => {
        setDomain(key, values.length > COLOR_VALUE_DOMAIN_MAX ? 'too-many' : [...values].sort(compareCategoryValues));
      })
      .catch(() => setDomain(key, null))
      .finally(() => pending.delete(key));
    // `key` covers every input of the fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, domain]);

  return domain ?? null;
}
