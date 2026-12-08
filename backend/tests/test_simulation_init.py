import threading
from datetime import datetime, timedelta

from src.models.metrics import ResourceMetric, DeviceEnergyFingerprint
from src.services import simulation
from src.services.simulation import ensure_initial_data, generate_live_tick, generate_simulation_data

SERIES = 10        # 2 resource types x 5 regions


def test_original_startup_call_produced_nothing(db):
    """Documents the bug: days=0 means 0 points."""
    assert generate_simulation_data(db, days=0, data_points_per_day=5) == 0
    assert db.query(ResourceMetric).count() == 0


def test_initial_population_on_empty_database(db):
    created = ensure_initial_data(db, days=2)
    assert created == 2 * 24 * SERIES
    assert db.query(ResourceMetric).count() == created
    assert db.query(DeviceEnergyFingerprint).count() == 2 * 24 * 5 * 3


def test_initial_population_is_not_repeated(db):
    first = ensure_initial_data(db, days=1)
    assert first > 0
    before = db.query(ResourceMetric).count()
    assert ensure_initial_data(db, days=1) == 0
    assert db.query(ResourceMetric).count() == before


def test_initial_population_skipped_when_any_data_exists(db):
    db.add(ResourceMetric(resource_type="energy", region="R", utilization_percentage=1, cost_per_unit=0))
    db.commit()
    assert ensure_initial_data(db, days=1) == 0
    assert db.query(ResourceMetric).count() == 1


def test_live_tick_adds_one_current_reading_per_series(db):
    ensure_initial_data(db, days=1)
    before = db.query(ResourceMetric).count()
    before_fp = db.query(DeviceEnergyFingerprint).count()
    assert generate_live_tick(db) == SERIES
    assert db.query(ResourceMetric).count() == before + SERIES
    assert db.query(DeviceEnergyFingerprint).count() == before_fp + 5 * 3
    newest = db.query(ResourceMetric).order_by(ResourceMetric.timestamp.desc()).first()
    assert datetime.utcnow() - newest.timestamp < timedelta(seconds=30)  # not back-dated by hours


def test_history_timestamps_unchanged_by_default(db):
    generate_simulation_data(db, days=1, data_points_per_day=24)
    stamps = sorted({m.timestamp for m in db.query(ResourceMetric).all()})
    assert len(stamps) == 24
    assert stamps[1] - stamps[0] == timedelta(hours=1)


def test_startup_populates_once_and_restart_does_not_duplicate(db, monkeypatch):
    """Runs the real on_startup() twice without starting any background thread."""
    import src.main as main
    import src.services.alerting as alerting

    started = []

    class FakeThread:
        def __init__(self, target=None, daemon=None, **kw):
            started.append(target)

        def start(self):
            pass

    monkeypatch.setattr(threading, "Thread", FakeThread)
    monkeypatch.setattr(alerting, "start_alerting_engine", lambda: None)
    monkeypatch.setattr(simulation.settings, "INITIAL_DATA_DAYS", 1)

    main.on_startup()
    first = db.query(ResourceMetric).count()
    assert first == 24 * SERIES
    assert len(started) == 1  # live generator thread was created

    db.expire_all()
    main.on_startup()  # simulated restart
    assert db.query(ResourceMetric).count() == first


def test_demo_reset_still_works(client, db):
    ensure_initial_data(db, days=1)
    r = client.post("/api/v1/demo/reset")
    assert r.status_code == 200
    db.expire_all()
    assert db.query(ResourceMetric).count() == 96 * 3  # the seeder's own dataset
