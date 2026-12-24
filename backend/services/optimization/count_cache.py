# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Lightweight in-memory cache for table row counts, one per connector.

Used to avoid repeated expensive COUNT(*) queries for small table detection.
Cache entries expire after a configurable TTL; size capped to avoid unbounded growth.
Thread-safe for simple multi-request scenarios.
"""

from __future__ import annotations

import time
import threading
import weakref
from typing import Optional, Dict, Tuple


class CountCacheEntry:
    __slots__ = ("count", "ts")
    def __init__(self, count: int, ts: float):
        self.count = count
        self.ts = ts


class CountCache:
    """Simple in-memory cache with TTL + max size + LRU style eviction.

    Not using functools.lru_cache because we need TTL-based expiry and manual invalidation.
    """

    def __init__(self, ttl_seconds: int = 300, max_size: int = 256):
        self._ttl = max(1, ttl_seconds)
        self._max_size = max(1, max_size)
        self._lock = threading.Lock()
        # key -> CountCacheEntry; we also maintain access order list for eviction
        self._store: Dict[str, CountCacheEntry] = {}
        self._access_order: Dict[str, float] = {}  # key -> last access time

    def get(self, key: str) -> Optional[int]:
        now = time.time()
        with self._lock:
            entry = self._store.get(key)
            if not entry:
                return None
            # Expired?
            if now - entry.ts > self._ttl:
                # Remove expired entry
                self._store.pop(key, None)
                self._access_order.pop(key, None)
                return None
            # Update access order
            self._access_order[key] = now
            return entry.count

    def set(self, key: str, count: int) -> None:
        now = time.time()
        with self._lock:
            # Evict if needed (simple LRU based on _access_order timestamps)
            if key not in self._store and len(self._store) >= self._max_size:
                # Find oldest access
                oldest_key = min(self._access_order, key=self._access_order.get)
                self._store.pop(oldest_key, None)
                self._access_order.pop(oldest_key, None)
            self._store[key] = CountCacheEntry(count, now)
            self._access_order[key] = now

    def invalidate(self, key: str) -> None:
        with self._lock:
            self._store.pop(key, None)
            self._access_order.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()
            self._access_order.clear()

    def stats(self) -> Tuple[int, int]:
        """Return (current_size, max_size)."""
        with self._lock:
            return (len(self._store), self._max_size)


# One cache per connector, shared by the optimizer instances that query it. A
# row count belongs to the data source it was counted on: two sessions can both
# have a table "data" (the same file name is the common case). Weak keys drop a
# cache together with its connector.
_count_caches: "weakref.WeakKeyDictionary[object, CountCache]" = weakref.WeakKeyDictionary()
_count_caches_lock = threading.Lock()


def get_count_cache(connector: object, ttl_seconds: int, max_size: int) -> CountCache:
    with _count_caches_lock:
        cache = _count_caches.get(connector)
        # Recreate if config changed (TTL or size mismatch)
        if (cache is None or
                cache._ttl != max(1, ttl_seconds) or
                cache._max_size != max(1, max_size)):
            cache = CountCache(ttl_seconds=ttl_seconds, max_size=max_size)
            _count_caches[connector] = cache
        return cache


def clear_count_cache(connector: object) -> None:
    """Forget the row counts of a connector whose data changed (e.g. files added)."""
    with _count_caches_lock:
        _count_caches.pop(connector, None)
