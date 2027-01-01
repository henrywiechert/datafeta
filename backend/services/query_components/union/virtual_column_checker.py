# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Check virtual column computability for specific tables."""

from __future__ import annotations

import logging
from typing import AbstractSet, Dict, List, Optional, Set

from backend.services.query_components.expression_parser import referenced_columns

BUILTIN_SOURCE_FIELDS = {'_source_database', '_source_table'}


def get_virtual_column_source_fields(
    virtual_columns: Optional[List],
    logger: Optional[logging.Logger] = None,
    known_columns: AbstractSet[str] = frozenset(),
) -> Dict[str, List[str]]:
    """
    Extract source field names for each virtual column.
    
    This is used to determine if a virtual column can be computed
    from the columns available in a specific table.
    
    Args:
        virtual_columns: List of VirtualColumnDefinition objects
        logger: Optional logger instance
        known_columns: Columns of all tables involved; they tell a double-quoted
            column name from a double-quoted text such as a SPLIT delimiter
        
    Returns:
        Dictionary mapping virtual column name -> list of source field names
    """
    logger = logger or logging.getLogger(__name__)
    
    if not virtual_columns:
        return {}
    
    vc_source_map: Dict[str, List[str]] = {}
    for vc in virtual_columns:
        source_fields = referenced_columns(
            vc.expression, lambda name: ' ' in name or name in known_columns
        )
        vc_source_map[vc.name] = source_fields
        logger.debug(f"Virtual column '{vc.name}' depends on fields: {source_fields}")
    
    return vc_source_map


def can_compute_virtual_column(
    vc_name: str,
    vc_source_map: Dict[str, List[str]],
    table_columns: Set[str],
) -> bool:
    """
    Check if a virtual column can be computed from available table columns.
    
    Args:
        vc_name: Name of the virtual column
        vc_source_map: Map of virtual column name -> source fields
        table_columns: Set of columns available in the table
        
    Returns:
        True if all source fields exist in the table
    """
    if not table_columns:
        # No column info available - assume it can be computed (backward compatibility)
        return True

    source_fields = vc_source_map.get(vc_name, [])
    if not source_fields:
        # Constant/fieldless virtual columns are computable everywhere
        return True

    # Check if ALL source fields exist in the table
    return all(field in BUILTIN_SOURCE_FIELDS or field in table_columns for field in source_fields)
