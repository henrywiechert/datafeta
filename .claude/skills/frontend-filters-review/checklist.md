# Frontend Filters Review — Investigation Checklist

Use with [SKILL.md](SKILL.md). Grep examples assume `cd frontend` unless a `../backend` path is shown.

## Scope precedence

- [ ] Session wins on a field id collision
- [ ] Mark/unmark global loses and duplicates nothing
- [ ] Disabled filters are removed for both scopes

```bash
rg "mergeFilterConfigurations|mergeFilterFields|removeDisabledFilterConfigurations|buildEffectiveFilterConfigurations" src -n
rg "markFilterAsGlobal|unmarkGlobalFilter|removeGlobalFilter" src/hooks/useGlobalFilters.ts -n
```

## Conversion

- [ ] All selected → no filter; pure exclusion → NOT IN
- [ ] NULL inside an exclusion list
- [ ] Bounds inclusive on both sides, open ends allowed
- [ ] Measure filters become HAVING; table calculations are skipped

```bash
rg "convertFilterConfigsToFilters" src -n
rg "excludedValues|selectedValues|totalAvailableCount|selectionMode|windowCalc" src/queryBuilder/queryBuilder.ts -n
rg "NOT IN|notin|isnull|BETWEEN|LIKE" ../backend/services/query_components/filter_builder.py -n
```

## Hash

- [ ] Every field that changes the predicate is in the key

```bash
rg "filtersToHashKey" src -n
```

## Lifecycle

- [ ] Table change refetches and reconciles value lists
- [ ] Zoom filters follow the zoom
- [ ] Undo restores both scopes

```bash
rg "reconcileToValueUniverse|isZoomFilter|sessionFilterUndo" src -n
```

## Existing tests

`filterReducer.test.ts`, `filterActions.test.ts`, `sheetConfigHash.test.ts`, query builder tests. No test covers `effectiveFilters.ts` directly.
