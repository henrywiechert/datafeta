# Geo chart — design starting point

Locked product and technical decisions for the **point map** chart type. Implementation follows this doc; choropleth and map-driven filtering are explicitly out of MVP.

---

## Locked decisions

| # | Topic | Decision |
|---|--------|----------|
| 1 | **MVP scope** | **Point map only** (lon/lat rows + encodings). Choropleth, routes, H3/geohash → later. |
| 2 | **Axis UX** | **Generic X/Y shelves**; user selects chart type **`map`**. No dedicated geo-only shelf UI in MVP. |
| 3 | **Lon/lat convention** | **Enforce X = longitude, Y = latitude.** Validation error if types/ranges fail; no auto-swap. |
| 4 | **Basemap** | **Vector outline basemap** (bundled world/country polygons). **No raster tiles**, no third-party tile API, no API keys in MVP. Later: optional raster tiles from a **tile URL template in backend config/env, off by default** (requires a Mercator projection). |
| 5 | **Facet extent** | **Fit projection domain per facet** to that facet’s points (shared projection *type*, independent *bounds* per cell). |
| 6 | **Non-map chart types** | If axes look like geo (lon/lat continuous pair) but chart type is **not** `map` (e.g. auto → scatter), **show a warning** — do not block rendering. |
| 7 | **Map interaction split** | **Phase 1:** pan/zoom for **navigation only** (explore the viewport; no filter/query side effects). **No bbox brush → filter** until Phase 2. |
| 8 | **Observable Plot** | Stay on **`@observablehq/plot` ^0.6.17**; no version bump for this feature. Verify at implementation time that `projection` + `Plot.geo` + positioned marks meet MVP needs. |
| 9 | **Map view state** | Pan/zoom lives in the chart area's **`ViewportController`**, like every other chart's viewport: **not persisted**, **not undoable**, reset only by the user (double-click, toolbar). The **home** view is always the padded bounds of the cell's data; the user can zoom out from it to the whole world. There is no saved map setting. |
| 10 | **Gestures** | **Same as every other chart:** drag pans, Alt+wheel (Cmd+wheel on Mac) zooms, double-click resets, WASD on the hovered cell. Each facet cell pans **independently**; independent per-cell views exist for maps only. |
| 11 | **Next steps** | **Choropleth next** (world countries + admin-1, matched by ISO codes plus common English names). Other geo inputs afterwards, region keys first, then ClickHouse `Point`, WKT/GeoJSON, H3/geohash — **converted in backend SQL per connector**, frontend keeps receiving lon/lat or region keys. |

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
| Chart type | Add `'map'` to `UserChartType`; register in `CHART_TYPE_REGISTRY` with `isGridChart: true`, `grain: 'rawRows'`, `bumpsQueryVersion` as needed. |
| Generator | New `mapChart.ts` (or similar), dispatched from `observablePlotGenerator` like `heatmapChart.ts`. |
| Cell grid | **Bypass** N×M `cellCharts` when `map` is active; consume exactly one X + one Y continuous field. |
| `isAllowed` | Exactly one continuous dimension on X and one on Y; both numeric float/integer; no measure on both axes (measures on size shelf OK). Extra discrete dims → facets, not third spatial axis. |
| Query | `rawRows` grain; same hybrid local/backend path as scatter; scatter point budgets apply. |
| CRS | **WGS84** assumed; no reprojection in MVP. |
| Overlays | Disable regression / MA overlays for `map`. |
| Basemap | **`Plot.geo`** (or equivalent) with bundled **TopoJSON/GeoJSON**; same `projection` as data points. |
| Pan/zoom | **Client-side only** — master's viewport system (`ViewportController`, `useViewportGestures`, CSS preview); the cell narrows its projection `domain` and re-renders; **no query refetch**, **no cache invalidation**. |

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
- **No runtime fetch** of basemap per session in MVP (avoid CDN dependency and flash); optional lazy load later.
- Outline style: stroke only (no fill), neutral color (e.g. light gray), low opacity so points read clearly.

**Projection:** **Mercator** (`type: 'mercator'`), chosen over equal-earth because it is what raster tiles need and what regional views look like, and because its fit has a closed form (see § Map navigation). Latitude stops at ±85.0511° (`MAP_MAX_LATITUDE`), where the Mercator world is a square; points beyond it are not drawn. User-selectable projection → phase 2 (equal-earth would need the approximate axis math back). Per-facet **domain fit** to the cell's view; outline geometry clips to the visible projection as Plot handles.

**Domain fit note:** `projection.domain` is the **`MultiPoint` of the view's four bbox corners** (not a `Polygon` ring, whose `geoPath().bounds` spans the full frame). On Mercator the frame then shows exactly the bbox, letterboxed to the frame's aspect ratio. Plot fits like d3's `fitExtent`, and map cells set `margin: 0`, so the fit has no gap.

**Performance:** every pan/zoom commit redraws the basemap, so `utils/mapBasemap.ts` keeps it cheap (a Plot render of the basemap went from 32–49 ms to 1.5–3 ms in a Node benchmark):

- Borders and coasts are drawn as **lines** (`topojson.mesh`), not country polygons: no ring closed along the frame edge, and shared borders are drawn once.
- Lines are cut into 48-point chunks with bounding boxes, and only chunks that reach the **visible lon/lat region** are passed to `Plot.geo`. `visibleGeoBounds` (`mapProjectionFit.ts`) is the lon/lat region of the plot frame, including what letterboxing adds beyond the view.
- Views wider than 90° use `countries-110m` (about 6 ms for the world, against 43 ms for 50m); narrower views use `countries-50m` (about 740 KB). The 10m file is about 3.5 MB and still has no roads.
- Chunks lying entirely on ±180° (the topology's antimeridian cut) are dropped.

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
| Zoom-aware re-fetch / clustering | 3 | May *listen* to view bounds; optional backend detail — not required for Phase 1 nav |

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

Master's `viewportMath`: the view stays inside the axis `bounds`, which for maps is the whole world (map space [-180, 180]², so zooming out can go past the data), and the minimum span is a millionth of the bounds. The home view is the axis's `natural` range (`geo.home`).

### Map space

Viewport ranges are in **map space**: x is longitude, y is the Mercator y of the latitude, `latitudeToMapY(lat)`, both in degrees (`utils/mapUtils.ts`). In it the pixel math of pan and zoom is linear and exact on both axes (a latitude range would not be, since Mercator is not linear in latitude). The `lat@plotId` viewport entries therefore hold map-space y, and `mapChart` converts back to latitude for the projection domain.

### How it fits the viewport system

```mermaid
flowchart LR
  mapGen["mapChart: geo viewport axes, keys lon@plotId / lat@plotId"] --> apply["applyChartViewport: bounds + natural only"]
  gestures["useViewportGestures: drag, Alt-wheel, dblclick, WASD"] --> ctrl["ViewportController: per-key ranges"]
  ctrl -->|committed| mapGen
  ctrl -->|live| preview["useViewportPreview: CSS transform"]
  gestures -->|"axisFrame"| frame["geo.svgRange from the cell's fitted projection"]
```

- **Viewport axes:** `buildMapOptions` declares x (lon) and y (Mercator y of lat) with `geo` set, under per-cell keys `cellViewportKey(column, plotId)` (`'longitude@map-r0-c1'`). The extent is the whole world; `geo.home` is the home view. Per-cell keys make facets independent without changing the controller, and `resolveCellViewportAxes` / `lockedViewportAxes` ignore `independentDomains` for geo axes.
- **Projection domain:** the cell reads its own viewport entries and sets `projection.domain` to the clamped view (`boundsToProjectionDomain`). `applyChartViewport` (now also run for grid-level chart types) only fills in `bounds`/`natural` for geo axes and never writes an x/y scale domain.
- **Pixel ↔ coordinate:** projected plots have no x/y scale, so the axis declaration carries `geo.svgRange(width, height)`, the closed-form Mercator fit (`projectedViewAxisRange`): scale = min(width÷Δx, height÷Δy) in map space, the view centred. It matches a real Plot render to the pixel (checked for home, zoomed, off-aspect and whole-world views). `geo.rendered` gives the preview the view the SVG was drawn with. No `d3-geo` is involved, which also keeps the viewport modules loadable in Jest.
- **Cell sizing:** `__mapAspectRatio` stays the home view's ratio while zoomed; Plot fits the view inside, so the grid doesn't resize on every commit.
- **No axis gutters:** map cells set `__hideExternalAxes`.

---

## State model

### Persisted

Nothing yet: the map has no `chartTypeParams` entry. A future `chartTypeParams.map` could hold `projection`, `outlineOpacity` or `fitPadding`. Sheets saved with the earlier `map.extentMode` load unchanged; the key is ignored.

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

**Remaining (Phase 1):**

- Manual QA on antimeridian facets (if needed)

### Phase 2 (one plan each, in this order)

1. **Choropleth:** world countries and admin-1 regions filled by a measure; region values matched by ISO codes plus common English names.
2. **Backend geo inputs:** region keys first, then ClickHouse `Point`, WKT/GeoJSON, H3/geohash, converted to lon/lat or region keys in backend SQL per connector.
3. **Optional raster tiles:** tile URL template in backend config/env, off by default; needs a Mercator projection.

Not yet scheduled:

- **Map brush → bbox filter** (distinct from nav pan/zoom; toolbar toggle or modifier gesture)
- Projection picker

### Phase 3

- Clustering, density on map, routes, non-WGS84
- Optional zoom-aware backend detail (re-aggregate or fetch when view bounds cross threshold)

---

## Navigation pan/zoom — tests and manual QA

The first design (reducer view state `mapViewByPlotId`, `SET_MAP_VIEW_BOUNDS` / `RESET_MAP_VIEW`, own bbox math, d3-zoom in the renderer) was **replaced** by the viewport integration in § Map navigation and not ported from the `geodata` branch.

**Automated:**

- `chartViewport.test.ts` — geo axes get bounds/natural but no scale domain; cell key helpers
- `mapChart.test.ts` — per-cell keys, viewport narrows the domain, other cells' entries ignored, home aspect ratio kept
- `useViewportPreview.test.ts` — `axisFrame` falls back to `geo.svgRange`
- `useViewportGestures.test.tsx` — geo axes ignore `independentDomains`; drag pans the cell keys
- `useViewportController.test.ts` — cell keys survive the stale filter; extent change clears them
- `mapProjectionFit.test.ts` — `projectedViewAxisRange`

**Manual checklist:**

- GB-only data: home = region; Alt+wheel zooms toward the pointer; drag pans; double-click restores home
- `world` mode: home = full globe; can zoom into a region; reset restores the globe; first zoom step doesn't jump
- 2×2 facet grid: drag, Alt+wheel and double-click act on one cell only; WASD moves the hovered cell
- CSS preview during a drag looks acceptable (it is a linear stretch; the commit redraws exactly)
- Tooltips still work after pan/zoom
- Extent toggle resets the views; the toolbar zoom reset clears them
- Saved sheet reload does not restore pan/zoom

---

## Testing (MVP overall)

- Golden: `isAllowed`, view grain, query fields for map type
- Render: cities fixture, empty facet, single point, 2×2 facets
- Warning: lon/lat + scatter does not block; map type clears warning
- Extent: `data` vs `world` domain and aspect ratio
- Nav: see § Navigation pan/zoom — tests and manual QA
- Manual: outlines visible at world/regional zoom, facet fit with disparate regions, bundle size acceptable

---

## Resolved spikes

| Spike | Status |
|-------|--------|
| Plot 0.6.17 — `projection` + `Plot.geo` + `Plot.dot` | **Done** |
| Topology asset — `world-atlas` countries-50m | **Done** |
| Pan/zoom without filter | **Done** — master's viewport system, per-cell geo axes (§ Map navigation) |
| Plot projection fit vs d3 `fitExtent` | **Done** — same math (`createProjection` in Plot 0.6.17); map cells render without margins/insets |
| Antimeridian facet fit | **Open** — manual QA |

---

## Reference

Prior discussion captured exploratory options (including raster tiles); **decision #4 is vector outlines**, with configurable tiles as a later option. Navigation pan/zoom is **in Phase 1** (implemented); choropleth is next. This file is the source of truth.
