# Geo chart — design starting point

Locked product and technical decisions for the **map** chart type. Phase 1 (point map) and Phase 2 steps 1–3 (binned map, raster tiles, choropleth) are implemented. Map-driven filtering is still out of scope.

---

## Status and next steps (handoff)

**Current state (Dec 20, 2026) — read this first:**

- **Branch:** `geodata-v2` is merged into `master` (0a1cc654); work continues on `master`. The user commits; never use `git stash` here (old stashes are kept).
- **Committed:** choropleth (browser-tested by the user: "generally works"), its fixes 2b4c0646 (first-draw home view) and 33465626 (resize squeeze; both still to be confirmed in the browser), own shapes steps 1–3 (0f92e982), facet zoom note and per-cell pan/zoom (7e0e47a4, 6a55d284), map cell limit (808b7145).
- **Committed (Dec 20):** the **Regions shelf** (98d26e5b; § Choropleth → User setup).
- **Committed (Dec 20):** **points on regions** (835d4720; § Points on regions → As built), browser-checked by the user.
- **Uncommitted (working tree, Dec 20):** **Fill by** for points on regions (§ Points on regions → Colours): tsc, eslint and the full frontend suite green; browser-checked by the user ("it works"). Lighter one-colour fills over tiles added after that.
- **Open decision:** a compact "Match as" dropdown instead of the four region-level toggles (§ Choropleth → Region level control). Not answered yet.
- **Uncommitted (working tree, Dec 20):** **own shapes step 4, saving** (§ Own shapes → Plan of work): tsc, eslint, full frontend suite green; not yet checked in the browser.
- **Next, in this order:** (1) commit of Fill by and of the saving step (the user commits), after a browser check of saving; (2) own shapes step 5, user docs (choropleth, own shapes, Regions and Fill by); (3) backend geo inputs (§ Phasing). Hierarchies (country + state) only when needed (§ Hierarchies).

**Where the work was:** branch `geodata-v2`, rebased onto `master` (Dec 2026). Phase 1 is implemented: point map on Mercator, frame-filling cells, aspect-locked pan/zoom, culled 110m/50m linework (§ Vector outline basemap, § Map navigation).

**State (Dec 13, 2026):** everything below is committed on `geodata-v2` and checked in the browser: binned map with zoom-following width (77b738e5), raster tiles (f467827c), points map limited to its view (d697ec5f), stale map views (e74107ac).

**State (Dec 14, 2026):** the choropleth (§ Choropleth) is implemented, unit-tested and committed (980c4c67), **not yet checked in the browser**. Local dev: `./dev.sh` loads `.env.dev` (gitignored) with `MAP_TILE_URL`/`MAP_TILE_ATTRIBUTION` for `tile.openstreetmap.org`; restart `dev.sh` after changing it. Next: browser QA of the choropleth, then backend geo inputs.

**Verify:** `cd frontend && npx tsc --noEmit -p tsconfig.json && CI=true npx react-scripts test --watchAll=false`. Map code: `observable-plot-generator/chartTypes/mapChart.ts` (dispatch, points cell), `mapFrame.ts` (shared frame: projection, basemap/tiles, notes), `mapChoropleth.ts`, `utils/map*.ts`, `utils/geo/` (generated region data), `components/Visualization/ChartGrid/viewport/*` (geo axes), `ObservablePlot.tsx` (`__forFrame`).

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
   - **Open:** zoom-following width for faceted maps; bin count from the cell size; filled cells instead of dots; tooltips showing the bin range; binning a map without a measure once it has more rows than the point budget (partly answered by the points region below).
   - **Points map limited to its view** (d697ec5f; single-cell maps): an unbinned map gets `viewSpec.mapPoints` (its lon/lat). Zoomed in, it uses the same region rule as the binned map (`useMapViewBinning` with a world-sized home width, `MAP_POINTS_HOME_WIDTH`), so the query is limited to the view plus a margin and the point budget is spent on what is visible; zooming in shows more points. Region queries go to the backend (`mapRegionActive` in `useQueryExecutor`): the local raw-slice cache holds one sample of the whole data, so filtering it locally would add nothing. Fully zoomed out or after a reset, the whole data is queried.
   - **Empty view:** a region query that returns no rows still draws the map of that view with a "No data in this view" note (`MAP_EMPTY_VIEW_NOTE`), so it can be panned and zoomed out of; the generator's "No data available." check lets a map with a region through.
   - **Sampling:** label-only fields no longer decide which rows are sampled (`findStratifyField` skips dimensions that are in `label_fields` and not on an axis). Tooltip fields still can: the query description does not list them.
   - **Render stability:** `useMapAutoBinWidth` returns the same object until its status or width changes; a new object per render rebuilt the view spec and query every render, which re-rendered a zoomed map without end.
2. **Optional raster tiles** (done). Off unless the server sets `MAP_TILE_URL` (XYZ template with `{z}/{x}/{y}`; `MAP_TILE_ATTRIBUTION`, `MAP_TILE_MAX_ZOOM`; `backend/config.py` `map_tiles_config`, published as `appConfig.mapTiles`). The frontend keeps it in `utils/mapTiles.ts` (set by `AppConfigProvider`, since chart generation is not React). With tiles, `__forFrame` draws one SVG `<image>` per tile (a Plot render-function mark, `tileLayerMark`) under the data instead of the outlines and city names, plus the attribution in the bottom-right corner. Placement is pure map-space arithmetic (`tilesForFrame`: zoom with tiles nearest 256 px, the region fitted into the frame as the projection's domain fit does); checked against a real Plot render to 0 px at tile corners (regional view, whole world in a tall cell, deep zoom). Per sheet, `chartTypeParams.map.basemap = 'tiles' | 'outlines'` (default tiles; the toggle shows only when the server offers tiles; no re-query). Do not point production at `tile.openstreetmap.org` (its usage policy forbids heavy use): a provider or own tile server, with attribution. Tiles tell the host where users look, the reason they are off by default. Not done: retina (2×) tiles, `{s}` subdomains, a tile layer for the facet zoom dialog beyond what `__forFrame` gives it.
3. **Choropleth** (done, browser-tested; § Choropleth), Regions shelf (committed), points on regions (uncommitted), **own shapes** (steps 1–3 of 5 done, § Own shapes (GeoJSON)) and **backend geo inputs** (§ Phasing, Phase 2). Current order: § Status and next steps → Current state.

**Open issues** (known, not fixed):

- **Poles:** points beyond ±85.0511° are dropped without a message (only an all-dropped cell says "No coordinates").
- **World-wide data in a cell of the other shape** shows blank bands at home (the data already spans the world's width or height); the first zoom-in removes them.
- **Stale map views** (fixed in e74107ac): only maps use per-cell viewport keys, so `useViewportController` drops cell keys when the chart is not a map and plain keys when it is; facet map cells are named by their facet fields and values (`formatMapPlotId`), not their grid position. Left: a facet cell whose value a filter removes keeps its view in the controller (the reset button can show for it) until reset.
- **Zoom does not refine faceted maps:** facet cells share one query, so a zoomed cell keeps the home view's sampling or bin width (`useMapViewBinning` is off when faceted). A zoomed cell says so in its corner note (`MAP_FACET_ZOOM_NOTE`). Considered and left for later: an extra detail query per zoomed cell (limited to its region and facet value; needs per-cell data in the chart generator), the union of the cells' regions, or linked views.
- **Many facet cells:** a map asks for confirmation above 50 cells in total (rows × columns; `MAP_CELL_LIMIT` in `renderCostValidation.ts`, dialog "Many Maps"), because each cell draws its own basemap or tiles. Other chart types keep the limit of 500 per direction. The dialog is the existing `FacetLimitDialog`; accepting it holds until the cell count grows again.
- **Antimeridian:** data spanning ±180° (e.g. a Pacific facet) fits the long way round; manual QA pending.
- **Real-Plot checks are not in CI:** Jest cannot load Plot's ESM, so tests check the closed-form geometry; its match with Plot was verified ad hoc (esbuild bundle + jsdom). Adding `@observablehq/plot` and the d3 packages to Jest's `transformIgnorePatterns` would allow it.
- **Field setup friction:** `isMapAllowed` needs continuous *dimensions*; check how float lon/lat columns are classified by default and whether measures should be accepted.

---

## Choropleth (Phase 2.3)

**Status:** implemented (Dec 14, 2026) as designed below; § Implementation notes and § As built record what the code does where it is more specific than the design. Browser-tested by the user (Dec 20). The region field moved to its own Regions shelf on Dec 20 (§ User setup), uncommitted.

### Goal

Fill countries (first) and admin-1 regions (states, provinces; second) by a measure. The user has a table with a region column (names or codes) and no coordinates. Same `map` chart type, same Mercator projection, pan/zoom, facets, tiles and colour channel as the point map.

### User setup

- Chart type `map`, a **discrete field on the Regions shelf**, a **measure on Color**. X/Y may stay empty.
- **Regions shelf (Dec 20, 2026; replaces the region field on X/Y):** its own drop zone at the top of `MapParametersSection` (`RegionFieldControl`, drag source `REGION_ZONE`, tap-to-assign "Regions (map)"), shown only while the chart type is `map`. State `regionField` (saved with the sheet), registered in `ENCODING_FIELDS` like the other single-field encodings, so it reaches the query (grouping), cache hashes and schema checks without extra code. Like Line style, `useChannels` passes it on only while the sheet renders as a map; it stays in state for other chart types. Every discrete field on X/Y is a facet (e.g. year on rows: one choropleth per year), so the region field is never guessed. X/Y support for region fields was dropped without migration (no saved choropleth sheets existed); the old `chartTypeParams.map.regionField` setting, `pickMapRegionField` and the "Regions from" picker are gone, and a saved `map.regionField` is ignored on load.
- A lon/lat pair on X/Y gives points; otherwise a field on Regions gives a choropleth (`generateMapGrid`); with neither, the cell explains both setups. With both, the regions are filled under the points (§ Points on regions). The empty-axes guards (`useQueryBuilder`, `useChartGeneration`, `generatePlotAsResult`) let a map with a region field through. (The registry allows `map` for any shelves; `isMapAllowed` in `mapUtils.ts` is unused.)
- `MapParametersSection` then shows "Regions" (Auto / Countries / States / Own shapes) under the shelf.

### Region level control (open, Dec 20, 2026)

Asked: are the Countries/States toggles still needed? Answer: rarely, but nothing else covers those cases, so shrink rather than remove.

- **Auto gets right:** country names, state names, ISO codes, a full list of US state codes (countries match < 90%, admin-1 matches more).
- **Auto gets wrong:** a few US postal codes, because about half are country codes too (CA, DE, IN, GA, AL, MA, PA, TN…): filtered to CA, DE, IN the map draws Canada, Germany, India. The level can also flip when a filter changes the values. Own shapes cannot be detected (sets are in memory, nothing in the data names one).
- **Proposal (not decided):** one compact dropdown `Match as [Auto – US states ▾]` (Auto / Countries / States / Own shapes…), its Auto label showing the detected level (`RegionMatch.level` from `resolveRegionMatch`), so a wrong guess is visible; the shape-set picker, *Load shapes…* and *Remove* only with Own shapes. A country field on the Regions shelf (§ Hierarchies, variant A) would make the override unnecessary for most data.

### Query

Grouped by the region field, as any grouped chart (`grain: grouped`); no hidden columns, no backend change, local DuckDB cache works. Matching happens in the frontend on the grouped rows, which are at most a few thousand.

### Matching region values

- Normalize: trim, lower case, strip accents and punctuation (`"Côte d'Ivoire"` → `cote divoire`), collapse spaces.
- **Countries:** one lookup from every key to a feature: ISO 3166-1 alpha-2, alpha-3 and numeric codes, the English and German short names, the atlas name, and common aliases (`USA`, `United States of America`, `UK`, `Russia`/`Russian Federation`, `Czechia`/`Czech Republic`, `Ivory Coast`, `DR Congo`, `South Korea`, `Türkiye`…). The atlas alone is not enough:
  - features carry only the ISO **numeric** id and an abbreviated name (`Dem. Rep. Congo`, `Bosnia and Herz.`, `St. Vin. and Gren.`);
  - five 50m features have no id (Kosovo, Somaliland, N. Cyprus, Indian Ocean Ter., Siachen Glacier), so they match by name or alias only (Kosovo also by `XK`/`XKX`);
  - id `036` is used twice (Australia and Ashmore and Cartier Is.): key features by atlas index, not id.
  - The code table: a small bundled JSON generated once from an ISO 3166 source (e.g. the `i18n-iso-countries` package's English and German data, MIT) plus a hand-kept alias list; no runtime dependency.
- **Admin-1:** ISO 3166-2 codes (`US-CA`), names, and postal-style codes (`CA`) **within a country**. Names repeat across countries (Georgia; Punjab in India and Pakistan), so a bare name needs a country: from the code prefix, a country field also on the shelves, or the level setting naming one country.
- **Level `auto`:** match the values against countries; if fewer than 90% match, try admin-1 too and use it only if it matches strictly more values. (The limit was 50% at first, which drew US state codes as countries: 26 of 49 are country codes too. When at least half match as countries, one single country's regions must beat that count, so country codes with aggregates such as `EU` stay countries. A short list such as CA, DE, IN stays ambiguous and reads as countries; set the level.)
- **German states** (and the same rules for other countries): umlauts also match written out (`Thueringen`), `ß` as `ss`; abbreviations and full official names (`NRW`, `RLP`, `Freistaat Bayern`) are in `EXTRA_ADMIN1_NAMES` of the generation script. The letters of an ISO code (`BY` of `DE-BY`) belong to that region alone within its country, because Natural Earth's postal codes have mistakes (Brandenburg has Berlin's `BE`). In a further country, a single left-over short code is not matched.
- **Plain numbers** count as ISO country codes only when at least half of the column's numbers are such codes, and never when padded to other than three digits (`08`). State numbers (German AGS, US FIPS) are reported as not matched: `01` means a different state in each country.
- **Unmatched values** are not drawn. The cell shows a note ("Country: 3 not matched · 1 more in a shown region") whose tooltip lists them (first 20 of each kind). "More in a shown region": several values naming the same region ("DE" and "Germany" in the same rows); the first row wins and the others are listed. It is not an error.

### Geometry

- **Countries:** the `world-atlas` topologies already bundled (110m: 177 features, 50m: 241), drawn as **polygons** (`topojson.feature`), 110m for wide views and 50m for narrow ones, as the basemap does. Borders stay the existing mesh lines on top of the fills (shared borders drawn once; no fill edge stroked along the frame).
- **Admin-1:** not in `world-atlas`. Natural Earth admin-1 (10m; public domain), simplified with mapshaper to TopoJSON and split **per country** into lazy chunks, so a US map loads the US file only. Size to measure; target well under 1 MB for the whole set. Generated by a script in the repo, not by hand.
- **Performance:** fills redraw on every pan/zoom commit, like the basemap. Precompute each feature's bounds and pass only features that reach the frame (same culling as `getBasemapLines`); polygons are not chunked (a ring cut open would not fill).
- **Antimeridian:** Russia, Fiji and the US (Aleutians) cross ±180°. Plot/d3 clip polygons there correctly; the risk is the home view (below).

### Drawing

- `Plot.geo(features, { fill: <measure> })` with the existing colour scale (`deriveColorScaleInfo`: sequential for a measure, categorical for a discrete colour field), shared across facets like the point map.
- Fill opacity below 1 over raster tiles, so place names stay readable; full over outlines.
- Tooltip per region: the matched feature's name, the original value if it differs, and the colour/tooltip fields; hover uses the existing custom tooltip on the geo mark.
- Regions without data stay unfilled (outlines only), so "no data" does not look like a low value.

### Home view

The union of the matched regions' **main parts**, not their full bounds: France with French Guiana or the US with Hawaii would otherwise open on half the world. One matched country opens on that country. As built (generation script, `mainPartBounds`): the parts with at least 25% of the largest part's area (sinusoidal area on antimeridian-unwrapped rings); when those reach both sides of ±180° (beyond ±170°), only the side of the largest part is kept (Russia, Fiji). Results checked: the US opens on the lower 48, France on the mainland and Corsica, Norway without Svalbard. With no matched region the cell opens on the world.

### Points on regions (step 2, planned and built Dec 20, 2026)

Lon/lat on X/Y **and** a field on Regions: the regions filled by Color, the points on top.

- **Two queries.** The points stay the main query (raw or binned, point budget, zoom refinement, region queries unchanged). The fill is an extra grouped query: Regions field (plus the facet fields), the Color measure, the same filters; a side query like `useMapAutoBinWidth`, cached, not re-run on pan/zoom. Region values cannot be summed from the point rows: sampling and binning make them wrong, and AVG or COUNT DISTINCT do not re-aggregate.
- **Colour.** Plot has one colour scale per plot: Color fills the regions. First version: points in one fixed contrasting colour (dark with a light halo), with Size, Shape and Tooltip. The main query then leaves out the Regions field and the Color measure.
- **Colours (decided and built Dec 20; replaces "later: one palette for both"):** Plot has one `color` scale per plot, but a mark whose fill values are CSS colours skips it, and the legends are ours (`ChartLegends`), so regions and points each get their **own scheme**. A **Fill by** shelf under Regions (shown only with lon/lat and a Regions field) colours the regions; **Color colours the points**, as on a plain point map. Rejected: two fields on Color (order decides), and splitting Color by measure/dimension. A choropleth without points keeps filling by Color; Fill by is then unused and not queried.
- **Home view:** the union of the points' bounds and the matched regions' main parts.
- **Tooltips:** a point shows its own; a region its value where no point is.
- **Fill query as a general layer** (decided Dec 20): a layer is fields + measure + filters → rows, keyed and cached, not tied to points, so a country layer (§ Hierarchies, variant B) can reuse it.
- **Where things are:** side-query pattern `ChartArea/hooks/useMapAutoBinWidth.ts` (filters via `convertFilterConfigsToFilters`, measure filters left out there; the fill layer should keep them, as it is grouped); main query `useQueryBuilder.ts` / `useQueryExecution.ts`; the region field arrives as `channels.region.field` → `context.regionField`; dispatch `generateMapGrid` in `chartTypes/mapChart.ts` (today lon/lat wins and the region field is ignored); the frame takes `dataMarks(frame) → { fills, marks, pending }` (`mapFrame.ts`), so the choropleth's fills (`mapChoropleth.ts`, `buildChoroplethOptions`, to be split into reusable fills + home) go in `fills` and the points in `marks`.
- **Interim behaviour to replace:** with lon/lat and a Regions field, the region field currently goes into the points query as one more GROUP BY column (splits rows by region, draws the same points).
- **Consequence to check:** taking the Color measure out of the points query can turn it from grouped (binned) into raw rows (point budget, no bins) unless Size holds a measure.

**As built (Dec 20, committed 835d4720, browser-checked; colours changed by Fill by below):**

- **Planner:** `viewPlanner/mapRegionLayer.ts`. `buildViewSpec` plans `viewSpec.mapRegionLayer` (`{ regionField, colorField, xFacetFields, yFacetFields }`) for a map with lon/lat (`pickMapAxisFields`, so binned virtual columns count; `BuildViewSpecInput.virtualColumns` added for this) and a Regions field, and plans the points query without the Regions and Color fields. Confirmed: Color alone gives raw points; a measure on Size still bins. `useQueryBuilder` leaves Color out of the hints and `buildQuery`; `useQueryExecution` gives the executor the encodings without Color and Regions (sampling, remapping).
- **Layer query:** `ChartArea/hooks/useMapRegionLayer.ts`, called in `useChartPipeline`. The layer's query is the choropleth query of the same sheet (`mapRegionLayerViewInput` → `buildViewSpec` → `buildQuery`): grouped by Regions and the facet fields, Color, the chart's filters (measure filters kept), no tooltip fields. Runs through `apiService.executeQuery` and `postProcessQueryResult`; cached by query JSON (16 entries), a cached result is returned in the same render. A zoom builds an equal query, so no re-query. Refresh (`handleForceRefresh`) calls `clearMapRegionLayerCache`. The result reaches the generator as `context.mapRegionLayer` (`loading` / `ready` with rows / `failed`).
- **Drawing:** `createRegionFillLayer` in `mapChoropleth.ts` (the choropleth now uses it too): matching, notes, fills, home, colour scale and region tooltips. `buildMapOptions` takes `regions` (and `overRegions`): fills under the basemap lines, dots in `T.textInk` with a `T.chartHalo` 1 px halo (hollow shapes stroke in that colour), the plot's colour scale from the layer, home = union of the points and the regions' main parts. While the layer loads or failed, points draw dark with "Loading regions…" / "Regions could not be loaded" in the corner note; region notes go on a second note line (`mapNoteMark(..., line)`).
- **Tooltip:** one data array: the cell's points, then the regions appended when they resolve. The dots index the start (same rows as their own data), the fills the whole array with a filter; `getFields` dispatches on `isRegion`.
- **Facets:** cells come from the points' rows; each cell's fills are the layer rows of its facet values (`filterRowsByFacets`); one colour scale from all layer rows. The facet grid gets a context without the Color field (the point rows have no colour column). A facet value with regions but no points gets no cell.
- **Legend:** `ChartLegends.colorQueryResult`: the colour legend reads the layer's rows.
- **Tests:** `viewPlanner/__tests__/buildViewSpec.test.ts`, `useMapRegionLayer.test.ts`, `mapChoropleth.test.ts` (points-on-regions block).

**Fill by (Dec 20, uncommitted, not browser-checked):**

- **State:** `regionFillField`, `regionFillScheme`, `regionFillBias`, `regionFillReversed`, `manualRegionFill` (persisted); actions `SET_REGION_FILL_FIELD`, `REMOVE_REGION_FILL_FIELD`, `UPDATE_REGION_FILL_STYLE`; none re-runs the main query (only the layer queries Fill by, and its query is keyed by its fields). Channel `channels.regionFill` (a `ColorChannel`), set only on a map with a Regions field. Registered in `ENCODING_FIELDS` (field validation, hashes); zone `REGION_FILL_ZONE`, tap-to-assign "Region fill (map)".
- **Default scheme** (`regionFillSchemeFor`, `utils/colorChannel.ts`, on assigning a field when the current scheme does not suit it): discrete → `pastel1` (light fills, the points stand out); continuous → `blues`, or `oranges` when the points' Color is a continuous field on `blues`. The user can change it in the shelf's palette popover.
- **UI:** `ColorFieldControl` reused (new optional `zoneSource`, `emptyMessage` props), placeholder "Fill regions by", in `MapParametersSection` under Regions.
- **Query:** `planMapRegionLayer` takes `regionFillField` as the layer's colour field; the points query leaves out Regions and Fill by and keeps Color (a measure on Color bins the points again). Outside a layer, `buildViewSpec` and the executor drop Fill by.
- **Drawing:** `createRegionFillLayer` fills with literal colours (`resolveColorForRow`; a missing value draws the outline only); `RegionFillLayer.colorScale` is gone, the choropleth draws the same way. The points take the plot's colour scale from Color, with the light halo over fills; without Color they stay dark. The points' facet grid uses Color again (the context hack that removed it is gone).
- **Plain fills over tiles:** regions in one colour (no colour field) fill at 0.35 opacity over tiles (`PLAIN_FILL_OPACITY_OVER_TILES`), coloured regions at 0.7, so the tile structure shows through (user, Dec 20). On outlines they stay opaque.
- **Legend:** a second `LegendPanel` for Fill by, from the layer's rows (`regionFillQueryResult`, no filter/highlight actions); the Color legend reads the points' rows again.
- **Tests:** `buildViewSpec.test.ts` (Fill by in the layer, Color kept in the points query, choropleth leaves Fill by out), `mapChoropleth.test.ts` (literal fill colours, points on the colour scale, one fill scale across facets), `colorChannel.test.ts`, `encodingReducer.test.ts`, `useChannels.test.ts`, `MapParametersSection.test.tsx`.
- **To check in the browser:** lon/lat, Regions = country, Fill by = a measure, Color = a category: blue ramp under coloured dots, two legends; change the fill scheme; remove Fill by (regions in one colour); remove the points (choropleth by Color again).

### Hierarchies (assessed Dec 20, 2026; later, when needed)

Question: can the choropleth architecture support hierarchies (country **and** state)? Yes, without a redesign. The user will decide when a sheet needs it.

- **Today:** one field, matched by distinct value text, one level per map. A state's country is guessed: the country with the most matching values wins first (`matchAdmin1`, `utils/mapRegions.ts`), so "Georgia" among US states is the US state. India's and Pakistan's "Punjab" are one value and draw as one region (the second row is listed as "more in a shown region"). A country facet does not help: matching runs on all rows so that facet cells agree.
- **Variant A, country as context:** Regions takes Country then State; State is filled, Country says where. Fixes Punjab/Georgia, codes shared across countries (BE: Berlin, canton Bern) and the CA/DE/IN case. Changes: match key becomes a (country, state) pair (the admin-1 index is already keyed `byKey → byCountry`, so a known country picks the bucket instead of guessing; it also loads only those countries' chunks); the query just groups by both. Cheapest shelf form: a second optional single-field slot ("in country") registered in `ENCODING_FIELDS`; a list would leave the single-field registry and touch more code.
- **Variant B, mixed levels:** country totals at world view and states when zoomed, or states for some countries only. Needs one grouped query per level (the layer from § Points on regions). Drawing is per frame already, so a zoom-dependent level could switch without re-querying once both layers are loaded.
- **Deeper levels** (admin-2: counties, districts): no built-in shapes; through own shapes, with a GeoJSON property as the parent.
- **Limits:** one colour scale per cell for all levels (same constraint as § Points on regions); Mercator.

### Not in this step

Points on top of a choropleth (§ Points on regions); hierarchies (§ Hierarchies); custom shape files (user upload); admin-2; the backend geo inputs of Phase 2.4; region keys from the backend; an equal-area projection (Mercator inflates high-latitude regions such as Greenland and Russia, the known cost of choosing Mercator; see § Vector outline basemap).

### Plan of work (done)

1. Country code table + alias list + matcher, with tests (`utils/mapRegions.ts`, `scripts/generate-map-regions.js`).
2. Choropleth cell (`chartTypes/mapChoropleth.ts`; the frame shared with the points map moved to `mapFrame.ts`): polygons, culling, colour, unmatched note, home view; region-field pick (replaced by the Regions shelf, Dec 20).
3. Map settings: region field and level (`regionLevel`; redraw only, no re-query; the region field setting was replaced by the Regions shelf, Dec 20).
4. Admin-1: generation script, per-country chunks, matcher with country context (`utils/mapRegionData.ts` loads them).

### Decisions (Dec 14, 2026)

The four open questions were decided as proposed: region field on X/Y (no new shelf; reversed on Dec 20, 2026: own Regions shelf, § User setup); countries first, admin-1 as step 4 of the same work; admin-1 shapes ship with the app as lazy per-country chunks; unmatched values get a note in the cell, no hand mapping.

### Implementation notes

- **Generated data, no new runtime dependency:** `frontend/scripts/generate-map-regions.js` (`npm run generate:map-regions`) downloads pinned sources (`i18n-iso-countries@7.14.0` code, English and German name tables via jsDelivr; Natural Earth `v5.1.2` admin-1) and runs `mapshaper` through `npx --yes` (as `check:cycles` runs madge). Output is committed under `frontend/src/utils/geo/`. Re-run only to update the sources.
- **Bounds are precomputed** by the script (each region's main part, see § Home view): no polygon maths at runtime beyond frame culling. d3 is not a direct dependency and Jest cannot load its ESM.
- **Admin-1 size** (measured): 1 km simplification interval, quantization 1e4 per country file: 251 files, ~4.0 MB raw, ~1.2 MB gzipped in total; a map loads only the files of its matched countries (US ~135 KB, Germany ~23 KB raw).
- **Natural Earth admin-1 quirks:** 188 placeholder codes (`SY-X01~`) are not indexed as codes; 95 ISO codes are shared by several shapes (a code means a set of shapes); the UK is split into 232 counties and unitary authorities, so "England" or "Scotland" do not match.
- **Countries:** shapes are the bundled `world-atlas` ones, keyed by atlas name (unique; the ISO numeric id is missing on five features and duplicated once). 61 small countries exist only at 50m: they are drawn from 50m at every zoom, so no matched country disappears in a world view. ISO entries without an own shape (Réunion, French Guiana and the other French overseas departments, which Natural Earth draws as part of France) are not matched rather than coloured as France.
- **Ambiguous keys** (a normalized name or code that names more than one region, e.g. "Congo") are dropped: those values are reported as not matched instead of guessed.
- **Async:** the code tables, the admin-1 index and the shapes load lazily. A choropleth cell resolves its regions inside `__forFrame` and returns `__redrawWhen` while anything is loading, like the basemap; its home view (`geo.home`) reads the resolved regions, so nothing re-runs the chart generation.
- **Viewport keys:** `cellViewportKey(regionColumn, plotId + ':x' | ':y')`; the region column is on a shelf, so the stale-key clean-up keeps them.

### As built

- **Drawing:** one `Plot.geo` path per matched region, culled to the frame by its shape bounds, stroked in the plot background colour (0.5 px) so neighbours stay apart; fill opacity 0.7 over tiles, 1 over outlines. Without a colour field every region gets the default mark colour. The first matched row of a region gives its colour and tooltip; the tooltip adds a "Region" line when the matched name differs from the value.
- **Loading:** until the tables and shapes are in, the cell shows the basemap with a "Loading regions…" note and redraws when they arrive (`__redrawWhen`). Match results are memoized per result rows, column and level.
- **Settings and persistence:** `regionLevel` (`auto` | `countries` | `admin1` | `custom`) is validated on sheet load like the other map params (`resolveChartTypeParams`); the region field is the sheet's `regionField` (Regions shelf).
- **Tests:** `utils/mapRegions.test.ts`, `utils/mapRegionData.test.ts`, `chartTypes/mapChoropleth.test.ts`, `Overrides/MapParametersSection.test.tsx`, reducer and sheet-load tests. The Plot output (one filled path per region, tooltip indices, the note's title) was checked once against a real Plot render (esbuild bundle + jsdom), not in CI.
- **Known limitations:** UK admin-1 is counties (no England/Scotland); French overseas departments do not match; a bare admin-1 name shared by two countries with equally many values goes to the country first by code; points on top of a choropleth and hand mapping of unmatched values are not done.

---

## Own shapes (GeoJSON)

**Status (Dec 20, 2026):** decided (§ Decisions). Steps 1 (import), 2 (drawing) and 3 (dialog and settings) are implemented, unit-tested and committed (0f92e982); a browser check is not recorded. Shapes live in memory only until step 4: a reload loses them (the cell then shows the missing-set note). Not yet checked: a real Plot render of an own set (tests mock Plot; ring direction is covered by the import tests), and the dialog in a browser. Next: step 4, saving.

### Goal

Fill regions the app does not ship: districts, postcodes, municipalities, sales territories. The user loads a GeoJSON file with the shapes; the data table has a column with their codes or names. Everything else is the existing choropleth (§ Choropleth): region field on the Regions shelf, measure on Color, facets, tiles, the not-matched note.

A GeoJSON file as a *data source* (its properties as a table) is a different feature and belongs to the backend geo inputs (§ Phasing, Phase 2).

### User setup

1. Map settings, **Regions:** Auto / Countries / States / **Own shapes**. With none loaded, *Own shapes* opens the load dialog; otherwise a list of loaded sets appears, with "Load shapes…" and "Remove".
2. The dialog reads the file and shows: number of shapes, **Code** property, **Name** property (optional), a set name (from the file name) and **Source** (credit drawn on the map, as for tiles; many official sources require one).
3. Both properties are preselected by trying every property against the region column's current values (`suggestShapeProperties`: the code has to tell every shape apart and be a code rather than a word, even when the data has names; the name is the best-matching, else most varied text). The dialog shows the result before anything is drawn: "398 of 401 values match". This is the step most likely to go wrong, so it has to be visible here.

`Auto` never picks own shapes: they are used only when chosen.

### Reading the file

All in the browser, in a module loaded with the dialog (`utils/shapeImport.ts`). Nothing is uploaded until the user saves.

| Check | Rule |
|---|---|
| Format | GeoJSON `FeatureCollection`, or TopoJSON (`topojson-client` already reads it; of several layers, the one with most areas). A shape's own `id` counts as a property. Shapefiles: not supported, the message names mapshaper.org. |
| Geometry | `Polygon` and `MultiPolygon`. Other or missing geometries are skipped and counted; none left is an error. |
| Coordinates | Must be lon/lat. Any value beyond ±180/±90 is rejected with "not in longitude/latitude (WGS84)". German official data often comes in UTM (EPSG:25832). No reprojection in this step: it would need `proj4`. |
| Ring direction | **Always rewound**, when a set is read for drawing (`shapeSetFeatures`), because rounding can flip a sliver and saved sets are not trusted: to clockwise outer rings, counter-clockwise holes. d3 fills the rest of the world for an outer ring the other way round, and the GeoJSON standard (RFC 7946) asks for exactly that other way. Eurostat files are already clockwise, so a test with those alone would miss it. |
| Size | File up to 50 MB; result up to 5 MB and 20,000 shapes (see below). |

The result is one quantized TopoJSON (1e5) holding only the code and name properties. Other properties are dropped: they may be private, and a shared snapshot would publish them.

**New dependency:** `topojson-server` (ISC, 12 KB minified, loaded with the dialog). Justification, measured on Eurostat files:

| Shapes | GeoJSON file | Saved set |
|---|---|---|
| 401 German districts (NUTS 3, 1:1M) | 3.6 MB | 0.5 MB |
| 1,514 European districts (NUTS 3, 1:1M) | 28.2 MB | 3.8 MB |
| 11,001 German municipalities (LAU, 1:1M) | 13.8 MB | 3.4 MB |

Conversion takes about 0.1 s. `topojson-simplify` is left out: it halves the 1:1M districts, which fit anyway, and saves only 1–11% on municipalities, whose shapes are already minimal. German postcodes (about 8,200 shapes) were not measured; municipalities suggest they fit.

### Matching

Same rules as the built-in tables (`normalizeRegionKey`, written-out umlauts), on an index built from the set:

- Shapes with the same **code** are one region (a postcode area in two parts).
- A **name** that belongs to several codes is ambiguous and reported as not matched. This is common: 21 base names such as Kassel, München and Rosenheim are both a city and a rural district among the 401 German districts, and 304 municipality names repeat. The dialog warns when the chosen *code* property repeats across shapes, since a name used as code would merge such pairs.
- Leading zeros do not matter (`01001` in the file, `1001` in an integer column), which data files lose regularly. The plain-number rule for countries (§ Matching region values) does not apply: the user chose the codes.

### Drawing

- `MapRegionLevel` gains `custom`. `resolveRegionMatch` and `resolveRegionShapes` (`utils/mapRegionData.ts`) get a branch for it. The rest of `mapChoropleth.ts` stays as is.
- Chart generation is not React, so loaded sets sit in a module store (`utils/mapShapeSets.ts`), as the tile config does in `utils/mapTiles.ts`.
- The set's own borders are drawn as thin lines, so regions without data are visible. The basemap only has country borders.
- Home view: the matched regions' full bounds. The main-part rule (§ Home view) stays with the generated tables.
- If the set is missing (see *Page reload* below), the cell draws the basemap with the note "Shapes 'Districts' are not loaded".
- **Speed** (step 1, measured in headless Chrome on the development Mac, 1000 × 700 px, real Plot render, fills only): fast enough, so the limit stays at 20,000 shapes.

  | View | Shapes drawn | Redraw |
  |---|---|---|
  | 401 German districts | 401 | 60 ms |
  | European districts, all of Europe | 1,491 | 350 ms |
  | German municipalities, all of Germany | 11,001 | 200 ms |
  | the same, zoomed to Bavaria | 3,085 | 70 ms |
  | the same, zoomed to Munich | 178 | 35 ms |

  The level of detail costs more than the number of shapes. Slower computers and facets (one redraw per cell) multiply these times; if that hurts, the first remedy is simplification by view.

### Saving and sharing

Proposal: **the shapes are saved inside the configuration**, so snapshots, share links and exported files keep working on their own, also on another server.

- `SavedConfiguration.shapeSets?: { id, name, source, codeProperty, nameProperty, topology }[]`, version 1.3.0. Only sets used by a sheet are saved. The sheet holds `chartTypeParams.map.regionLevel = 'custom'` and `shapeSetId`; `resolveChartTypeParams` must let both through. An older app version ignores `shapeSets` and falls back to `auto`.
- `id` is a hash of the content, so the same file loaded twice is one set.
- `topology` is stored as a **string**. Both writers indent their JSON (`snapshot_service.py`, `saveConfigFile`), which would put every coordinate on its own line.
- The unsaved-changes check serializes the whole configuration after every edit (`useCurrentSnapshot`), so it must see only the sets' ids. `topology` is added only when saving or exporting.
- Shapes stay out of the sheets' `localStorage` copy, which is limited to about 5 MB and fails silently when full.
- Loaded files are untrusted: a saved set goes through the same checks as a new one.
- **Page reload:** unsaved shapes are lost, as virtual columns are today, and the cell shows the note above.

Alternatives considered:

| | For | Against |
|---|---|---|
| **In the configuration** (proposed) | No backend work; links and exports are complete | Copied into every snapshot; the gallery list reads every snapshot file in full (`list_snapshots`) |
| Server store, snapshot refers to it | One copy, reusable by everyone | New API, deletion rules, read-only servers; exports still have to embed |
| Ask for the file again on open, as for CSV data | Smallest change | A share link no longer opens for someone without the file |

A server store can follow later without breaking saved files, once the same shapes are needed in many snapshots.

### Not in this step

Reprojection, shapefiles, loading from a URL, simplification, editing shapes, a shared shape library, GeoJSON points and lines.

### Plan of work

1. **Import** (done; `utils/shapeImport.ts`, `utils/mapShapeSets.ts`): checks, rewinding, TopoJSON, property suggestion. Verify: tests for clockwise and counter-clockwise files, UTM coordinates, holes, repeated codes. Then draw 11,001 municipalities in a browser and set the limits.
2. **Drawing** (done; `mapShapeSets.ts` store and `buildShapeSetIndex`/`matchShapeSet`, `custom` branches in `resolveRegionMatch`/`resolveRegionShapes`, borders and source credit in `mapChoropleth.ts`). Deviation: the missing-set note is "The shapes for this map are not loaded" without the set's name, because the sheet holds only `shapeSetId` until step 4 saves the name. A shape without a code is its own region, matched by name. Verify: choropleth tests with a small set; a real Plot render shows no world-sized fill.
3. **Dialog and settings** (done; `components/Visualization/Overrides/ShapeSetDialog.tsx`, lazy-loaded from `MapParametersSection.tsx`, which gets the *Own shapes* toggle, a set picker, *Load shapes…* and *Remove*; the store has `subscribeShapeSets`). The dialog shows one match count for code and name together; `countShapeMatches` takes several properties. Verify: the match count for codes, names and integer codes without their leading zero.
4. **Saving** (built Dec 20, uncommitted; the user chose embedding over a server store): configuration **1.3.0** with `shapeSets?: SavedShapeSet[]` (`types/savedConfig.ts`), each `{ id, name, source, codeProperty, nameProperty, topology }`, the topology a JSON string. Done as proposed in § Saving and sharing, with these details:
   - **Writing:** `savedShapeSetsFor(sheets)` (`utils/mapShapeSets.ts`) takes the loaded sets that a sheet uses with `regionLevel: 'custom'`, once each; `withShapeSets(config)` (`configurationService.ts`) adds them. Called only at the save sites in `App.tsx` (file save, Save, Save As, gallery overwrite); `getCurrentConfiguration` and the unsaved-changes baseline stay without shapes (the sheets name the set by id). A set that is not loaded (lost on a page reload) cannot be saved: its sheet keeps the id and shows the missing-shapes note.
   - **Reading:** `validateConfiguration` drops a `shapeSets` that is not an array. `handleLoadConfiguration` (every load path: file, gallery, share link) then imports `utils/shapeImport` on demand and calls `registerSavedShapeSets` before the sheets are restored, so the maps find their shapes on the first draw. `readSavedShapeSet` checks a set as a new file is checked (`parseShapes`: lon/lat range, shape count, polygons, properties; plus size, fields and the `shapes` layer) and keeps the saved id; a set that fails is left out with a console warning, the rest of the configuration still opens.
   - **Unchanged:** no backend change (the snapshot API stores the configuration as a dict; nginx allows 100 MB); the sheets' `localStorage` copy never held shapes (they live in the module store); `resolveChartTypeParams` already kept `regionLevel: 'custom'` and `shapeSetId`.
   - **Tests:** `configurationService.test.ts` (baseline without shapes, only used and loaded sets, indented-file round trip with the topology on one line, 1.2.0 files), `shapeImport.test.ts` (read back, invalid sets, partial registration).
   - **To check in the browser:** load own shapes, Save As; reload the page with `?snapshot=` (the map draws its shapes); Save to file and load it in a fresh tab; open the share link in a private window; the workspace is not marked as changed right after a load or save.
   - **Left open:** the snapshot gallery reads every snapshot file in full (`list_snapshots`), which large shapes slow down; the missing-shapes note still has no set name.
5. **User docs:** `docs/building-charts/chart-types.md` describes neither the choropleth nor own shapes yet.

### Decisions (Dec 16, 2026)

As proposed: shapes are saved inside the configuration (a server store can follow); up to 5 MB per set; files that are not in longitude/latitude are rejected with a hint, no reprojection.

---

## Locked decisions

| # | Topic | Decision |
|---|--------|----------|
| 1 | **MVP scope** | **Point map only** (lon/lat rows + encodings). Choropleth, routes, H3/geohash → later. |
| 2 | **Axis UX** | **Generic X/Y shelves**; user selects chart type **`map`**. No dedicated geo-only shelf UI in MVP. Amended Dec 20, 2026: the choropleth's region field has its own **Regions** shelf, shown for `map` only (§ Choropleth → User setup); lon/lat stay on X/Y. |
| 3 | **Lon/lat convention** | **Enforce X = longitude, Y = latitude.** Validation error if types/ranges fail; no auto-swap. |
| 4 | **Basemap** | **Vector outline basemap** (bundled Natural Earth country borders and coasts as lines). **No raster tiles**, no third-party tile API, no API keys in MVP. Later: optional raster tiles from a **tile URL template in backend config/env, off by default** (requires a Mercator projection). |
| 5 | **Facet extent** | **Fit projection domain per facet** to that facet’s points (shared projection *type*, independent *bounds* per cell). |
| 6 | **Non-map chart types** | If axes look like geo (lon/lat continuous pair) but chart type is **not** `map` (e.g. auto → scatter), **show a warning** — do not block rendering. |
| 7 | **Map interaction split** | **Phase 1:** pan/zoom for **navigation only** (explore the viewport; no filter/query side effects). **No bbox brush → filter** until Phase 2. |
| 8 | **Observable Plot** | Stay on **`@observablehq/plot` 0.6.x** (master is on ^0.6.19); no version bump for this feature. Verify at implementation time that `projection` + `Plot.geo` + positioned marks meet MVP needs. |
| 9 | **Map view state** | Pan/zoom lives in the chart area's **`ViewportController`**, like every other chart's viewport: **not persisted**, **not undoable**, reset only by the user (double-click, toolbar). The **home** view is always the padded bounds of the cell's data; the user can zoom out from it to the whole world. There is no saved map setting. |
| 10 | **Gestures** | **Like other charts, except the wheel:** drag pans; the plain wheel zooms a map without facets (as map apps do); a faceted map keeps Alt+wheel (Cmd+wheel on Mac), so the grid stays scrollable, and says so once per hover (`useViewportGestures`, `plainWheelZoomCell`). A trackpad pinch (ctrl+wheel with small deltas) also zooms a map without facets, faster than a wheel notch; elsewhere Ctrl+wheel and pinch stay browser page zoom. Safari reports pinch as gesture events, not ctrl+wheel: not handled. double-click resets, WASD on the hovered cell. Each facet cell pans **independently**; independent per-cell views exist for maps only. |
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

`chartTypeParams.map = { binning: 'auto' | 'points', binWidth: number | null, basemap: 'tiles' | 'outlines', regionLevel: 'auto' | 'countries' | 'admin1' | 'custom', shapeSetId: string | null }` (binning of maps with a measure, null width = automatic; basemap: tiles when the server offers them; region level of a choropleth). The region field itself is the sheet-level `regionField` (Regions shelf), not a map param; a saved `map.regionField` is ignored. It could later hold `projection`, `outlineOpacity` or `fitPadding`. Sheets saved with the earlier `map.extentMode` load with the defaults; the key is ignored.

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
3. **Choropleth:** world countries and admin-1 regions filled by a measure; region values matched by ISO codes plus common English and German names (done, see § Choropleth).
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
