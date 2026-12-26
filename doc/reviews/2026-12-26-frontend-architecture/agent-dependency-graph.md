<!-- Sub-agent report, saved verbatim on 2026-12-26. Part of the frontend architecture review; see report.md for the merged result. -->

> **Sub-agent report: Dependency graph and cycles.** Scope: Module dependency graph: import cycles, fan-in and fan-out, folder layering, barrels, orphans. Read-only review of `frontend/src` as of 2026-12-26 (working tree, including uncommitted changes). The text below the line is the agent's unedited output; the merged and spot-checked result is in [report.md](./report.md).

---

**Scope note:** scratch files went to the session-state folder rather than `/tmp` (my environment forbids `/tmp`) and are deleted; nothing in the repo was touched. Fan-in/out and matrix counts are file-pair edges including `import type`, tests excluded (628 code files).

## Checks run
| Command | Result |
|---|---|
| `npm run check:cycles` | Pass: 951 files (628 code, 281 test, 38 css, 4 json), 0 cycles, no resolver warnings |
| Same, from a scratch dir with `skipTypeImports:false` | **12 cycles**, forming 7 strongly connected groups (one of 18 files) |
| `madge --json` in both modes, analysed in Python | 3114 runtime edges, 3435 with type edges |
| `madge --orphans` in both modes | 18 non-test orphans; 13 after removing the entry point and `.d.ts` |

**What the gate does not see:**
- **Type edges.** `frontend/.madgerc` sets `skipTypeImports:true`, so `import type` and inline `import('…').T` are skipped (acknowledged in `.github/workflows/test.yml:69`).
- **Folder-level cycles.** The check is file-level only.
- **Lazy edges.** `import()` and `React.lazy` count as static edges.
- **Not blind spots:** no path aliases exist (every bare specifier is an npm package), tests are included, and a plain `import {T}` of a type counts as runtime, so the zero is conservative.

## Cycles (all type-only, erased at build; no init-order risk)
| Cycle | Back-edge | Recommended cut |
|---|---|---|
| `types/*` ↔ `contexts/VisualizationContext/types.ts` ↔ `persistedKeys.ts` | `types/sheet.ts:132,164` | Move `CategoryTickStyles` and `ChartTypeParams` into `types/` |
| `types/*` → `observable-plot-generator/layers/types.ts` → `viewPlanner/eventLayer.ts` → `types.ts` | `types/channels.ts:13`, `types/sheet.ts:158` | Move `EventLayerParams` into `types/` |
| `types/sheet.ts` → `overlays/types.ts` → `types/field.ts` | `types/sheet.ts:162` | Move `OverlayConfig` into `types/` |
| `types/field.ts` ↔ `utils/windowCalcUtils.ts` | `types/field.ts:8` | Declare the `WindowCalcType` union in `types/field.ts` |
| `types/field.ts` ↔ `types/query.ts` | `types/field.ts:9` | Move `ColumnCastConfig` to `field.ts` |
| `services/configurationService.ts` ↔ `components/ConnectionRestoreDialog.tsx` | `configurationService.ts:16` | Move the override interfaces to `types/connection.ts` |
| `ConnectionForms/types` ↔ `influxdbForm`; `viewPlanner/types` ↔ `mapRegionLayer`; `Layout/useSplitDrag` ↔ `splitDragPreview`; `loadingStore` ↔ `loadingReducer`; `devtools/queryLog` ↔ `queryLogImpl` | The `import type` in each pair | Benign; move the shared type to the leaf |

## Fan-in (top 20, typed pass)
| Module | In | Verdict |
|---|---|---|
| `types.ts` | 309 | Expected type hub, but it is the root file, not `types/index.ts` |
| `theme/tokens.ts` | 80 | Expected |
| `utils/fieldUtils.ts` | 68 | Borderline: 88 of 100 symbol uses are two naming helpers, yet the file also holds column-to-field mapping and timeline normalization |
| `config/chartLayoutConfig.ts` | 43 | **Smell**: constants, a DOM scrollbar measurement at import (l.59-82), and an import from `components/` |
| `contexts/VisualizationContext/index.ts`, `DataSourceContext/index.ts` | 42, 32 | Expected hook entry points |
| `observable-plot-generator/utils/colorSchemeUtils.ts`, `…/types.ts` | 39, 34 | Internal to the generator (37 and 32) |
| `contexts/VisualizationContext/types.ts` | 36 | Acts as a second type hub |
| `gridModel.ts`, `viewport/chartViewport.ts` | 28, 28 | The generator's real public surface (23 and 13 from components) |
| `utils/syntheticFields.ts`, `config/colorSchemes.ts` | 27, 26 | Expected |
| `apiService.ts` | 26 | Legacy facade still in use |
| `overlays/types.ts`, `helpers/chartTypeResolver.ts` | 25, 21 | Mostly internal (15 each) |
| `services/api/apiClient.ts` | 21 | Expected |
| `types/field.ts` | 18 | Narrow type import, acceptable |
| `hooks/useRecordUndoPoint.ts`, `datetime/datetimeDisplayFormat.ts`, `utils/encodingFields.ts`, `…/viewport/viewportController.ts` | 17, 17, 16, 15 | Expected |

## Fan-out (top 20)
| Module | Out | Verdict |
|---|---|---|
| `pages/VisualizationPage.tsx` (945 lines) | 42 | Legitimate page shell, oversized |
| `ChartArea/useChartPipeline.ts` | 38 | Legitimate orchestrator |
| `Overrides/FieldOverridesPanel.tsx` | 36 | Section host; 20 are sibling components |
| `observablePlotGenerator.ts` | 34 | Legitimate entry |
| `faceting/barFacetGenerator.ts` (711 lines) | 30 | **Not an orchestrator**: one chart family's faceting reaching 9 utils and 5 grid modules |
| `ChartGrid/MultiPlotGrid.tsx` (968 lines), `ChartGrid.tsx` | 28, 24 | Grid hub (see agent c) |
| `App.tsx` (1096 lines) | 27 | Root, but does API and services work itself |
| `faceting/facetGenerator.ts`, `grid/coreGridGenerator.ts` | 23, 23 | Legitimate |
| `ChartArea.tsx`, `XAxes.tsx` | 21, 21 | Acceptable |
| `CompactMetadataSelector.tsx`, `cellCharts.ts`, `mapChart.ts` | 20 each | Acceptable |
| `PlotArea.tsx`, `SheetView.tsx` | 19, 19 | Acceptable |
| `useChartGeneration.ts`, `useQueryExecution.ts`, `barCore.ts` | 18 each | Acceptable |

## Folder matrix: upward edges
Thirteen buckets (`components`, `hooks`, `contexts`, `stores`, `services`, `utils`, `config`, `datetime`, `queryBuilder`, `viewPlanner`, `observable-plot-generator`, `devtools`, `apiService.ts`) form **one strongly connected component**. Fifteen runtime file edges are the minimum set that breaks it:

| Edge class | n | Files | Verdict |
|---|---|---|---|
| hooks → components | 4 | `useConnectionForm.ts:29,36`, `usePartSelection.ts:18`, `useShelfActions.ts:20` | Misfiled: form state, `selectablePartNames`, and the hook `Overrides/useFieldOverrides.ts` |
| config → components | 1 | `chartLayoutConfig.ts:9` → `Layout/layoutTokens.ts` | Misfiled tokens; belongs in `theme/` |
| generator → components | 1 | `utils/categoryTickFormatter.ts:2` → `ChartGrid/utils/layoutUtils.ts` | **Real**: one constant, and `layoutUtils.ts` imports three generator modules back (one edge from a cycle) |
| utils → contexts / generator / queryBuilder | 4 | `filterActions.ts:19,21`, `effectiveChartType.ts:2`, `cascadingFilters.ts:9` | `:19` is a type pulled through the barrel (70-module closure); the rest are misfiled helpers |
| datetime → generator / utils | 2 | `dateTimeValueModel.ts:6`, `datetimeUtils.ts:11` | Real ping-pong: `dateFormatUtils.ts` imports datetime back |
| viewPlanner → generator | 1 | `buildViewSpec.ts:2` → `chartTypeRegistry.ts` | Mutual: the generator imports viewPlanner six times |
| apiService ↔ services | 1 | `apiService.ts` re-exports `services/api` | Three services and `queryBuilder/syntheticQueryBuilder.ts:13` import the root facade |
| devtools → services | 1 | `SqlQueryViewerDialog.tsx:32` | Acceptable (dev-only) |

- **Outside that set:** contexts → generator has 8 runtime edges (`initialState.ts:5-8`, `reducers/index.ts:13`, `overridesReducer.ts:3-4`).
- **Type-only upward edges (10):** `types/` → contexts, generator, utils (5); utils → generator and services (4); services → components (1).
- **Clean:** the generator, `viewPlanner`, `queryBuilder`, `datetime`, `aggregations`, `utils` and `services` import no React or MUI. Devtools is entered only through the `NODE_ENV` lazy gate (`ChartControls.tsx:33`) and the no-op shim `devtools/queryLog.ts`.

## Findings
| Sev | Location | Observation | Impact | Recommendation |
|---|---|---|---|---|
| High | Folder graph | 13 buckets in one cycle group, held by 15 edges | No folder has a layer rank; the gate cannot see it | Fix the 15 edges, then add a folder-order check. |
| High | `observable-plot-generator/` | 85 of 132 inbound edges (72 runtime) bypass the entry files and documented helpers; 34 of 105 modules are imported externally; `observablePlotGenerator.ts` has one external importer | "Package-like" is not true, so internals cannot move freely | Publish a real public surface for what consumers use: utils (39), domains (13), viewport (13), overlays (12), chartTypes (3), faceting (3), grid (1), helpers (1). |
| Medium | `types/sheet.ts`, `channels.ts`, `field.ts` | The type hub imports types from contexts, the generator and utils | 18-file type cycle; `types.ts` type-reaches 30 modules | Move the persisted shapes into `types/`. |
| Medium | `contexts/VisualizationContext` | State defaults and reducers import generator internals | The state layer depends on the render engine | Move the defaults to `types/` or `config/`. |
| Medium | `config/chartLayoutConfig.ts` | Mixed concerns plus a DOM side effect, with 25 generator importers | The "pure" generator loads DOM code and a components file | Split constants from measurement and from tokens. |
| Low | `hooks/index.ts`, `services/index.ts`, `utils/index.ts` | Zero importers, tests included | They keep `hooks/useMetadata.ts`, `utils/fieldClassification.ts` and `utils/fieldColumnName.ts` alive | Delete them. |
| Low | `types.ts` + `types/`; `Visualization/ChartArea.tsx` + `ChartArea/`; `chartTypes/lineChart.ts` + `lineChart/` | The file shadows the directory index | `ChartArea/index.ts` (four `export *`, 17 hooks) is unreachable | Collapse each pair to one. |
| Low | `apiService.ts` | 26 importers plus 12 tests | The facade hides which API a module uses | Migrate to `services/api/*`. |
| Low | `.madgerc` | Type cycles are ungated | They will grow unnoticed | Add a non-blocking typed pass. |

- **`export *` barrels:** only `ChartArea/hooks/index.ts` (17 modules, 3 importers) merges unrelated hooks into one island. `utils/index.ts` and `ChartArea/index.ts` are dead, and `datetime/index.ts` is cohesive.
- **`stores/index.ts`:** 4 importers.
- **Dead modules (0 importers, text search confirmed; some are mentioned only in `.md` files):** `components/Navigation/SheetTab.tsx`, `components/VersionDisplay.tsx`, `ChartArea/hooks/useQueryFingerprint.ts`, `ChartGrid/GridCellLayer.tsx`, `Color/ColorPanel.tsx` (with `ColorDropZone.tsx`), `Color/ColorSchemeSelector.tsx`, `Color/ManualColorSelector.tsx`, `Table/index.ts` (`export {}`), `reducers/virtualColumnReducer.ts`.

## Working well
- Zero runtime cycles, on a conservative count.
- The pure folders are free of React and MUI.
- The devtools gate holds.
- No module is imported only by tests.
- `viewPlanner` and `queryBuilder` have small closures (35 and 25 modules).

## Doc/code drift
- `ARCHITECTURE.md` calls `types/index.ts` the hub, but 309 importers resolve to root `types.ts` and `types/index.ts` has one importer.
- "Legacy compatibility surfaces" describes three barrels that are actually dead.
- "Enter through `observablePlotGenerator` or documented helpers" is contradicted as above, and no list of helpers exists.
- `observable-plot-generator/ARCHITECTURE.md`'s module tree omits `chartTypeRegistry.ts` and most of the 105 files.
- `CONTEXTS.md:166`, `HOOKS.md:344`, `ChartArea.md:27` and `Color.md:11` describe dead modules.
- `README.md:37` presents `apiService.ts` as the API layer.

## Not covered
- `@observablehq/plot` imports outside the generator.
- jest.mock path coupling.
- Bundle or chunk impact.
- Whether `gridModel.ts`'s value import of Plot is erased.
- A full subfolder graph inside the generator (six mutual subfolder pairs exist under `components/`, all small).
