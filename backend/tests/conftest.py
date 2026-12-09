"""
Test fixtures.

SAFETY: DATABASE_URL is pointed at a throw-away SQLite file *before* the application is
imported, so tests can never touch a development database. A guard asserts this.
"""
import os
import sys
import shutil
import tempfile
from pathlib import Path

_TMP_DIR = tempfile.mkdtemp(prefix="ather-tests-")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DIR}/test.db"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from src import database  # noqa: E402
from src.models.metrics import Base  # noqa: E402

assert str(database.engine.url.database).startswith(_TMP_DIR), "tests must use the temp database"


def pytest_sessionfinish(session, exitstatus):
    shutil.rmtree(_TMP_DIR, ignore_errors=True)


@pytest.fixture()
def db():
    """A session on a freshly created, empty schema; dropped again after each test."""
    Base.metadata.drop_all(bind=database.engine)
    Base.metadata.create_all(bind=database.engine)
    session = database.SessionLocal()
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=database.engine)


@pytest.fixture()
def client(db):
    """API client. Not used as a context manager, so startup hooks (daemons) do not run."""
    from src.main import app
    return TestClient(app)


class StatementCounter:
    """Counts SQL statements issued on the test engine."""

    def __init__(self):
        from sqlalchemy import event
        self.total = 0
        self.selects = 0
        self.executemany = 0
        self._event = event
        event.listen(database.engine, "before_cursor_execute", self._on_execute)

    def _on_execute(self, conn, cursor, statement, parameters, context, many):
        self.total += 1
        self.selects += int(statement.lstrip().upper().startswith("SELECT"))
        self.executemany += int(many)

    def close(self):
        self._event.remove(database.engine, "before_cursor_execute", self._on_execute)


@pytest.fixture()
def count_statements():
    counter = StatementCounter()
    try:
        yield counter
    finally:
        counter.close()
