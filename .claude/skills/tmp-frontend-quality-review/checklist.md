# Frontend Quality Review — Investigation Checklist

Use while executing Steps 3 to 6 of [SKILL.md](SKILL.md). Skip rows that do not
apply and say why.

The baseline columns were counted on 2026-12-26 over non-test `.ts`/`.tsx`
files under `frontend/src/`. They show where to look and how large each
inventory is. They are not findings, and they go stale: re-count anything you
report. Patterns are regular expressions; use whatever search tool you have.
File paths are under `frontend/src/` unless they start with `frontend/` or `docs/`.

## Performance

### Interaction latency

- [ ] Field drag and drop: work done per `dragover` / pointer move versus on drop
- [ ] Selection change: how many `FieldChip`s re-render (`frontend/ui-management.md` records a re-render storm; check whether the Zustand selectors in `stores/` fixed it)
- [ ] Filter draft editing: typing in a search box or dragging a range does not touch applied state or trigger a query
- [ ] Chart hover: tooltip and crosshair listeners per cell, work done per `mousemove`
- [ ] Split-handle and grid resize: layout work per frame, whether the chart re-plots during the drag or after it
- [ ] Sheet switch: what is recomputed versus served from `stores/sheetRenderCacheStore.ts`
- [ ] Global key listeners: handlers that run on every keystroke

| Pattern | Finds | Baseline |
|---------|-------|----------|
| `React\.memo\|memo\(` | memo boundaries | 23 files |
| `useDeferredValue\|startTransition` | deferred updates | 1 file (`ChartGrid.tsx`) |
| `addEventListener\(.keydown` | global key handlers | 15 files |
| `flushSync` | forced synchronous renders | re-count |
| `ResizeObserver\|requestAnimationFrame` | per-frame work | re-count |

### Scaling

- [ ] Point budgets in `CHART_TYPES.md` match the code, and the user is told when a result is capped or sampled
- [ ] Facet cell count: a cap or paging exists (`components/Visualization/FacetLimitDialog.tsx`)
- [ ] Long lists are virtualized: field list (yes, `react-window`), discrete filter values, table rows, snapshot gallery
- [ ] Work that is O(rows) in a render path instead of in a memo or the generator
- [ ] `JSON.stringify` or deep comparison on large objects for change detection

| Pattern | Finds | Baseline |
|---------|-------|----------|
| `react-window` | virtualized lists | 2 files (`FieldsPanel.tsx`, `FieldCategory.tsx`) |
| `JSON\.stringify` | stringify-based comparison | re-count |

### Load cost

- [ ] Entry chunk contents: which of `ag-grid-*`, `@duckdb/duckdb-wasm`, `apache-arrow`, `topojson-*` are reachable through static imports from `App.tsx`
- [ ] Map data (`utils/cities-50m.json`, `world-atlas`) is imported dynamically
- [ ] Devtools are excluded from the production path (`ChartControls.tsx` gates `DevSqlViewerControl`)
- [ ] Dialogs that are rarely opened but statically imported by a page shell

Lazy boundaries at baseline: the three pages in `App.tsx`, `ShapeSetDialog`,
`TableViewRows` (which pulls in ag-grid), `DevSqlViewerControl`,
`SqlQueryViewerDialog`. `utils/mapCities.ts` loads the cities file with a
dynamic import. `services/duckdbService.ts` imports `@duckdb/duckdb-wasm`
statically; check which chunk that lands in.

### Memory and leaks

- [ ] Module-level `Map`/`Set`/object caches with no eviction
- [ ] Zustand stores keyed by sheet or field that are not cleared when the sheet or data source goes away
- [ ] `addEventListener`, `ResizeObserver`, `matchMedia`, timers: each has a cleanup
- [ ] Plot nodes, Arrow tables or query results retained after a sheet switch

## Clean code

### Responsibility

Largest source files at baseline (lines). Size alone is not a finding; decide
whether each does one job.

| File | Lines |
|------|-------|
| `App.tsx` | 1096 |
| `components/ConnectionRestoreDialog.tsx` | 1089 |
| `components/Visualization/DebugView.tsx` | 1059 |
| `components/Visualization/ChartGrid/MultiPlotGrid.tsx` | 968 |
| `pages/VisualizationPage.tsx` | 945 |
| `hooks/useFilterMetadata.ts` | 887 |
| `components/Visualization/ChartArea/components/ChartControls.tsx` | 868 |
| `components/Visualization/ChartGrid/PlotArea.tsx` | 832 |
| `components/Visualization/FieldsPanel/CompactMetadataSelector.tsx` | 822 |
| `queryBuilder/queryBuilder.ts` | 797 |
| `components/Visualization/Overrides/OverlaysSection.tsx` | 787 |

- [ ] Components that mix data fetching, state derivation and markup
- [ ] Hooks that return a large bag of unrelated values
- [ ] Functions with many boolean parameters or long positional argument lists
- [ ] Props interfaces above roughly 15 props where most are forwarded unchanged

### Duplication

Paths in this list are under `components/` or `components/Visualization/`.

- [ ] `ConnectionForms/*ConnectionForm.tsx`: shared field, validation and submit scaffolding
- [ ] `Overrides/*FieldControl.tsx`: per-channel controls (colour, size, shape, label, tooltip, region, event, background, line style)
- [ ] Drop zones: `DropZone.tsx`, `Properties/PropertyDropZone.tsx`, `Filters/FilterDropZone.tsx`, `TableColumnsDropZone.tsx`, `dropZoneStyles.ts`
- [ ] Menus: `ContextMenu.tsx`, `SubMenu.tsx`, MUI `Menu`, MUI `Popover`
- [ ] Dialog scaffolding repeated across the 24 dialog files
- [ ] Utility functions reimplemented locally instead of imported from `utils/`

### Type safety and suppressions

| Pattern | Finds | Baseline |
|---------|-------|----------|
| `: any\b\|as any\b` | untyped values | 210 files |
| `@ts-ignore\|@ts-expect-error` | compiler suppressions | 4 files |
| `eslint-disable` | lint suppressions | 25 files |

- [ ] `any` at boundaries: API responses, Arrow decoding, Plot options, drag payloads
- [ ] Suppressions without a reason comment
- [ ] `exhaustive-deps` suppressions that hide a stale closure

### Naming, leftovers, logging, docs

- [ ] Names left over from a migration (for example the `table-refactor` chart-type id)
- [ ] Two modules with one role (`types.ts` beside `types/`, `apiService.ts` beside `services/api/`)
- [ ] Mixed styling in one component: CSS module, `sx` and inline `style` together without a reason (`theme/THEMING.md` says which mechanism suits which consumer)
- [ ] `console.*` in production paths; anything that could log credentials, connection strings or data values
- [ ] Doc contradiction to confirm: `hooks/HOOKS.md` calls barrel imports preferred, `ARCHITECTURE.md` calls the hook and service barrels legacy

| Pattern | Finds | Baseline |
|---------|-------|----------|
| `console\.(log\|warn\|error)` | direct logging | 70 files |
| `devLog` | the dev-only logger | 16 files |
| `module\.css` | CSS-module imports | 61 files |
| `sx=\{\{` | MUI `sx` | 104 files |
| `style=\{\{` | inline style | 50 files |

## Extensibility

For each scenario in SKILL.md Step 5, fill in:

| Touchpoint (file) | Why it must change | Compiler-found or silent |
|-------------------|--------------------|--------------------------|

- [ ] `CHART_TYPE_REGISTRY` is a `Partial<Record<UserChartType, …>>` and covers grid-level types only; find where the other chart types get their metadata
- [ ] Sites that compare chart-type, cell-kind or connector ids directly instead of asking a registry
- [ ] `switch` statements over a union without a `never` exhaustiveness check
- [ ] Hand-kept lists that must stay in sync with a union type or with the backend
- [ ] Per-connector branches in components that the backend `ConnectorSpec` could drive
- [ ] The saved-configuration schema: does a new piece of sheet state need a migration, and is that discoverable (depth belongs to `frontend-state-persistence-review`)
- [ ] The opposite failure: registries with one entry, options nobody sets, indirection added for a variant that never arrived

| Pattern | Finds | Baseline |
|---------|-------|----------|
| `switch \(.*(chartType\|kind\|type)\)` | dispatch sites | 18 files |
| `=== '(bar\|line\|scatter\|pie\|heatmap\|map\|cdf\|density)'` | direct chart-type comparison | re-count |
| `=== '(clickhouse\|csv\|sqlite\|influxdb\|kaggle\|huggingface)` | direct connector comparison | re-count |

## UX best practices and consistency

### Pattern inventory

For each row, collect the variants, pick the convention, list the outliers.

| Pattern | Pattern to search | Baseline | What to compare |
|---------|-------------------|----------|-----------------|
| Dialogs | `<Dialog\b` | 24 files | Title wording, button order, primary-action styling, Enter and Escape, focus on open |
| Native confirm | `window\.(confirm\|alert\|prompt)\(` | 1 site (`App.tsx`) | Why this one is not an MUI dialog |
| Toasts | `<Snackbar` | 1 file (`App.tsx`) | Which events reach it and which never do |
| Inline alerts | `<Alert\b` | 13 files | Severity use (8 error, 6 info, 5 warning, 1 success), dismissal, placement |
| Spinners | `<CircularProgress` | 17 files | Size, placement, when a spinner versus the modal |
| Other loading | `<LinearProgress`, `<Skeleton`, `LoadingModal` | 2, 1, 4 files | Thresholds in `config/loadingConfig.ts`; cancel support |
| Tooltips | `<Tooltip\b` | 43 files | `enterDelay` (400, 500, 600 and 800 all occur), `arrow` (16 uses), placement |
| Native titles | `title=` | 76 files (includes component props) | Native `title` attributes beside MUI tooltips |
| Icon buttons | `<IconButton` | 92 uses in 42 files | `aria-label` or tooltip on each, `size` |
| Menus | `<Menu\b`, `<Popover\b`, `ContextMenu` | 14, 17, 22 files | When each is used; dismissal and keyboard behaviour |
| Error boundary | `componentDidCatch\|getDerivedStateFromError\|errorElement` | 0 files | What the user sees when a render throws |
| Tablet mode | `useTabletUi` | 12 files | Hover-only or drag-only affordances with no tap path |
| UI preferences | `localStorage` | 8 files | Which preferences persist, key naming, what resets them |

### Wording

Leads found while building the baseline; confirm before reporting:

- Button labels `Ok` and `OK` both exist; so do `Reset` and `Reset all`, and `Close` beside `Cancel` for dismissing a dialog.
- Tooltip capitalization mixes sentence case and title case in one toolbar (`ChartControls.tsx`: "Hide side panels" beside "Exit Fullscreen").
- Empty-state texts differ in punctuation ("No chart data available" with and without a full stop) and in whether they say what to do next.

- [ ] Terms match the user manual in `docs/` (sheet, shelf, snapshot, measure group, virtual column)
- [ ] Error messages say what happened and what to do, and expose no raw backend trace or credential
- [ ] Empty states tell the user the next action

### Behaviour

- [ ] Status: stale chart, running query, capped or sampled result, failed operation are each visible (`QueryStatusIndicator`, `DatasetStatus`)
- [ ] Destructive actions (remove sheet, clear shelf, delete snapshot, disconnect) are undoable or confirmed
- [ ] Drop zones share accept, reject and hover states
- [ ] Filter draft/apply: pending changes are visible, and discarding them is possible
- [ ] Keyboard shortcuts do not fire while typing in an input, do not conflict, and are discoverable
- [ ] No layout shift when a loading state resolves; scroll and selection survive a re-query
- [ ] Sheet switch and panel collapse preserve state

### Visual system

- [ ] Card rules from `theme/THEMING.md`: cards do not nest, a well is not padded, collapsible sections use `Properties/SectionHeader`, content uses `--df-section-inset`
- [ ] Resize boundaries read from `components/Layout/layoutTokens.ts`
- [ ] Local `fontSize`, `borderRadius` or spacing values that override the dense theme in `theme/index.ts`
- [ ] All four schemes: text on filled surfaces, disabled states, focus rings, chart chrome
- [ ] Tablet: tap targets use `--df-touch-target`

## Verification gaps to mention in the report

- [ ] Whether a production build was run and chunk sizes inspected
- [ ] Whether the running app was inspected, and in which schemes and modes
- [ ] No automated visual, contrast or interaction-latency checks exist; say which findings would need one to stay fixed
