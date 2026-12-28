// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useState } from 'react';
import { QueryDescription, QueryResult, OptimizationHints } from '../../types';
import { GridResultModel } from '../../observable-plot-generator/gridModel';
import styles from './DebugView.module.css';
import { DebugPanel as NewDebugPanel } from '../DebugPanel';
import { ViewSpec } from '../../viewPlanner';
import { T } from '../../theme/tokens';

export interface DebugData {
  queryDescription: QueryDescription | null;
  queryResult: QueryResult | null;
  queryError: string | null;
  grid: GridResultModel | null;
  chartInfo?: any;
  renderingError?: string | null;
  optimizationHints?: OptimizationHints | null;
  /** Canonical internal view description from the view planner. */
  viewSpec?: ViewSpec | null;
}

interface DebugViewProps {
  debugData: DebugData;
}

/** Collapsible section component */
const CollapsibleSection: React.FC<{
  title: string;
  defaultExpanded?: boolean;
  children: React.ReactNode;
}> = ({ title, defaultExpanded = false, children }) => {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  
  return (
    <div className={styles.collapsibleSection}>
      <div 
        className={styles.sectionHeader} 
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <span className={styles.collapseIcon}>{isExpanded ? '▼' : '▶'}</span>
        <h3>{title}</h3>
      </div>
      {isExpanded && (
        <div className={styles.sectionContent}>
          {children}
        </div>
      )}
    </div>
  );
};

const summarizeFields = (fields: Array<{ columnName: string; aggregation?: string }>): string => {
  if (fields.length === 0) return 'none';
  return fields.map((field) => field.aggregation
    ? `${field.columnName} (${field.aggregation})`
    : field.columnName
  ).join(', ');
};

const ViewSpecInspector: React.FC<{
  viewSpec?: ViewSpec | null;
  safeStringify: (obj: any, indent?: number) => string;
}> = ({ viewSpec, safeStringify }) => {
  if (!viewSpec) {
    return <p style={{ fontSize: '12px', color: T.textMuted }}>No ViewSpec available yet.</p>;
  }

  return (
    <div style={{ fontSize: '12px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: '4px 12px', marginBottom: '12px' }}>
        <strong>Grain</strong>
        <span>{viewSpec.grain}</span>

        <strong>Query mode</strong>
        <span>{viewSpec.queryMode}</span>

        <strong>Pane rows</strong>
        <span>{summarizeFields(viewSpec.panePartition.rows)}</span>

        <strong>Pane columns</strong>
        <span>{summarizeFields(viewSpec.panePartition.columns)}</span>

        <strong>In-pane X</strong>
        <span>{summarizeFields(viewSpec.inPaneAxes.x)}</span>

        <strong>In-pane Y</strong>
        <span>{summarizeFields(viewSpec.inPaneAxes.y)}</span>

        <strong>Domain policy</strong>
        <span>x: {viewSpec.domainPolicy.x}, y: {viewSpec.domainPolicy.y}</span>

        <strong>Selections</strong>
        <span>{viewSpec.selections.length}</span>

        <strong>Query fields</strong>
        <span>{summarizeFields(viewSpec.queryFields)}</span>
      </div>

      {viewSpec.measureGroups.length > 0 && (
        <div style={{ marginBottom: '12px' }}>
          <strong>Measure Groups</strong>
          {viewSpec.measureGroups.map((group, index) => (
            <div key={index} style={{ marginTop: '6px', padding: '6px', backgroundColor: T.surfaceSunken, borderRadius: '4px' }}>
              <div>Can share pane: {group.compatibility.canSharePane ? 'yes' : 'no'}</div>
              <div>Uses MeasureValues: {group.usesSyntheticMeasureValues ? 'yes' : 'no'}</div>
              <div>Value axis: {group.valueAxis ? group.valueAxis.toUpperCase() : 'none'}</div>
              <div>Comparison axis: {group.comparisonAxis ? group.comparisonAxis.toUpperCase() : 'none'}</div>
              <div>Domain policy: comparison {group.domainPolicy.comparison}, value {group.domainPolicy.value}</div>
              <div>Members: {group.members.map((member) => {
                const parts = [member.field.columnName];
                if (member.aggregation) parts.push(member.aggregation);
                if (member.markType) parts.push(member.markType);
                return parts.join(' / ');
              }).join(', ') || 'none'}</div>
              {group.compatibility.reasons.length > 0 && (
                <div>Compatibility notes: {group.compatibility.reasons.join('; ')}</div>
              )}
            </div>
          ))}
        </div>
      )}

      <details>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Raw ViewSpec JSON</summary>
        <pre>{safeStringify(viewSpec)}</pre>
      </details>
    </div>
  );
};

const DebugView: React.FC<DebugViewProps> = ({
  debugData
}) => {
  const {
    queryDescription,
    queryResult,
    queryError,
    grid,
    chartInfo,
    renderingError,
    optimizationHints,
    viewSpec,
  } = debugData;
  const hasError = queryError || renderingError;

  // Custom JSON replacer to handle BigInt values (from Arrow/ClickHouse)
  const bigIntReplacer = (_key: string, value: any): any => {
    if (typeof value === 'bigint') {
      // Convert BigInt to number if within safe range, otherwise to string
      return Number.isSafeInteger(Number(value)) ? Number(value) : value.toString();
    }
    return value;
  };

  // Safe JSON.stringify that handles BigInt
  const safeStringify = (obj: any, indent: number = 2): string => {
    try {
      return JSON.stringify(obj, bigIntReplacer, indent);
    } catch (e) {
      return `[Error serializing: ${e instanceof Error ? e.message : 'Unknown error'}]`;
    }
  };

  // Create a safe version of queryResult for display to avoid "Invalid string length" errors with large datasets
  const getSafeQueryResult = (result: QueryResult | null) => {
    if (!result) return null;
    
    const rowCount = result.rows?.length || 0;
    const maxRowsToShow = 100; // Limit to first 100 rows
    
    return {
      ...result,
      rows: rowCount > maxRowsToShow 
        ? result.rows.slice(0, maxRowsToShow)
        : result.rows,
      _metadata: {
        totalRows: rowCount,
        displayedRows: Math.min(rowCount, maxRowsToShow),
        truncated: rowCount > maxRowsToShow
      }
    };
  };

  return (
    <div className={styles.container}>
      {/* New Optimization Debug Panel */}
      <div className={styles.panel} style={{ gridColumn: '1 / -1' }}>
        <NewDebugPanel
          queryResult={queryResult}
          requestedHints={optimizationHints || null}
          isLoading={false}
        />
      </div>

      {hasError ? (
        <>
          <div className={styles.panel}>
            <CollapsibleSection title="Query Description (JSON)" defaultExpanded={true}>
              <pre>{safeStringify(queryDescription)}</pre>
            </CollapsibleSection>
            {process.env.NODE_ENV === 'development' && (
              <CollapsibleSection title="ViewSpec Inspector" defaultExpanded={true}>
                <ViewSpecInspector viewSpec={viewSpec} safeStringify={safeStringify} />
              </CollapsibleSection>
            )}
            {queryResult?.query_sql && (
              <CollapsibleSection title="Generated SQL" defaultExpanded={true}>
                <pre>{queryResult.query_sql}</pre>
              </CollapsibleSection>
            )}
            {grid && (
              <CollapsibleSection title="Grid Result">
                <pre>{safeStringify(grid)}</pre>
              </CollapsibleSection>
            )}
            {chartInfo && (
              <CollapsibleSection title="Chart Information">
                <pre>{safeStringify(chartInfo)}</pre>
              </CollapsibleSection>
            )}
          </div>
          <div className={styles.panel}>
            {queryError && (
              <CollapsibleSection title="Query Error" defaultExpanded={true}>
                <pre>{queryError}</pre>
              </CollapsibleSection>
            )}
            {renderingError && (
              <CollapsibleSection title="Rendering Error" defaultExpanded={true}>
                <pre className={styles.errorMessage}>{renderingError}</pre>
                <div className={styles.errorHelp}>
                  <p><strong>Debugging Tips:</strong></p>
                  <ul>
                    <li>Check chart type compatibility with field types</li>
                    <li>Verify that continuous fields have valid numerical data</li>
                    <li>Try using a different combination of fields</li>
                  </ul>
                </div>
              </CollapsibleSection>
            )}
          </div>
        </>
      ) : !queryResult ? (
        <div>Drop fields on X/Y axes to build a chart.</div>
      ) : (
        <>
          <div className={styles.panel}>
            <CollapsibleSection title="Query Description (JSON)">
              <pre>{safeStringify(queryDescription)}</pre>
            </CollapsibleSection>
            {process.env.NODE_ENV === 'development' && (
              <CollapsibleSection title="ViewSpec Inspector" defaultExpanded={true}>
                <ViewSpecInspector viewSpec={viewSpec} safeStringify={safeStringify} />
              </CollapsibleSection>
            )}
            <CollapsibleSection title="Generated SQL" defaultExpanded={true}>
              <pre>{queryResult.query_sql || 'No SQL available'}</pre>
            </CollapsibleSection>
            {grid && (
              <CollapsibleSection title="Grid Result">
                <pre>{safeStringify(grid)}</pre>
              </CollapsibleSection>
            )}
            {chartInfo && (
              <CollapsibleSection title="Chart Information">
                <pre>{safeStringify(chartInfo)}</pre>
              </CollapsibleSection>
            )}
          </div>
          <div className={styles.panel}>
            <CollapsibleSection title="Result Data">
              <pre>{safeStringify(getSafeQueryResult(queryResult))}</pre>
            </CollapsibleSection>
          </div>
        </>
      )}
    </div>
  );
};

export default DebugView;
