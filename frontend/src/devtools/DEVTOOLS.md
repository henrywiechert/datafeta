# Devtools Module

Developer-only SQL query logging and inspection tools. **Excluded from production builds** via `process.env.NODE_ENV` checks.

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                       Query Sources                                 │
│  services/api/queryApi.ts                                           │
└─────────────────────────────────────────────────────────────────────┘
                                   │
                                   ▼ logSqlQuery()
┌─────────────────────────────────────────────────────────────────────┐
│                      queryLog.ts (shim)                             │
│  • Production: no-op, zero overhead                                │
│  • Development: lazy-loads queryLogImpl.ts                         │
└─────────────────────────────────────────────────────────────────────┘
                                   │
                                   ▼ logSqlQueryImpl()
┌─────────────────────────────────────────────────────────────────────┐
│                    queryLogImpl.ts (impl)                           │
│  • In-memory store (max 300 entries)                               │
│  • Subscriber pattern for UI updates                               │
│  • Console.debug mirroring                                         │
│  • Lightweight SQL formatter                                        │
└─────────────────────────────────────────────────────────────────────┘
                                   │
                                   ▼ subscribeSqlLog()
┌─────────────────────────────────────────────────────────────────────┐
│                  SqlQueryViewerDialog.tsx                           │
│  • Full-screen dialog with query list                              │
│  • Search queries                                                   │
│  • SQL formatting toggle                                            │
└─────────────────────────────────────────────────────────────────────┘
                                   │
                                   ▼
┌─────────────────────────────────────────────────────────────────────┐
│                  DevSqlViewerControl.tsx                            │
│  • Terminal icon button in ChartControls                           │
│  • Lazy-loads the dialog on click                                  │
└─────────────────────────────────────────────────────────────────────┘
```

## Files

| File | Purpose | Lines |
|------|---------|-------|
| `queryLog.ts` | Production-safe shim with lazy loading | 41 |
| `queryLogImpl.ts` | In-memory log store and SQL formatter | 106 |
| `SqlQueryViewerDialog.tsx` | Full-screen query viewer UI | 254 |
| `DevSqlViewerControl.tsx` | Icon button entry point | 35 |

## Key Types

```typescript
// Event logged when a query executes
interface SqlQueryLogEvent {
  sql: string;
  label?: string;           // Human-readable label
  meta?: Record<string, any>; // e.g., { row_count, columns }
  durationMs?: number;       // Execution time
}

// Entry with ID and timestamp (internal)
interface SqlQueryLogEntry extends SqlQueryLogEvent {
  id: string;
  ts: number;
}
```

## Integration Points

### Logging Queries

```typescript
// In services/api/queryApi.ts
import { logSqlQuery } from '../../devtools/queryLog';

logSqlQuery({
  sql: query,
  label: 'fetchData',
  durationMs: endTime - startTime,
  meta: { row_count: result.rows.length },
});
```

### Rendering the Control

```typescript
// In ChartControls.tsx
const DevSqlViewerControl = 
  process.env.NODE_ENV !== 'production'
    ? React.lazy(() => import('../../../../devtools/DevSqlViewerControl'))
    : null;

// Later in JSX:
{DevSqlViewerControl && (
  <Suspense fallback={null}>
    <DevSqlViewerControl />
  </Suspense>
)}
```

## Features

### Query List (Left Panel)
- Chronological list (newest first)
- Label, timestamp, duration, row count
- Click to select and view details

### Detail View (Right Panel)
- **Metadata**: JSON view of query metadata
- **SQL**: Formatted or raw SQL display
- **Copy**: Copy SQL to clipboard

### Toolbar
- Search within SQL text
- Format toggle (pretty-print SQL)
- Clear all entries

## Production Safety

The module uses multiple layers to ensure zero production overhead:

1. **Shim pattern** (`queryLog.ts`):
   ```typescript
   export function logSqlQuery(event: SqlQueryLogEvent): void {
     if (process.env.NODE_ENV === 'production') return;  // ← eliminated by bundler
     // ...
   }
   ```

2. **Lazy loading**: Implementation only imported in development
3. **Component exclusion**: `DevSqlViewerControl` is `null` in production

## Design Notes

- **Bounded log**: Max 300 entries to prevent memory bloat
- **Fire-and-forget**: Logging never throws or blocks the main flow
- **Console mirroring**: Queries also appear in browser console (`console.debug`)
- **No external deps**: SQL formatter is a simple regex-based pretty-printer
- **Subscriber pattern**: UI updates reactively via `subscribeSqlLog()`

## Potential Improvements

| Area | Current | Improvement |
|------|---------|-------------|
| SQL Formatter | Regex-based, breaks on string literals | Consider lightweight library if needed |
| Persistence | In-memory only | Optional localStorage for session survival |
| Export | Copy only | Add "Export to .sql file" button |
| Syntax highlighting | None | Add Prism.js or similar (lazy-loaded) |
