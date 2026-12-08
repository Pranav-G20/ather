from datetime import datetime, timedelta

import pytest

from src import settings
from src.models.metrics import (
    ResourceMetric, DeviceEnergyFingerprint, Alert, SustainabilityReward,
    UserGamificationProfile, SmartWasteBin, Recommendation,
)
from src.services.retention import purge_old_telemetry

NOW = datetime(2026, 12, 8, 12, 0, 0)


def fill(db, old=50, new=20):
    for i in range(old):
        ts = NOW - timedelta(hours=200 + i)
        db.add(ResourceMetric(resource_type="energy", region="R", timestamp=ts))
        db.add(DeviceEnergyFingerprint(region="R", device_type="HVAC", timestamp=ts))
    for i in range(new):
        ts = NOW - timedelta(hours=i)
        db.add(ResourceMetric(resource_type="energy", region="R", timestamp=ts))
        db.add(DeviceEnergyFingerprint(region="R", device_type="HVAC", timestamp=ts))
    db.commit()


def test_purges_only_expired_rows_in_batches(db):
    fill(db, old=50, new=20)
    result = purge_old_telemetry(db, retention_hours=168, batch_size=7, now=NOW)
    assert result == {"resource_metrics": 50, "device_fingerprints": 50}
    assert db.query(ResourceMetric).count() == 20
    assert db.query(DeviceEnergyFingerprint).count() == 20
    cutoff = NOW - timedelta(hours=168)
    assert db.query(ResourceMetric).filter(ResourceMetric.timestamp < cutoff).count() == 0


def test_batches_are_committed_separately(db, count_statements):
    fill(db, old=30, new=0)
    count_statements.total = count_statements.executemany = 0
    purge_old_telemetry(db, retention_hours=168, batch_size=10, now=NOW)
    # 30 expired rows / 10 per batch -> 3 delete batches + 1 empty probe, per table
    assert count_statements.total >= 2 * (3 * 2 + 1)


def test_other_features_data_is_never_deleted(db):
    old = NOW - timedelta(days=90)
    db.add_all([
        Alert(title="a", priority="High", resource_type="Water", reason="r", timestamp=old),
        SustainabilityReward(action_description="x", points_awarded=5, impact_category="Co2", timestamp=old),
        UserGamificationProfile(user_id="u"),
        SmartWasteBin(region="R", waste_category="Recyclable", last_emptied=old),
        Recommendation(user_id="u", content="c", nudge_category="n", peer_benchmark_comparison=0.0, timestamp=old),
    ])
    fill(db, old=5, new=1)
    purge_old_telemetry(db, retention_hours=24, batch_size=3, now=NOW)
    for model in (Alert, SustainabilityReward, UserGamificationProfile, SmartWasteBin, Recommendation):
        assert db.query(model).count() == 1, model.__name__


def test_is_idempotent_and_safe_on_empty_tables(db):
    assert purge_old_telemetry(db, now=NOW) == {"resource_metrics": 0, "device_fingerprints": 0}
    fill(db, old=5, new=5)
    purge_old_telemetry(db, retention_hours=168, now=NOW)
    assert purge_old_telemetry(db, retention_hours=168, now=NOW) == {"resource_metrics": 0, "device_fingerprints": 0}


def test_default_retention_covers_the_sustainability_window():
    # sustainability_engine reads the last 7 days; retention must not cut into that
    assert settings.RETENTION_HOURS >= 7 * 24


@pytest.mark.parametrize("raw,expected", [("12", 12), ("", 5), ("abc", 5), ("-3", 5), ("0", 5), (None, 5)])
def test_env_int_falls_back_to_default(monkeypatch, raw, expected):
    if raw is None:
        monkeypatch.delenv("X_TEST", raising=False)
    else:
        monkeypatch.setenv("X_TEST", raw)
    assert settings.env_int("X_TEST", 5) == expected


class _StopDaemon(BaseException):
    """Raised by the fake sleep to break out of alert_daemon's endless loop."""


def run_daemon(monkeypatch, db, purge, sleeps=4, step=400, interval=600):
    """
    Run the real alert_daemon loop for `sleeps` iterations on a fake clock that advances
    `step` seconds per sleep. Returns the list of loop iterations (1-based) that purged.
    """
    from types import SimpleNamespace
    from src.services import alerting

    clock = {"now": 0.0, "sleeps": 0}
    purged_in = []

    def fake_sleep(_seconds):
        clock["sleeps"] += 1
        clock["now"] += step
        if clock["sleeps"] >= sleeps:
            raise _StopDaemon()

    def fake_purge(session, **kwargs):
        purged_in.append(clock["sleeps"] + 1)
        return purge(session, **kwargs)

    monkeypatch.setattr(alerting, "time", SimpleNamespace(monotonic=lambda: clock["now"], sleep=fake_sleep))
    monkeypatch.setattr(alerting, "purge_old_telemetry", fake_purge)
    monkeypatch.setattr(alerting.settings, "RETENTION_INTERVAL_SECONDS", interval)
    with pytest.raises(_StopDaemon):
        alerting.alert_daemon()
    return purged_in


def test_daemon_does_not_purge_at_startup_or_before_the_interval(monkeypatch, db):
    # iterations happen at t=0 and t=400 (< 600): no purge may run
    assert run_daemon(monkeypatch, db, lambda s, **k: {}, sleeps=2) == []


def test_daemon_purges_once_the_interval_has_elapsed_then_waits_again(monkeypatch, db):
    # t=0, 400, 800 (first purge), 1200 (only 400s since the last purge), 1600 (800s -> purge)
    assert run_daemon(monkeypatch, db, lambda s, **k: {}, sleeps=5) == [3, 5]


def test_daemon_actually_deletes_expired_rows_and_keeps_fresh_ones(monkeypatch, db):
    fill(db, old=12, new=4)
    for model in (ResourceMetric, DeviceEnergyFingerprint):  # real rows must be old *now*, not at NOW
        for row in db.query(model).all():
            row.timestamp = datetime.utcnow() - (NOW - row.timestamp)
    db.commit()
    purged_in = run_daemon(monkeypatch, db, purge_old_telemetry, sleeps=3)
    assert purged_in == [3]
    assert db.query(ResourceMetric).count() == 4
    assert db.query(DeviceEnergyFingerprint).count() == 4


def test_daemon_survives_a_failing_purge_and_retries_later(monkeypatch, db):
    attempts = []

    def failing_purge(session, **kwargs):
        attempts.append(1)
        raise RuntimeError("disk full")

    purged_in = run_daemon(monkeypatch, db, failing_purge, sleeps=5)
    # The failure is logged, the loop keeps running, and because the purge never completed
    # it is retried on every following iteration instead of waiting a whole interval.
    assert purged_in == [3, 4, 5]
    assert len(attempts) == 3
