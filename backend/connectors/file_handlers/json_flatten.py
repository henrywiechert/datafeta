# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Flattening of nested JSON types (structs, lists) into table columns."""
from typing import List, Optional, Sequence, Tuple

from duckdb.sqltypes import DuckDBPyType

from .base import quote_identifier

# ---------------------------------------------------------------------------
# JSON nested-type helpers
# ---------------------------------------------------------------------------
# Types are inspected as structured DuckDBPyType objects, never by parsing their
# string form: JSON keys can be anything (empty, quoted, reserved words), and
# DuckDB's rendering of such names is not reliably re-parseable.

def _list_element_type(col_type: DuckDBPyType) -> Optional[DuckDBPyType]:
    """Element type of a LIST (T[]) or ARRAY (T[N]) type, else None."""
    if col_type.id in ('list', 'array'):
        return dict(col_type.children)['child']
    return None


def expandable_fields(col_type: DuckDBPyType) -> Optional[List[str]]:
    """Field names of a STRUCT that can be expanded into columns, else None.

    DuckDB cannot extract a field whose name is empty (JSON key ``""``) — not by
    name, and by index only in first position — so such a struct is kept whole,
    like a MAP. It still round-trips through Parquet losslessly.
    """
    if col_type.id != 'struct':
        return None
    names = [name for name, _ in col_type.children]
    return names if all(names) else None


def _safe_unnest_expr(col_name: str) -> str:
    """List expression that substitutes a single NULL element for empty/NULL lists.

    ``UNNEST([])`` produces zero rows, which would silently drop any input row whose
    list columns are all empty. Substituting ``[NULL]`` (length 1) keeps the row with
    NULL values instead. The ``[NULL]`` literal type-reconciles with both scalar-list
    (e.g. VARCHAR[]) and struct-list (e.g. STRUCT(...)[]) columns.
    """
    col = quote_identifier(col_name)
    return f'CASE WHEN {col} IS NULL OR len({col}) = 0 THEN [NULL] ELSE {col} END'


def build_json_select_parts(
    columns: Sequence[Tuple[str, DuckDBPyType]],
) -> List[str]:
    """
    Build SELECT expressions for a JSON view, expanding nested types:
      STRUCT(...)    → col__field per field (wide)
      T[]            → col__index (1-based) + UNNEST(col) (long)
      STRUCT(...)[]  → col__index + UNNEST(col).field per field (long + wide)
      MAP / other    → pass-through
    Multiple LIST columns are unnested in parallel (DuckDB aligns positionally,
    NULL-pads shorter arrays). Empty/NULL lists are preserved as a single row with
    NULL values (and a NULL __index) rather than being dropped.
    """
    parts: List[str] = []
    for col_name, col_type in columns:
        col = quote_identifier(col_name)
        elem_type = _list_element_type(col_type)

        if elem_type is not None:
            safe = _safe_unnest_expr(col_name)
            # generate_subscripts uses the original column so a genuinely empty
            # list yields a NULL __index (the placeholder row), not index 1.
            parts.append(
                f'generate_subscripts({col}, 1) AS {quote_identifier(col_name + "__index")}'
            )
            fields = expandable_fields(elem_type)
            if fields is not None:
                # LIST of STRUCT → unnest + expand struct fields
                for field in fields:
                    parts.append(
                        f'UNNEST({safe}).{quote_identifier(field)} '
                        f'AS {quote_identifier(f"{col_name}__{field}")}'
                    )
            else:
                # LIST of scalar → unnest value, keep original column name
                parts.append(f'UNNEST({safe}) AS {col}')
            continue

        fields = expandable_fields(col_type)
        if fields is not None:
            # Plain STRUCT → expand fields (wide, no row multiplication)
            for field in fields:
                parts.append(f'{col}.{quote_identifier(field)} AS {quote_identifier(f"{col_name}__{field}")}')
        else:
            # Scalar, MAP, or unrecognised → pass through unchanged
            parts.append(col)

    return parts
