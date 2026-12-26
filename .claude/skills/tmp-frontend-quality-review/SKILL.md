---
name: tmp-frontend-quality-review
description: >-
  TEMPORARY skill for one review round. Reviews the React/TypeScript frontend
  through four lenses: performance (interaction latency, data-size scaling, load
  cost, memory), clean code (responsibility, duplication, type safety, naming),
  extensibility (what it costs to add a chart type, shelf, connector, overlay or
  colour scheme) and UX best practices and consistency (feedback, loading, dialogs,
  tooltips, empty states, wording, tablet mode, colour schemes). Use when the user
  asks for a frontend quality review, a clean-code or extensibility assessment, or
  a UX consistency review. Distinct from frontend-react-review (render idioms,
  a11y, edge cases) and frontend-architecture-review (import graph, wiring, chart
  grid sizing): this skill asks how the frontend holds up under growth and whether
  it feels like one product.
---

# Frontend Quality Review (temporary)

Temporary skill for the current review round. When the round is done, delete
`.claude/skills/tmp-frontend-quality-review/`; the permanent review skills stay.

Review the frontend as a senior staff engineer who also owns the product's feel.
The product is a Tableau-like analysis tool: a dense, expert UI where users drag
fields onto shelves and expect the chart to follow without delay. It is
desktop-first, has a tablet mode, and ships four colour schemes (light, dark,
dim, solarized). Those facts set the bar for all four lenses.

Paths below are relative to the repository root.

## The four lenses

| Lens | The question it answers |
|------|-------------------------|
| **Performance** | Where does the user wait, and what makes that wait grow with data size, field count or facet count? |
| **Clean code** | Can someone change this module without first reading three others? |
| **Extensibility** | What does adding the next chart type, shelf, connector or overlay cost, and does the compiler tell you what you forgot? |
| **UX best practices and consistency** | Does the same situation look, read and behave the same everywhere, and is each pattern a good one? |

## Scope

- Default target: `frontend/src/` (about 630 source files and 280 test files).
  If the user names a feature, folder or diff, restrict the review to it and say so.
- The codebase is too large to read in full. Review the hot paths and the
  extension seams in depth, sample the rest, and list in the report what you did
  not look at. A reader who assumes full coverage will draw wrong conclusions
  from a clean section.
- This skill produces a report. Do not refactor or fix anything unless the user asks.
- Deliver the report in the reply. Do not write it to a file unless asked.

### What the neighbouring skills own

Findings in these areas are welcome when they bear on one of the four lenses,
but do not rebuild the neighbour's analysis:

- `frontend-react-review`: context value identity, memo comparators, hook idioms, accessibility, edge cases.
- `frontend-architecture-review`: import cycles, state placement, the Plot wrapper boundary, chart-grid scroll and sizing.
- `frontend-query-pipeline-review`, `frontend-plot-generator-review`, `frontend-filters-tiering-review`, `frontend-state-persistence-review`, `frontend-datetime-review`, `frontend-multitable-measuregroups-review`: correctness of those subsystems.

### What CI already enforces

`.github/workflows/test.yml` runs `npm run check:cycles`, `npm run lint`, the
tests and the build. The lint config rejects colour literals in `.ts`/`.tsx`,
and `src/theme/cssColorBudget.test.ts` does the same for `.css`. Do not report
violations those gates would catch. Report a hole in a gate (an override list
that grew, a pattern the rule cannot see) instead.

## Workflow

```
Quality Review Progress:
- [ ] Step 1: Read the docs and map the hot paths and extension seams
- [ ] Step 2: Run the cheap verification
- [ ] Step 3: Performance
- [ ] Step 4: Clean code
- [ ] Step 5: Extensibility
- [ ] Step 6: UX best practices and consistency
- [ ] Step 7: Synthesize and deliver the report
```

### Step 1: Read the docs and map the terrain

The docs are maintained and save a lot of rediscovery, but they can drift, so
treat a doc/code mismatch as a finding in its own right.

- `frontend/src/ARCHITECTURE.md`: import boundaries, the encoding-field and shelf registries, the cell-kind model.
- `frontend/src/theme/THEMING.md`: tokens, the card layout rules, guardrails, and the list of things that are deliberately not themed.
- `frontend/ui-management.md`: provider tree, re-render chains, known performance issues.
- `frontend/src/hooks/HOOKS.md`, `frontend/src/contexts/CONTEXTS.md`.
- `frontend/src/observable-plot-generator/ARCHITECTURE.md` and `chartTypes/CHART_TYPES.md`: extension model and point budgets.
- Component docs: `Overrides/Overrides.md`, `Properties/Properties.md`, `Filters/Filters.md` under `frontend/src/components/Visualization/`.

Then identify the hot paths (field drag and drop, selection, filter draft
editing, chart hover and crosshair, panel and grid resize, sheet switch) and
the extension seams listed in Step 5.

### Step 2: Run the cheap verification

```bash
cd frontend && npx tsc --noEmit
cd frontend && npm run check:cycles
make lint
```

Run tests only for the areas you examine
(`cd frontend && CI=true npm test -- --watchAll=false <path>`). A production
build prints gzipped chunk sizes, which is the only measured input for load
cost, but it takes minutes and rewrites `frontend/build/`; run it when load
cost is in question, and say whether you did. The dev servers are usually
already running: do not start, stop or restart them. If a tool fails for an
environment reason, stop and ask.

### Step 3: Performance

Work outward from what the user feels. Detailed prompts and search patterns are
in [checklist.md](checklist.md).

1. **Interaction latency.** For each hot path, trace what runs between the input event and the paint: which state changes, which components re-render, whether a query or a full re-plot is triggered. A drag that re-renders the chart grid on every pointer move matters more than any number of unmemoized leaves.
2. **Scaling.** Find what grows with data: rows (point budgets in `CHART_TYPES.md`), facet cells, field-list length, discrete filter value lists, table rows, sheet count. For each, check that a cap, virtualization or a degraded mode exists and that the user is told when it kicks in.
3. **Load cost.** Check which heavy dependencies sit in the entry chunk versus a lazy one: `ag-grid`, `@duckdb/duckdb-wasm`, `apache-arrow`, `topojson-*`, the map data files, the devtools. The three pages and a few dialogs are already lazy.
4. **Memory and leaks.** Module-level caches and Zustand stores that only grow (`src/stores/`, layer-query caches), listeners and observers without cleanup, retained Arrow tables or plot nodes after a sheet switch.

Label every performance finding as **measured** (profile, timing, build output)
or **inferred** from reading code. An inferred finding needs the causal chain
spelled out, since without it the reader cannot tell a real cost from a
plausible-sounding one.

### Step 4: Clean code

Judge whether code is easy to change, not whether it matches a style guide.

- **Responsibility.** For the largest files (list in the checklist), decide whether the size comes from one cohesive job or from several jobs sharing a file. Only the second is a finding, and the finding should name the jobs.
- **Duplication.** The project rule is "search before implementing". Look for parallel implementations that have started to diverge: the connector forms, the per-channel field controls in `Overrides/`, the drop-zone variants, dialogs that re-implement the same title/actions scaffolding. Divergence between copies is the evidence that matters; identical-looking boilerplate is a weaker finding.
- **Type safety.** `any`, `@ts-ignore` and `eslint-disable` sites, weighted by where they sit. An `any` at an API or Arrow boundary hides more than one in a test helper.
- **Naming and leftovers.** Names that no longer describe what the thing does, migration residue, two modules with the same role. Mention unrelated dead code; do not propose deleting it as part of this review.
- **Logging.** `console.*` beside the `devLog` helper: which paths log in production, and whether anything logged could carry credentials or data values.
- **Comments and docs.** Comments that explain why are an asset here; flag doc statements that contradict each other or the code.

### Step 5: Extensibility

Run change scenarios against the code instead of judging abstractions in the
abstract. For each scenario, list every file a developer would have to touch
and mark each touchpoint as **compiler-found** (an exhaustive `switch`, a
`Record` keyed by a union, a required prop) or **silent** (a string comparison,
a `Partial<Record<…>>`, a hand-kept list, a doc). Silent touchpoints are the
finding: they are what turns "add a chart type" into a bug report three weeks
later.

Paths in this table are under `frontend/src/`.

| Scenario | Known seams to start from |
|----------|---------------------------|
| New chart type | `CHART_TYPE_REGISTRY` in `observable-plot-generator/chartTypeRegistry.ts`; in the same folder `chartTypes/chartTypePresentation.ts`, `detectDefaultUserChartType` in `helpers/chartTypeResolver.ts` and `GridCellContent` in `gridModel.ts`; its dispatch in `components/Visualization/ChartGrid/PlotArea.tsx`; `config/chartLayoutConfig.ts`; `components/Visualization/Overrides/ChartTypeControl.tsx` |
| New single-field shelf or encoding channel | `ENCODING_FIELDS` in `utils/encodingFields.ts`, `SINGLE_FIELD_SHELVES` in `types/shelves.ts`; `ARCHITECTURE.md` says the state key, reducer cases, channel and drop-zone control are still added by hand |
| New connector | `CONNECTION_TYPES` in `types/connection.ts`, `components/ConnectionForms/`, `hooks/useConnectionForm.ts`, `utils/connectorTraits.ts`, `components/ConnectionRestoreDialog.tsx`; the backend already describes connectors through `ConnectorSpec`, so check how much the frontend hard-codes per connector |
| New overlay | `OVERLAY_META` and `DEFAULT_OVERLAYS` in `observable-plot-generator/overlays/types.ts`, `components/Visualization/Overrides/OverlaysSection.tsx` |
| New colour scheme | "Adding a scheme" in `theme/THEMING.md`, `theme/tokens.def.json` |
| New side layer | `components/Visualization/ChartArea/hooks/useLayerQuery.ts`, `observable-plot-generator/layers/types.ts` |

Also search for code that bypasses a registry by matching chart-type or
connector ids directly; each such site is a silent touchpoint.

Extensibility cuts both ways. The project rules ask for the minimum code that
solves the problem and no abstractions for single-use code, so flag speculative
generality (a registry with one entry, an option nobody sets) with the same
weight as a missing seam, and recommend a new abstraction only where two or
three real variants already exist.

### Step 6: UX best practices and consistency

Consistency is found by inventory, not by reading one component at a time. For
each pattern in the checklist, collect the variants that exist, count them, and
decide which one the app should converge on: the documented convention if there
is one (`THEMING.md` card rules, the dense theme in `frontend/src/theme/index.ts`,
`Properties/SectionHeader`), otherwise the majority. Report the outliers
against that convention. A finding that says "inconsistent" without naming the
target convention is not actionable.

Then judge the patterns themselves against what suits an expert analysis tool:

- **System status.** Can the user always tell whether the chart reflects the current shelves, a query is running, a result was sampled or capped, or an operation failed?
- **Feedback channel.** Which situations use the snackbar, an inline `Alert`, a dialog, an in-chart message or nothing, and is the choice predictable?
- **Forgiveness.** Destructive actions should be undoable or confirmed. Check which actions record an undo point (`useRecordUndoPoint`) and which neither undo nor confirm.
- **Recovery.** What the user sees when a render throws, a query fails or the backend is unreachable, and whether the message says what to do next.
- **Stability.** Layout shift while loading, state lost on sheet switch or panel collapse, controls that move between modes.
- **Wording.** Capitalization, terminology (compare with the user manual in `docs/`), button labels, empty-state texts.
- **Tablet mode and schemes.** Hover-only or drag-only affordances without a tap alternative under `[data-ui="tablet"]`; contrast and legibility in all four schemes, which the colour-literal lint does not check.

If browser tools are available and `http://localhost:3000` responds, look at
the running app for this lens; several of these questions cannot be settled
from source. Otherwise state that the UX findings come from code reading only.

### Step 7: Synthesize and deliver

Record for each finding: lens, severity, location (`path:line`), what the code
does, the cost to the user or developer, one concrete next step, and rough
effort. Quote at most 5 to 10 lines per finding. Prefer a few well-evidenced
findings per lens over an exhaustive list; when many sites share one cause,
report the cause once and list the sites.

## Output template

```markdown
# Frontend Quality Review

## Summary
[3 to 5 sentences: overall state, the two or three findings that matter most, what is working well]

## Coverage
[What was read in depth, what was sampled, what was not looked at; which checks ran and their result; whether the running app was inspected]

## Performance
| # | Severity | Location | Finding (measured / inferred) | Cost | Next step |

## Clean code
| # | Severity | Location | Finding | Cost | Next step |

## Extensibility
| Scenario | Files to touch | Compiler-found | Silent | Verdict |
[Then findings in the same table shape as above]

## UX best practices and consistency
| Pattern | Variants found (count) | Convention to converge on | Outliers |
[Then findings in the same table shape as above]

## Working well
[Patterns worth keeping, so they are not refactored away]

## Prioritized recommendations
| Priority | Action | Lens | Effort |
```

## Severity guide

| Level | When to use |
|-------|-------------|
| **Critical** | The app freezes or crashes on realistic data; a user action loses work with no undo or warning; an extension seam that silently produces wrong charts |
| **High** | Lag on a core interaction; a module nobody can change safely; a scenario with several silent touchpoints; a pattern split that confuses users (two ways to confirm, status that lies) |
| **Medium** | Localized cost or duplication; one silent touchpoint; an inconsistency users notice but work around |
| **Low** | Wording, naming, minor duplication, doc drift |

## Review principles

1. **Evidence over generic advice.** Tie every finding to a path and line in this codebase. A grep count is a lead, not a finding: read the sites before reporting.
2. **Respect documented tradeoffs.** `THEMING.md` lists things that are deliberately not themed (data-viz palettes, the inverted tooltips, the global selectors in `App.css`); the UI is dense on purpose; `useDeferredValue` in `ChartGrid` shows a stale grid by design. Explain the cost of a tradeoff if you disagree, and do not report it as an oversight.
3. **Name the convention.** Every consistency finding states what to converge on and why that variant.
4. **Size the fix to the project.** The repository favours minimal, focused changes and asks before refactors that touch many files. Recommend the smallest step that removes the cost, and say when a recommendation needs a preparatory refactor.
5. **Separate what you checked from what you assume.** Mark inferred performance costs, unverified UX behaviour and unread areas as such.

## Additional resources

- Investigation checklist, search patterns and a baseline inventory: [checklist.md](checklist.md)
