# Geo chart — design starting point

Locked product and technical decisions for the **point map** chart type. Implementation follows this doc; choropleth and map-driven filtering are explicitly out of MVP.

---

## Status and next steps (handoff)

**Where the work is:** branch `geodata-v2`, rebased onto `master` (Dec 2026). Phase 1 is implemented: point map on Mercator, frame-filling cells, aspect-locked pan/zoom, culled 110m/50m linework (§ Vector outline basemap, § Map navigation).

**State (Dec 13, 2026):** binned map, zoom-following bin width and optional raster tiles are implemented and unit-tested (frontend 2,166 tests, backend 1,245; tsc clean) but **not yet checked in the browser and not committed** (the binned map itself is committed in 77b738e5). Region query and tile alignment were checked against the live backend and a real Plot render. Local dev: `./dev.sh` loads `.env.dev` (gitignored) with `MAP_TILE_URL`/`MAP_TILE_ATTRIBUTION` for `tile.openstreetmap.org`; restart `dev.sh` after changing it. Next: browser QA of zoom-following bins and tiles, commit (one commit per feature), then choropleth.

**Verify:** `cd frontend && npx tsc --noEmit -p tsconfig.json && CI=true npx react-scripts test --watchAll=false`. Map code: `observable-plot-generator/chartTypes/mapChart.ts`, `utils/map*.ts`, `components/Visualization/ChartGrid/viewport/*` (geo axes), `ObservablePlot.tsx` (`__forFrame`).

**Next, in this order** (agreed after Phase 1; replaces "choropleth next" in decision #11):

1. **Binned map** (done, with automatic binning and a width that follows the zoom on single-cell maps).
   - **Grain:** the `map` registry entry no longer forces a grain: raw rows without a measure, grouped with one. Entering or leaving `map` re-runs the query (`bumpsQueryVersion`).
   - **Automatic binning (map only):** when the map's query aggregates and lon/lat are continuous, `buildViewSpec` plans `viewSpec.mapBinning` (`viewPlanner/mapBinning.ts`) and the query groups by two hidden virtual columns (`__map_bin_lon` / `__map_bin_lat`, `FLOOR(x / w) * w`) instead of lon/lat. They are added to that query only (`useQueryBuilder`): not to the field list, the sheet, or other chart types. Lon/lat in labels or tooltips are left out of the grouping.
   - **Width:** `chartTypeParams.map.binWidth`, or when null, from a filtered MIN/MAX query on lon/lat (`useMapAutoBinWidth`, cached per table/fields/filters; measure filters left out): a nice step rounded up, at most 64 bins on the longer side. The main query waits for it without clearing the shown chart; if it fails or finds nothing, the map queries unbinned.
   - **Settings:** `chartTypeParams.map = { binning: 'auto' | 'points', binWidth }` (`MapParametersSection`); either change re-runs the query.
   - **Execution:** queries with the hidden bin columns go to the backend (the local DuckDB raw slice does not hold them).
   - **Drawing:** bins are lower edges and are drawn at their centres (`centreMapBins`), with a "Binned 0.5°" note in the cell. The map uses the bin columns only when the rows have them, so a result from before a points/bins switch still draws. User-made binned virtual columns on X/Y also work (looked up in the context's `virtualColumns`). Binned axes never become facets.
   - Rows with a null or blank coordinate (such as the null bin) are dropped instead of drawn at 0°, 0°.
   - **Width following the zoom** (single-cell maps, automatic width only): each committed pan/zoom gives a width from the view's span by the same rule (`nextMapViewBinning`, `useMapViewBinning`). Finer than the home width, the map re-queries with that width, limited to the view plus a 25% margin on bin edges (`viewSpec.mapBinning.region`, sent as lon/lat filters). Panning or zooming within one width step and inside the region does not re-query; leaving either does, at most once per gesture (on commit). Back at the home width (or after a reset) the whole data is binned again. The re-query runs without a `queryVersion` bump (`mapRegionKey` in `useQueryExecution`), and the old rows keep the old width until it returns (`useResultPairedViewSpec`). Facets keep the home width: their cells pan independently but share one query.
   - Zoomed in, the cell's home view is the queried region's rows until the reset re-query returns.
   - **Open:** zoom-following width for faceted maps; bin count from the cell size; filled cells instead of dots; tooltips showing the bin range; binning a map without a measure once it has more rows than the point budget.
2. **Optional raster tiles** (done). Off unless the server sets `MAP_TILE_URL` (XYZ template with `{z}/{x}/{y}`; `MAP_TILE_ATTRIBUTION`, `MAP_TILE_MAX_ZOOM`; `backend/config.py` `map_tiles_config`, published as `appConfig.mapTiles`). The frontend keeps it in `utils/mapTiles.ts` (set by `AppConfigProvider`, since chart generation is not React). With tiles, `__forFrame` draws one SVG `<image>` per tile (a Plot render-function mark, `tileLayerMark`) under the data instead of the outlines and city names, plus the attribution in the bottom-right corner. Placement is pure map-space arithmetic (`tilesForFrame`: zoom with tiles nearest 256 px, the region fitted into the frame as the projection's domain fit does); checked against a real Plot render to 0 px at tile corners (regional view, whole world in a tall cell, deep zoom). Per sheet, `chartTypeParams.map.basemap = 'tiles' | 'outlines'` (default tiles; the toggle shows only when the server offers tiles; no re-query). Do not point production at `tile.openstreetmap.org` (its usage policy forbids heavy use): a provider or own tile server, with attribution. Tiles tell the host where users look, the reason they are off by default. Not done: retina (2×) tiles, `{s}` subdomains, a tile layer for the facet zoom dialog beyond what `__forFrame` gives it.
3. **Choropleth**, then **backend geo inputs** (§ Phasing, Phase 2).

**Open issues** (known, not fixed):

- **Poles:** points beyond ±85.0511° are dropped without a message (only an all-dropped cell says "No coordinates").
- **World-wide data in a cell of the other shape** shows blank bands at home (the data already spans the world's width or height); the first zoom-in removes them.
- **Stale map views:** map cell viewport keys survive a switch to another chart type, so the zoom-reset button can show with nothing zoomed; after a facet reorder a cell can inherit another cell's view (keys are positional, `map-r{row}-c{col}`).
- **Antimeridian:** data spanning ±180° (e.g. a Pacific facet) fits the long way round; manual QA pending.
- **Real-Plot checks are not in CI:** Jest cannot load Plot's ESM, so tests check the closed-form geometry; its match with Plot was verified ad hoc (esbuild bundle + jsdom). Adding `@observablehq/plot` and the d3 packages to Jest's `transformIgnorePatterns` would allow it.
- **Field setup friction:** `isMapAllowed` needs continuous *dimensions*; check how float lon/lat columns are classified by default and whether measures should be accepted.

---

## Locked decisions

| # | Topic | Decision |
|---|--------|----------|
| 1 | **MVP scope** | **Point map only** (lon/lat rows + encodings). Choropleth, routes, H3/geohash → later. |
| 2 | **Axis UX** | **Generic X/Y shelves**; user selects chart type **`map`**. No dedicated geo-only shelf UI in MVP. |
| 3 | **Lon/lat convention** | **Enforce X = longitude, Y = latitude.** Validation error if types/ranges fail; no auto-swap. |
| 4 | **Basemap** | **Vector outline basemap** (bundled Natural Earth country borders and coasts as lines). **No raster tiles**, no third-party tile API, no API keys in MVP. Later: optional raster tiles from a **tile URL template in backend config/env, off by default** (requires a Mercator projection). |
| 5 | **Facet extent** | **Fit projection domain per facet** to that facet’s points (shared projection *type*, independent *bounds* per cell). |
| 6 | **Non-map chart types** | If axes look like geo (lon/lat continuous pair) but chart type is **not** `map` (e.g. auto → scatter), **show a warning** — do not block rendering. |
| 7 | **Map interaction split** | **Phase 1:** pan/zoom for **navigation only** (explore the viewport; no filter/query side effects). **No bbox brush → filter** until Phase 2. |
| 8 | **Observable Plot** | Stay on **`@observablehq/plot` 0.6.x** (master is on ^0.6.19); no version bump for this feature. Verify at implementation time that `projection` + `Plot.geo` + positioned marks meet MVP needs. |
| 9 | **Map view state** | Pan/zoom lives in the chart area's **`ViewportController`**, like every other chart's viewport: **not persisted**, **not undoable**, reset only by the user (double-click, toolbar). The **home** view is always the padded bounds of the cell's data; the user can zoom out from it to the whole world. There is no saved map setting. |
| 10 | **Gestures** | **Same as every other chart:** drag pans, Alt+wheel (Cmd+wheel on Mac) zooms, double-click resets, WASD on the hovered cell. Each facet cell pans **independently**; independent per-cell views exist for maps only. |
| 11 | **Next steps** | Superseded by § Status and next steps (binned map, then tiles, then choropleth). Originally: **choropleth next** (world countries + admin-1, matched by ISO codes plus common English names). Other geo inputs afterwards, region keys first, then ClickHouse `Point`, WKT/GeoJSON, H3/geohash — **converted in backend SQL per connector**, frontend keeps receiving lon/lat or region keys. |

---

## Mental model

- User puts **one continuous dimension on X (longitude)** and **one on Y (latitude)**.
- **`globalChartType: 'map'`** renders a **grid-level chart** (like `heatmap`): **country/coastline outlines** under **point marks** per row, with existing channels (color, size, shape, label, tooltip, facet background).
- **Faceting**: discrete dimensions on shelves become row/column facets via `planFacets` → `coordinateFacetedGrid`; each facet cell is its own map with its **home view fit to that cell’s data**.
- **Shared encodings across facets**: color and size domains match heatmap/scatter faceting (global domain from full dataset, local filter per cell).
- **Home vs view**: the cell's data bounds define the **home** view. Pan/zoom moves to a **view** per cell, anywhere inside the Mercator world, without changing filters or saved config.

Lat/lng on axes define **where each row is drawn**. Choropleth (region polygons filled by measure) and user-supplied region keys are **phase 2+**; MVP outlines are **context only** (fixed geometry, not driven by data).

---

## Architecture fit

| Area | Approach |
|------|----------|
| Chart type | Add `'map'` to `UserChartType`; register in `CHART_TYPE_REGISTRY` with `isGridChart: true`; no forced grain (raw rows without a measure, grouped per bin with one). |
| Generator | New `mapChart.ts` (or similar), dispatched from `observablePlotGenerator` like `heatmapChart.ts`. |
| Cell grid | **Bypass** N×M `cellCharts` when `map` is active; consume exactly one X + one Y continuous field. |
| `isAllowed` | Exactly one continuous dimension on X and one on Y; both numeric float/integer; no measure on both axes (measures on size shelf OK). Extra discrete dims → facets, not third spatial axis. |
| Query | `rawRows` grain; same hybrid local/backend path as scatter; scatter point budgets apply. |
| CRS | **WGS84** assumed; no reprojection in MVP. |
| Overlays | Disable regression / MA overlays for `map`. |
| Basemap | **`Plot.geo`** (or equivalent) with bundled **TopoJSON/GeoJSON**; same `projection` as data points. |
| Pan/zoom | **Client-side** — master's viewport system (`ViewportController`, `useViewportGestures`, CSS preview); the cell narrows its projection `domain` and re-renders; **no cache invalidation**. The only refetch: a binned single-cell map zoomed past a bin-width step (§ Status and next steps). |

**Why grid-level:** Two continuous dims today auto-resolve to **scatter** per cell. Map is projection + outline layer + per-facet bounds—not a scatter variant.

**Why vector outlines (not tiles):** Single stack inside Observable Plot—no MapLibre/tile URL, no signup, no CSP/proxy for tile keys, simpler deploy. Tradeoff: no street-level detail; land/coast context only unless we add richer geometry later.

---

## Coordinate contract (MVP)

- **X column** → longitude ∈ [-180, 180]
- **Y column** → latitude ∈ [-90, 90]
- Null/non-finite rows: drop at render (and optionally count for UI message)
- Invalid range: mark field invalid or show chart-level message (match existing empty-state patterns)
- DMS, geohash, H3, ClickHouse `Point`, WKT: **out of scope** unless pre-split into two numeric columns (virtual columns allowed)
- **No auto-detect** from column names for axis assignment—only explicit X/Y placement

---

## Vector outline basemap (MVP)

Requirements:

- **Bundled** simplified world map (countries and/or land mask)—e.g. Natural Earth–style topology, shipped as TopoJSON/GeoJSON in `frontend`.
- Rendered with Observable Plot **`projection`** + **`Plot.geo`** beneath **`Plot.dot`** (points on top).
- **Attribution** in UI or chart footer (dataset license, e.g. Natural Earth — match chosen asset).
- **No third-party fetch**: the assets ship with the app, but as **lazy chunks** loaded on the first map render (110m ~39 KB gzipped, 50m ~236 KB, cities ~17 KB). The map draws its points first and redraws once the outlines and city names have arrived (`__redrawWhen`, below); 50m views show 110m until 50m has loaded.
- Outline style: stroke only (no fill), neutral color (e.g. light gray), low opacity so points read clearly.

**Projection:** **Mercator** (`type: 'mercator'`), chosen over equal-earth because it is what raster tiles need and what regional views look like, and because its fit has a closed form (see § Map navigation). Latitude stops at ±85.0511° (`MAP_MAX_LATITUDE`), where the Mercator world is a square; points beyond it are not drawn. User-selectable projection → phase 2 (equal-earth would need the approximate axis math back). The map **fills its cell**: the view is widened to the cell's aspect ratio (`fitViewToFrame`), so a cell never has blank bands except beyond the world's edge; outline geometry clips to the frame as Plot handles.

**Domain fit note:** `projection.domain` is the **`MultiPoint` of the four bbox corners** (not a `Polygon` ring, whose `geoPath().bounds` spans the full frame) of the view widened to the frame. Plot fits like d3's `fitExtent`, and map cells set `margin: 0`, so the frame shows exactly that region. A region wider than the world on one axis is cut to the world for the domain; Plot then centres it, which matches `fitViewToFrame` centring that axis on the world.

**Performance:** every pan/zoom commit redraws the basemap, so `utils/mapBasemap.ts` keeps it cheap (a Plot render of the basemap went from 32–49 ms to 1.5–3 ms in a Node benchmark):

- Borders and coasts are drawn as **lines** (`topojson.mesh`), not country polygons: no ring closed along the frame edge, and shared borders are drawn once.
- Lines are cut into 48-point chunks with bounding boxes, and only chunks that reach the lon/lat region the **frame** shows are passed to `Plot.geo`. That region depends on the plot size, so the basemap and city names are built at render (`__forFrame`, below).
- Views wider than 90° use `countries-110m` (about 6 ms for the world, against 43 ms for 50m); narrower views use `countries-50m` (about 740 KB). The 10m file is about 3.5 MB and still has no roads.
- `basemapPending(view)` / `citiesPending()` give the load a view still waits for; `__forFrame` returns them as `__redrawWhen`, and `ObservablePlot` draws again once it resolves (not for a superseded draw).
- Segments running along ±180° (the topology's antimeridian cut, e.g. through Chukotka and Fiji) are cut out before chunking.

Outlines say nothing below roughly country scale: a view inside one country has no border to stroke.

**City names:** bundled Natural Earth 1:50m populated places (`frontend/src/utils/cities-50m.json`, scientific stations removed). `citiesInView` keeps places whose `minZoom` fits the current lon/lat span (with a bias so a world view still shows the largest cities) and caps the count. Labels are drawn under the data dots and ignore pointer events.

**Edge cases:** single point (padding on fit), antimeridian-spanning sets (fit policy TBD), empty facet → message cell.

---

## Faceting

- Reuse `coordinateFacetedGrid` + `FacetCellContext`
- **Per facet:** filter rows → compute lon/lat bounds → set projection `domain` for that cell; draw same outline dataset under facet’s projection
- **Pan/zoom:** each facet cell has an **independent** view (viewport keys `${column}@${plotId}`)
- **Across facets:** shared color/size scales from full `queryResult.rows` (same as heatmap)
- Facet labels: existing `facetLabelUtils`
- **Facet zoom dialog** (`FacetZoomDialog`): shows the cell's current view; no gestures inside the dialog (same as other charts)

---

## Geo scatter warning (decision 6)

When **all** of:

- `globalChartType` is null or a non-map type, and
- resolved pair is continuous × continuous on X/Y, and
- fields pass a light **geo heuristic** (e.g. column name contains `lon`/`lng`/`long`/`latitude`/`lat`),

show non-blocking banner: *“Longitude/latitude on both axes; Cartesian scatter may be misleading—try Map chart type.”*

Heuristic details can be minimal in MVP; warning must not fire on every continuous×continuous pair.

---

## Interactions

### Phase 1 (MVP)

| Feature | Phase 1 |
|---------|---------|
| Tooltip, legend, color/size/shape | Yes |
| Facet background | Yes |
| Map pan/zoom | **Yes** — navigation only, transient per cell; zoom out reaches the whole world |
| Brush / zoom → filter | **No** |
| Cross-filter click | **No** (unless already free via tooltips) |
| Data labels | Same sampling rules as scatter; may defer if cluttered |

### Phase 2+ (does not conflict with Phase 1 nav)

| Feature | Phase | Notes |
|---------|-------|-------|
| Map brush → bbox **filter** | 2 | Separate interaction mode from nav pan/zoom; writes a `Filter`, not view state |
| Projection picker | 2 | Changes projection *type*; nav zoom still applies on top |
| Choropleth / raster tiles | 2 | Same projection stack; more marks/layers |
| Zoom-aware re-fetch / clustering | 2 | Binned maps re-fetch finer bins for the view (done, single-cell maps); clustering open |

**Critical product line:** navigation zoom changes **what you see**; filter brush (Phase 2) changes **which rows are in the dataset**. Phase 1 must never dispatch filter actions from pan/zoom.

---

## Map navigation — Phase 1 (implemented)

### Gestures

Master's viewport gestures, unchanged (`useViewportGestures`, `useViewportKeyboard`):

| Input | Action |
|-------|--------|
| **Drag** (primary button) | Pan |
| **Alt + wheel** (Cmd + wheel on Mac) | Zoom toward the pointer |
| **Double-click** | Reset the cell to its home view |
| **WASD** (cell hovered) | Pan / zoom the hovered cell |
| Plain wheel | Scrolls the grid, as elsewhere |

The toolbar's zoom reset clears every cell. Brush is disabled for `map`, so no bbox selection.

### Home view

The padded lon/lat bounds of that cell’s rows (`computeGeoBounds`), clamped to ±`MAP_MAX_LATITUDE`. Double-click restores it. Removing the lon/lat field drops its views (stale-key filter in `useViewportController`).

### Limits

The axis `bounds` are the whole world (map space [-180, 180]²); the minimum span is a millionth of it. Map axes are **aspect-locked** (`lockAspect` on `CellViewportAxis`): both zoom by one factor (`lockedZoomFactor`), so the stored view keeps the frame's aspect ratio. Zooming out **stops when the world fills the cell's width or height**, like a web map: no blank bands, and in a wide cell the polar regions are reached by panning. `zoomLocked` / `panLocked` never return `null` (which would reset the axis to its natural range, the home view); double-click, `R` and the toolbar reset still clear to home.

The home view is the axis's natural range, `geo.home(width, height)`: the data fit widened to the frame. Only data that already spans the world's width (or height) in a cell of the other shape shows blank bands, at home; the first zoom-in removes them.

### Map space

Viewport ranges are in **map space**: x is longitude, y is the Mercator y of the latitude, `latitudeToMapY(lat)`, both in degrees (`utils/mapUtils.ts`). In it the pixel math of pan and zoom is linear and exact on both axes (a latitude range would not be, since Mercator is not linear in latitude). The `lat@plotId` viewport entries therefore hold map-space y, and `mapChart` converts back to latitude for the projection domain.

### How it fits the viewport system

```mermaid
flowchart LR
  mapGen["mapChart: geo viewport axes, keys lon@plotId / lat@plotId"] --> apply["applyChartViewport: bounds + natural only"]
  gestures["useViewportGestures: drag, Alt-wheel, dblclick, WASD"] --> ctrl["ViewportController: per-key ranges"]
  ctrl -->|committed| mapGen
  ctrl -->|live| preview["useViewportPreview: CSS transform"]
  gestures -->|"axisFrame"| frame["map fills the svg: x 0..width, y height..0"]
```

- **Viewport axes:** `buildMapOptions` declares x (lon) and y (Mercator y of lat) with `geo` set, under per-cell keys `cellViewportKey(column, plotId)` (`'longitude@map-r0-c1'`). The extent is the whole world. `geo.drawn(w, h)` and `geo.home(w, h)` give the range a frame of that size shows for the drawn view and the home view. Per-cell keys make facets independent without changing the controller, and `resolveCellViewportAxes` / `lockedViewportAxes` ignore `independentDomains` for geo axes.
- **Projection domain:** the cell reads its own viewport entries for its view. The frame-dependent options (projection domain, basemap, city names) come from `__forFrame(width, height)` on the plot options, which `ObservablePlot` merges in once it knows the plot size. `applyChartViewport` (now also run for grid-level chart types) only fills in `bounds` for geo axes and never writes an x/y scale domain.
- **Pixel ↔ coordinate:** projected plots have no x/y scale. The map fills its frame and Mercator is linear in map space, so `axisFrame` maps x onto 0..width and y onto height..0, and `geo.drawn` gives the preview the range the SVG shows. This matches a real Plot render to the pixel (checked for wide and tall cells, zoomed, whole-world, and frames wider than the world). No `d3-geo` is involved, which also keeps the viewport modules loadable in Jest.
- **Cell sizing:** map cells size like any other cell; the view adapts to the cell.
- **No axis gutters:** map cells set `__hideExternalAxes`.

---

## State model

### Persisted

`chartTypeParams.map = { binning: 'auto' | 'points', binWidth: number | null, basemap: 'tiles' | 'outlines' }` (binning of maps with a measure, null width = automatic; basemap: tiles when the server offers them). It could later hold `projection`, `outlineOpacity` or `fitPadding`. Sheets saved with the earlier `map.extentMode` load with the defaults; the key is ignored.

### Transient (not in `chartTypeParams`, not in sheet export, not undoable)

The chart area's `ViewportController` (`ChartGrid/viewport/viewportController.ts`) holds one range per viewport key; map cells use `lon@plotId` / `lat@plotId`. It lives outside React context and is never persisted.

---

## `chartTypeParams` vs view state (summary)

| Setting | Stored where | Affects query? |
|---------|--------------|----------------|
| Pan/zoom view | `ViewportController` (transient, per cell key) | No |
| Phase 2 bbox brush filter | `Filter` / filter tier | Yes |

---

## Phasing

### Phase 1 — MVP

**Shipped:**

- Point map, WGS84, X=lon Y=lat, bundled vector outlines (`world-atlas` + `Plot.geo`)
- Per-facet home view fit to the data; zoom out to the whole world
- Channels + faceting + query `rawRows` + scatter budgets
- Registry + `isAllowed` + geo scatter warning
- Brush disabled for `map` chart type
- **Navigation pan/zoom** on master's viewport system, independent per facet (§ Map navigation)

**Remaining (Phase 1):** manual QA (antimeridian facets, § Navigation pan/zoom — tests and manual QA); see § Status and next steps, open issues.

### Phase 2 (one plan each, in this order; details in § Status and next steps)

1. **Binned map:** grouped query on binned lon/lat with a measure, drawn at bin centres; automatic for maps with a measure (done, see § Status and next steps).
2. **Optional raster tiles:** tile URL template in backend config/env, off by default (done, see § Status and next steps).
3. **Choropleth:** world countries and admin-1 regions filled by a measure; region values matched by ISO codes plus common English names.
4. **Backend geo inputs:** region keys first, then ClickHouse `Point`, WKT/GeoJSON, H3/geohash, converted to lon/lat or region keys in backend SQL per connector.

Not yet scheduled:

- **Map brush → bbox filter** (distinct from nav pan/zoom; toolbar toggle or modifier gesture)
- Projection picker

### Phase 3

- Clustering, routes, non-WGS84 (binning moved to Phase 2)
- Optional zoom-aware backend detail (re-aggregate or fetch when view bounds cross threshold)

---

## Navigation pan/zoom — tests and manual QA

The first design (reducer view state `mapViewByPlotId`, `SET_MAP_VIEW_BOUNDS` / `RESET_MAP_VIEW`, own bbox math, d3-zoom in the renderer) was **replaced** by the viewport integration in § Map navigation and not ported from the `geodata` branch.

**Automated:**

- `chartViewport.test.ts` — geo axes get bounds/natural but no scale domain; cell key helpers
- `mapChart.test.ts` — per-cell keys, viewport narrows the domain, other cells' entries ignored, home aspect ratio kept
- `useViewportPreview.test.ts` — a geo axis without a scale spans the whole frame
- `useViewportGestures.test.tsx` — geo axes ignore `independentDomains`; drag pans the cell keys; Alt+wheel zooms both axes together and stops when one reaches the world
- `useViewportController.test.ts` — cell keys survive the stale filter
- `mapProjectionFit.test.ts` — `fitViewToFrame`, and culling never drops a vertex inside the frame
- `viewportMath.test.ts` — aspect-locked zoom and pan (`lockedZoomFactor`, `zoomLocked`, `panLocked`)
- `ObservablePlot.test.tsx` — `__forFrame` is merged at the drawn size
- `mapBasemap.test.ts` — detail level by span, no antimeridian seam segments, nothing drawn before loading and 110m while 50m loads
- `mapCities.test.ts`, `mapChart.test.ts` — no labels / outlines before loading, `__redrawWhen` until loaded
- `ObservablePlot.test.tsx` — redraws once `__redrawWhen` resolves, not after unmount

**Manual checklist:**

- GB-only data: home = region; Alt+wheel zooms toward the pointer; drag pans; double-click restores home
- Map fills wide and tall cells without blank bands; zoom out from a regional home stops when the world fills the cell, without jumps; double-click restores the region
- 2×2 facet grid: drag, Alt+wheel and double-click act on one cell only; WASD moves the hovered cell
- CSS preview during a drag looks acceptable (it is a linear stretch; the commit redraws exactly)
- Tooltips still work after pan/zoom
- The toolbar zoom reset clears the views
- Saved sheet reload does not restore pan/zoom

---

## Testing (MVP overall)

- Golden: `isAllowed`, view grain, query fields for map type
- Render: cities fixture, empty facet, single point, 2×2 facets
- Warning: lon/lat + scatter does not block; map type clears warning
- Nav: see § Navigation pan/zoom — tests and manual QA
- Manual: outlines visible at world/regional zoom, facet fit with disparate regions, bundle size acceptable

---

## Resolved spikes

| Spike | Status |
|-------|--------|
| Plot 0.6.17 — `projection` + `Plot.geo` + `Plot.dot` | **Done** |
| Topology asset — `world-atlas` countries-110m + countries-50m | **Done** |
| Pan/zoom without filter | **Done** — master's viewport system, per-cell geo axes (§ Map navigation) |
| Plot projection fit vs d3 `fitExtent` | **Done** — same math (`createProjection` in Plot 0.6.17); map cells render without margins/insets |
| Antimeridian facet fit | **Open** — manual QA |
| Mercator instead of equal-earth | **Done** — closed-form, frame-filling fit (§ Map navigation) |
| Basemap redraw cost | **Done** — linework, culling, 110m/50m by span (§ Vector outline basemap) |
| Binned map | **Done** — grain follows the fields; binned fields accepted and drawn at bin centres (§ Status and next steps) |

---

## Reference

Prior discussion captured exploratory options (including raster tiles); **decision #4 is vector outlines**, with configurable tiles as a later option. Navigation pan/zoom is **in Phase 1** (implemented); the binned map is next (§ Status and next steps). This file is the source of truth.
