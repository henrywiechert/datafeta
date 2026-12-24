# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Unit tests for the session dependencies."""

import asyncio
import os
import uuid
from unittest.mock import Mock

import pytest

from backend.dependencies import get_session_cookie, valid_session_id


def _cookie(value):
    request = Mock()
    request.cookies = {"session_id": value} if value is not None else {}
    return asyncio.run(get_session_cookie(request))


def test_issued_session_id_is_accepted():
    session_id = str(uuid.uuid4())
    assert _cookie(session_id) == session_id


@pytest.mark.parametrize("value", [
    None,
    "",
    "../../etc",
    "/tmp/elsewhere",
    "..",
    "not-a-uuid",
    str(uuid.uuid4()) + "/../x",
])
def test_made_up_session_cookie_is_ignored(value):
    # Ignored means the request is treated as having no session yet, so the
    # server issues a fresh id instead of using the value as a directory name.
    assert _cookie(value) is None


def test_accepted_id_stays_inside_the_upload_root(tmp_path):
    # Every form uuid.UUID() parses is normalised to the plain 36-character id.
    session_id = valid_session_id("{" + str(uuid.uuid4()).upper() + "}")
    session_dir = os.path.realpath(os.path.join(tmp_path, session_id))
    assert os.path.dirname(session_dir) == os.path.realpath(tmp_path)
    assert session_id == session_id.lower() and len(session_id) == 36
