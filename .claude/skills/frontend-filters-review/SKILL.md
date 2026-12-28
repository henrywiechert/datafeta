---
name: frontend-filters-review
description: >-
  Review the frontend filter system for CORRECTNESS: session-vs-sheet scope
  precedence (effectiveFilters.ts, useGlobalFilters), conversion of filter configs
  to the backend's filters (IN/NOT IN, NULL, ranges, dates, patterns),
  HAVING/measure filters, the draft/apply flow, and the hash keys that decide
  whether a filter change re-queries. Use when changing filter types or scope, the
  filter conversion, the filter hash, or when investigating filters that don't
  apply, apply twice, leak across tables, or give wrong include/exclude results.
---

# Frontend Filters Review

A correctness-focused review of how filters are merged, applied, hashed and turned into
the backend's `Filter[]`. Every filter runs on the backend. The former base/refinement
**tiers** were removed in December 2026 together with the browser cache; "base" and
"refinement" in the user manual mean global and sheet filters.

- **Scope** (`sheet` vs `session`): sheet filters are per sheet; session (global) filters
  apply across all sheets and win on a key collision.
- **State** (`draft` vs `applied`): edits write the draft; Apply, or a shown filter card,
  copies it to the applied configuration that the query uses.

Focus areas, in priority order:

1. **Conversion fidelity** — the backend filter selects exactly the rows the control shows.
2. **Scope precedence** — session overrides sheet; mark/unmark global loses nothing.
3. **Hash completeness** — every field that changes the predicate changes the hash.
4. **Lifecycle** — disabled filters, table and connection switch, zoom filters, undo.

## Scope

In scope:
- [effectiveFilters.ts](../../../frontend/src/utils/effectiveFilters.ts) — session/sheet merge and removal of disabled filters.
- [useGlobalFilters.ts](../../../frontend/src/hooks/useGlobalFilters.ts) — moving a filter between scopes.
- `convertFilterConfigsToFilters()` in [queryBuilder.ts](../../../frontend/src/queryBuilder/queryBuilder.ts) — config to `Filter[]`.
- `filtersToHashKey()` in [sheetConfigHash.ts](../../../frontend/src/utils/sheetConfigHash.ts).
- [filter.ts](../../../frontend/src/types/filter.ts), [filterReducer.ts](../../../frontend/src/contexts/VisualizationContext/reducers/filterReducer.ts), [filterActions.ts](../../../frontend/src/utils/filterActions.ts), [filterValueKey.ts](../../../frontend/src/utils/filterValueKey.ts).
- [Filters.md](../../../frontend/src/components/Visualization/Filters/Filters.md) — read first, verify against code.

Out of scope (defer to the named skill):
- When a query runs and how results are cached → **frontend-query-pipeline-review**.
- Datetime parts and the UTC contract → **frontend-datetime-review**.
- Filter-to-SQL internals of the backend → **backend-python-review**.

## Workflow

- [ ] 1. Trace a filter from the control to the request
- [ ] 2. Audit scope precedence
- [ ] 3. Audit the conversion per filter type
- [ ] 4. Audit the hash keys
- [ ] 5. Audit the lifecycle
- [ ] 6. Check tests, then deliver the report

Use [checklist.md](checklist.md) for grep commands per step.

### Step 1 — Trace

`filterConfigurations` (draft, keyed by field id) → Apply → `appliedFilterConfigurations`
→ `buildEffectiveFilterConfigurations` (session over sheet, minus disabled)
→ `convertFilterConfigsToFilters` → `QueryDescription.filters` → backend.

### Step 2 — Scope precedence

- Session wins on a field id collision; a write into the sheet store for a session filter is invisible.
- Mark/unmark global round-trips without duplicates or loss, and unmarking does not overwrite a sheet's own filter on the field.
- Disabling a session filter on one sheet leaves the other sheets alone.

### Step 3 — Conversion

- **Discrete:** all values selected → no filter; nothing selected without exclusion; the boundary where the exclusion list is used; an exclude-mode config with an empty `selectedValues`.
- **NULL:** `NOT IN` with NULL in the list would drop every row; "Keep NULL".
- **Range:** open ends, inclusive bounds.
- **Dates:** whole dates and datetimes compare in UTC and with the source's precision.
- **Pattern:** LIKE wildcards, inverse patterns, case.
- **Measures:** aggregated measures become HAVING; table-calculation columns are skipped.
- **Tables:** a filter limited to some tables of a union, and dotted column names.

### Step 4 — Hash

Under-hashing means a changed filter does not re-query or gets another filter's cached
result: treat it as **Critical**. Over-hashing only costs a query.
Known issue: `filtersToHashKey` and `excludedValues`, see `todo.md`.

### Step 5 — Lifecycle

- Adding or removing a table refetches the value lists and reconciles the selection.
- Zoom filters (`isZoomFilter`) are replaced and removed with the zoom.
- Undo restores sheet and session filters.

## Output template

```markdown
# Frontend Filters Review

## Summary
## Findings
### [Critical|High|Medium|Low] <title> (scope | conversion | hash | lifecycle)
- **Where:** file:line
- **What:** <the bug>
- **Why it matters:** <which rows are wrong>
- **Fix:** <concrete change>

## Conversion per filter type
| Filter type | Control shows | Filter sent | Agree? | Evidence |
| --- | --- | --- | --- | --- |

## Verification gaps
```

## Severity guide

- **Critical** — wrong rows for a filter; the hash leaves out a field that changes the predicate.
- **High** — wrong scope wins; a filter is lost on a scope or table change.
- **Medium** — NULL handling; a stale value list.
- **Low** — an unneeded re-query; naming or doc drift.
