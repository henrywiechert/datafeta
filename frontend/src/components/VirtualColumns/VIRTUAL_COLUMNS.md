# Virtual Columns Module

UI components for creating and managing computed/calculated columns using SQL expressions. Virtual columns are evaluated server-side and appear as regular fields in the visualization.

**Includes**: 
- **Virtual Column Editor**: Create custom SQL expressions (arithmetic, conditionals, etc.)
- **Binned Fields**: Create histogram bins from numeric fields (Tableau-style binning)

## Concept: How Virtual Columns Work

Virtual columns are **computed columns** that don't exist in the source table. They're defined by a SQL expression and evaluated **server-side** as part of the query.

### The Flow

```
┌─────────────────────────────────────────────────────────────────────┐
│  1. USER DEFINES                                                    │
│                                                                     │
│  VirtualColumnDefinition {                                          │
│    name: "profit_margin",                                          │
│    expression: "(revenue - cost) / revenue * 100",                 │
│    output_type: "numeric"                                          │
│  }                                                                  │
└─────────────────────────────────────────────────────────────────────┘
                                   │
                                   ▼
┌─────────────────────────────────────────────────────────────────────┐
│  2. FRONTEND SENDS TO BACKEND                                       │
│                                                                     │
│  QueryDescription {                                                 │
│    target_table: "sales",                                          │
│    dimensions: [...],                                              │
│    measures: [...],                                                │
│    virtual_columns: [                         ← Attached here      │
│      { name: "profit_margin",                                      │
│        expression: "(revenue - cost) / revenue * 100" }            │
│    ]                                                                │
│  }                                                                  │
└─────────────────────────────────────────────────────────────────────┘
                                   │
                                   ▼
┌─────────────────────────────────────────────────────────────────────┐
│  3. BACKEND GENERATES SQL (conceptually)                            │
│                                                                     │
│  SELECT                                                             │
│    category,                                                       │
│    (revenue - cost) / revenue * 100 AS profit_margin,  ← Injected  │
│    SUM(revenue) AS "SUM(revenue)"                                  │
│  FROM sales                                                         │
│  GROUP BY category, profit_margin                                  │
└─────────────────────────────────────────────────────────────────────┘
                                   │
                                   ▼
┌─────────────────────────────────────────────────────────────────────┐
│  4. FRONTEND TREATS AS REGULAR FIELD                                │
│                                                                     │
│  Field {                                                            │
│    id: "virtual_0",                                                │
│    columnName: "profit_margin",                                    │
│    is_virtual: true,            ← Marked as virtual                │
│    type: "dimension",           ← Inferred from output_type        │
│    flavour: "continuous"                                           │
│  }                                                                  │
│                                                                     │
│  → User can drag to axes, filter, color by, etc.                   │
└─────────────────────────────────────────────────────────────────────┘
```

### Key Points

1. **Expression only sent, not evaluated client-side**: The frontend passes the raw expression string; the backend does all the SQL evaluation.

2. **Appears as regular field**: The `useVirtualColumns` hook converts `VirtualColumnDefinition[]` into `Field[]` objects that merge into `availableFields`.

3. **Query-time injection**: Every query that uses fields includes `virtual_columns` in the `QueryDescription` so the backend can construct the computed column.

4. **Field preferences preserved**: Users can set type/flavour preferences for virtual columns (e.g., treat profit_margin as a measure instead of dimension).

### Example Usage

```typescript
// User creates virtual column in UI
virtualColumns: [
  { name: "profit_margin", expression: "(revenue - cost) / revenue * 100" }
]

// User drags "profit_margin" to Y-axis
// Query builder produces:
{
  target_table: "sales",
  dimensions: [{ field: "category" }],
  measures: [{ field: "revenue", aggregation: "sum" }],
  virtual_columns: [
    { name: "profit_margin", expression: "(revenue - cost) / revenue * 100" }
  ]
}

// Backend returns data with "profit_margin" column computed
```

### Why Server-Side Evaluation?

| Approach | Pros | Cons |
|----------|------|------|
| **Server-side (current)** | Full SQL power, handles NULLs, works with aggregations | Requires backend support |
| Client-side JS | No backend changes | Limited to simple expressions, memory-heavy |

The server-side approach enables complex expressions like `CASE WHEN`, window functions, and proper NULL handling that would be difficult to implement client-side.

## UI Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                      FieldsPanel.tsx                                │
│  Contains the VirtualColumnManager in the left sidebar             │
└─────────────────────────────────────────────────────────────────────┘
                                   │
                                   ▼
┌─────────────────────────────────────────────────────────────────────┐
│                   VirtualColumnManager                              │
│  • Displays list of existing virtual columns                       │
│  • Compact row: name + truncated expression                        │
│  • Click to edit, X to delete                                      │
│  • "+" button to create new                                        │
└─────────────────────────────────────────────────────────────────────┘
                                   │
                           [add/edit clicked]
                                   │
                                   ▼
┌─────────────────────────────────────────────────────────────────────┐
│                   VirtualColumnEditor (Dialog)                      │
│  • Name field (identifier format validation)                       │
│  • Expression field (SQL, multiline)                               │
│  • Column picker (Autocomplete for large lists)                    │
│  • Output type selector (numeric/text/datetime)                    │
│  • Description field                                                │
│  • Example expressions with click-to-insert                        │
│  • Security validation (blocks DROP, DELETE, etc.)                 │
└─────────────────────────────────────────────────────────────────────┘
                                   │
                            [save clicked]
                                   │
                                   ▼
┌─────────────────────────────────────────────────────────────────────┐
│                   VirtualColumnDefinition                           │
│  { name, expression, output_type?, description? }                  │
│  → Stored in VisualizationState.virtualColumns                     │
│  → Sent to backend in QueryDescription.virtual_columns             │
└─────────────────────────────────────────────────────────────────────┘
```

## Files

| File | Purpose | Lines |
|------|---------|-------|
| `VirtualColumnManager.tsx` | List view + add/edit/delete UI | 157 |
| `VirtualColumnEditor.tsx` | Full editor dialog | 323 |
| `BinConfigDialog.tsx` | Creates and edits bins, with a live histogram | ~230 |
| `useBinPreview.ts` | Statistics, suggested width and rows per bin for that dialog | ~150 |

## Type Definition

```typescript
// From types.ts
interface VirtualColumnDefinition {
  name: string;                              // Column identifier (e.g., profit_margin)
  expression: string;                        // SQL expression
  output_type?: 'numeric' | 'text' | 'datetime';  // Data type hint
  description?: string;                      // User documentation
  link?: boolean;                            // Value is a URL — render as a link
}
```

## Link Columns

Setting `link: true` marks the column's value as a URL, rendered as a clickable
anchor in a **pinned** tooltip.

The URL itself is built in `expression` like any other string, so the column is
a normal grouped value — same cardinality, no extra SELECT column, no change to
aggregation:

```sql
CONCAT('https://ncm.corp/cell/', cell_id)
```

`link` is **presentation-only**: it is never used in SQL, and it is excluded
from the query fingerprint (`useQueryFingerprint` hashes only `name|expression`),
so toggling it re-renders rather than refetches.

### Why pinned only

`.custom-tooltip` is `pointer-events: none`; only `.custom-tooltip--pinned`
re-enables them. An anchor rendered on hover would be unclickable, so on hover
the value gets link *styling* (dotted underline + icon) as an affordance and
becomes a real `<a>` once the tooltip is pinned.

### Render-time validation

Values come from the database and configurations are shared, so every value is
validated on every render by `utils/linkColumnUrl.ts`:

- absolute `http:` / `https:` URLs only — `javascript:`, `data:`, `vbscript:`,
  `file:`, relative paths and malformed values render as plain text
- anchors get `target="_blank"` and `rel="noopener noreferrer"`
- the link is suppressed when `TooltipField.extraCount > 0`: the cell aggregates
  several distinct values, so the displayed one is not an unambiguous target

Escaping inside the URL is the author's responsibility — SQL builds the whole
string, so a value containing spaces or slashes is not encoded automatically.

## Component Props

### VirtualColumnManager

```typescript
interface VirtualColumnManagerProps {
  virtualColumns: VirtualColumnDefinition[];   // Current list
  availableColumns: string[];                  // Column names for picker
  onAdd: (column: VirtualColumnDefinition) => void;
  onEdit: (index: number, column: VirtualColumnDefinition) => void;
  onDelete: (index: number) => void;
}
```

### VirtualColumnEditor

```typescript
interface VirtualColumnEditorProps {
  open: boolean;
  column: VirtualColumnDefinition | null;      // null = new, object = edit
  availableColumns: string[];
  existingNames: string[];                     // For duplicate validation
  onSave: (column: VirtualColumnDefinition) => void;
  onCancel: () => void;
}
```

## Validation Rules

### Name Validation
- Required
- Must match `/^[a-zA-Z_][a-zA-Z0-9_]*$/` (SQL identifier format)
- Must not duplicate existing virtual column names

### Expression Validation
- Required
- Blocks dangerous keywords: `DROP`, `DELETE`, `INSERT`, `UPDATE`, `TRUNCATE`, `ALTER`, `CREATE`

## UI Features

### Manager (List View)
- Compact inline display: **name** `expression...`
- Tooltip shows full expression + description
- Delete button appears on hover
- Click row to edit

### Editor (Dialog)
- **Column Picker**: Autocomplete with search for large column lists
  - Shows first 100 by default
  - Filters as user types
  - Click inserts column name at cursor position
- **Example Expressions**: Click to populate expression field
- **Output Type**: Optional hint for field classification

## Example Expressions

| Category | Expression |
|----------|------------|
| Arithmetic | `(revenue - cost) / revenue * 100` |
| Rounding | `ROUND(amount, 2)` |
| String concat | `CONCAT(first_name, ' ', last_name)` |
| Conditional | `CASE WHEN amount > 1000 THEN 'High' ELSE 'Low' END` |
| Multi-condition | `CASE WHEN score >= 90 THEN 'A' WHEN score >= 80 THEN 'B' ELSE 'C' END` |
| Absolute value | `ABS(delta)` |
| Upper case | `UPPER(status)` |
| Split segment | `SPLIT(process_name, ":", -1)` |

## Integration Points

### Consumer
- `FieldsPanel.tsx` renders `VirtualColumnManager` in the left sidebar

### Data Flow
1. User creates/edits virtual column in dialog
2. `onSave` callback updates `VisualizationState.virtualColumns`
3. Query builder includes `virtual_columns` in `QueryDescription`
4. Backend evaluates expressions and returns computed values
5. Virtual columns appear as regular fields (with `is_virtual: true`)

## Performance Considerations

- **Autocomplete virtualization**: Shows max 100 columns by default to handle tables with hundreds of columns
- **Filtered search**: Only matching columns rendered when user types
- **Lazy dialog**: `VirtualColumnEditor` only renders when `editorOpen` is true

## Security

The frontend validation blocks obvious SQL injection keywords, but the **backend must also validate** expressions since client-side checks can be bypassed.

Blocked keywords:
- `DROP`
- `DELETE`
- `INSERT`
- `UPDATE`
- `TRUNCATE`
- `ALTER`
- `CREATE`

### String literals are not scanned

Both validators mask single-quoted string literals before scanning, and match
keywords on word boundaries. Literals are wrapped by pypika's `ValueWrapper`
into properly quoted parameters and so are never an injection vector; scanning
them only produced false positives on legitimate content — a URL such as
`'.../report?sort=created_at'` contains "CREATE", and `'/updates'` contains
"UPDATE".

Comment tokens (`--`, `/*`, `*/`), the statement separator (`;`) and `__` are
likewise only rejected *outside* string literals.

## Design Notes

- **No index file**: Components imported directly by path
- **Controlled state**: Editor resets when `open` prop changes
- **Cursor positioning**: Column insertion places cursor after inserted text
- **Monospace fonts**: Expression fields use monospace for SQL readability

---

## Binned Fields (Histogram Support)

Binned fields are a special type of virtual column that groups continuous values into discrete bins. This enables histogram visualizations when combined with a COUNT aggregation.

### Concept

```
┌─────────────────────────────────────────────────────────────────────┐
│  USER FLOW                                                          │
│                                                                     │
│  1. Right-click numeric field (e.g., "Revenue") in Fields Panel    │
│  2. Select "Create Bins..." from context menu                      │
│  3. Choose the bin width with a live preview (suggested from data) │
│  4. New discrete dimension "Revenue_bin" appears in Fields Panel   │
│  5. Drag to X-axis + add COUNT measure → histogram visualization   │
│                                                                     │
│  Or in one step: "Show as histogram" in the same menu              │
└─────────────────────────────────────────────────────────────────────┘
```

### How Binning Works

Binned fields use SQL's FLOOR function to group values:

```sql
-- For bin width of 100:
FLOOR("Revenue" / 100) * 100

-- Example: Revenue = 523 → bin = 500
-- Example: Revenue = 99  → bin = 0
-- Example: Revenue = 1234 → bin = 1200

-- For a bin width of 0.1:
ROUND(FLOOR(ROUND("Revenue" / 0.1, 9)) * 0.1, 1)
```

A fractional width is not exact in binary: 0.3 / 0.1 is 2.9999999999999996, which put 0.3 into the bin of 0.2, and 3 * 0.1 is 0.30000000000000004. The inner `ROUND` repairs the bin, the outer one its value. Bins saved before Dec 26, 2026 keep the old expression until they are edited. The automatic bins of maps use the plain expression.

### Editing

A click on bins in the Virtual Columns list opens `BinConfigDialog`, not the SQL editor: saving there would drop `binConfig` and leave a plain text column.

### Type Definition

```typescript
// Binned field configuration (stored with VirtualColumnDefinition)
interface BinnedFieldDefinition {
  name: string;              // "Revenue (bin)"
  sourceField: string;       // "Revenue"
  binWidth: number;          // 100
}

// VirtualColumnDefinition extended:
interface VirtualColumnDefinition {
  name: string;
  expression: string;        // "FLOOR(\"Revenue\" / 100) * 100"
  output_type?: 'numeric' | 'text' | 'datetime';
  description?: string;
  binConfig?: BinnedFieldDefinition;  // Present for binned fields
}
```

### Field Classification

Binned fields are always classified as:
- **type**: `dimension` (grouping field, not aggregated)
- **flavour**: `discrete` (each bin is a distinct category)
- **is_virtual**: `true`

This ensures proper chart type selection (bar chart instead of line chart).

### Preview and Suggested Width

The preview covers the rows of the chart, including a JOIN or UNION, but no filters. `useBinPreview` loads it with two queries:

1. The range and row count (`fetchFieldStats`).
2. The rows per bin (`fetchBinCounts`) with a fine width: a power of ten that gives 100 to 1,000 bins (`finestBinWidth`).

The slider offers the round widths 1, 2, 5, 10, ... above the fine one. They are multiples of it, so their counts are sums (`mergeBins`) and need no query. Another width typed by hand gets a query of its own. Above 1,000 bins there is no preview.

`suggestBinWidth` uses the Freedman-Diaconis rule or Sturges' rule, whichever gives more bins, with at most 100 bins (fewer for few rows). The spread it needs is read from the fine counts. The width follows the suggestion until the user sets one.

If the statistics cannot be loaded, the dialog shows why, and bins can still be created with a width entered by hand.

### Show as Histogram

`useShowAsHistogram` puts bins of the field on X and its count on Y, in place of the fields there, as one undo step. It resets the chart type to automatic and leaves the rows view; everything else on the sheet stays.

- Bins the field already has are used again, with their width. New ones get the width the dialog would suggest (`loadSuggestedWidth`) and a free name.
- While the width loads, the usual loading dialog appears after a few seconds and can cancel it. A change of the table or sheet cancels it too.
- If no width can be suggested, `FieldsPanel` opens `BinConfigDialog`, which shows why. Saving there shows the histogram.
- Virtual columns are not part of the undo history, so undo leaves new bins in the Fields panel.

### Histograms in the Chart

A histogram is a bar chart whose category field is a bin field, not a chart type of its own.

- **Bin width on the field:** `createBinWidthMarker` sets `Field.binWidth` where a chart is drawn (like `valueFormat`, never stored). Whatever writes a value of the field reads it and calls `formatBin`: axis, tooltip, axis menu, facet headers and the zoom dialog. Filters, legends and the data table still show the start of a bin.
- **Empty bins:** `fillEmptyBins` (`observable-plot-generator/utils/binCategories.ts`) completes the shared category domain in `generateFacetedGrid`, for all marks of the bar layout. Not for bins sorted by value or by hand, and not above `MAX_FILLED_BINS` if most of them would be empty; then a note says how many are missing. Heatmaps are not filled.
- **Thickness:** set by the size, as in any other bar chart. Bars touch at the largest size only.
- **Width:** many bins get narrower steps (`histogramBarStepPx`), so that the whole shape can be seen.

### UI Components

| Component | Purpose |
|-----------|---------|
| `BinConfigDialog.tsx` | Modal for creating and editing bins |
| Field context menu | "Create Bins..." and "Show as histogram" for numeric fields |
| `binningUtils.ts` | Helper functions for bin expression generation |

### Files

| File | Purpose |
|------|---------|
| `BinConfigDialog.tsx` | Bin configuration dialog |
| `useBinPreview.ts` | Loads the preview and the suggested width |
| `src/hooks/useShowAsHistogram.ts` | Shows a field as a histogram |
| `src/utils/binningUtils.ts` | Expression generation, suggestion, adding up bins, range labels |
| `FieldMenuItems.tsx` | Context menu integration |
| `useVirtualColumns.ts` | Handles binConfig for field classification |

### Example Usage

```typescript
// User creates bins for Revenue with width 100
// Result stored in virtualColumns:
{
  name: "Revenue (bin)",
  expression: 'FLOOR("Revenue" / 100) * 100',
  output_type: "numeric",
  description: "Bins of Revenue with width 100",
  binConfig: {
    name: "Revenue (bin)",
    sourceField: "Revenue",
    binWidth: 100
  }
}

// User drags "Revenue (bin)" to X-axis and adds COUNT measure
// Query builder produces:
{
  target_table: "sales",
  dimensions: [{ field: "Revenue (bin)", flavour: "discrete" }],
  measures: [{ field: "*", aggregation: "count", alias: "COUNT(*)" }],
  virtual_columns: [
    { name: "Revenue (bin)", expression: 'FLOOR("Revenue" / 100) * 100' }
  ]
}

// Result: Histogram showing distribution of Revenue values
```
