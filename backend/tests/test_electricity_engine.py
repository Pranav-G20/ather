import random
from datetime import datetime, timedelta

from src.models.metrics import DeviceEnergyFingerprint
from src.services.electricity_intelligence import ElectricityIntelligenceEngine
from src import settings

DEVICES = ["HVAC-System", "Main-Lighting", "Server-Rack-1"]
STATES = {"active", "idle", "phantom_load"}


def seed(db, n, seed=7):
    rnd = random.Random(seed)
    now = datetime(2026, 12, 1, 12, 0, 0)
    for i in range(n):
        c = rnd.uniform(0.1, 5.0) + (rnd.uniform(1, 3) if rnd.random() > 0.8 else 0)
        db.add(DeviceEnergyFingerprint(
            region="R", device_type=DEVICES[i % 3], consumption_kwh=c,
            timestamp=now - timedelta(minutes=10 * (n - i))))
    db.commit()


def test_every_row_is_classified(db):
    seed(db, 300)
    ElectricityIntelligenceEngine().analyze_device_fingerprints(db)
    db.expire_all()
    rows = db.query(DeviceEnergyFingerprint).all()
    assert len(rows) == 300
    assert {r.operating_state for r in rows} <= STATES
    assert all(r.ml_explainability for r in rows)
    assert all(0 < r.ml_confidence_score <= 1 for r in rows)


def test_phantom_and_active_semantics_are_preserved(db):
    seed(db, 600)
    ElectricityIntelligenceEngine().analyze_device_fingerprints(db)
    db.expire_all()
    rows = db.query(DeviceEnergyFingerprint).all()
    phantoms = [r for r in rows if r.operating_state == "phantom_load"]
    assert phantoms, "expected some phantom loads in this dataset"
    for r in phantoms:
        assert r.is_off_peak is True
        assert r.waste_quantified_kwh == r.consumption_kwh
    for r in rows:
        if r.operating_state in ("active", "idle"):
            assert r.waste_quantified_kwh == 0.0
        assert r.is_off_peak == (r.timestamp.hour >= 22 or r.timestamp.hour <= 6)


def test_statement_count_does_not_grow_with_row_count(db, count_statements):
    """N+1 regression: the old engine issued one SELECT per row (plus the UPDATEs)."""
    seed(db, 60)
    count_statements.total = count_statements.selects = count_statements.executemany = 0
    ElectricityIntelligenceEngine().analyze_device_fingerprints(db)
    small = (count_statements.total, count_statements.selects)

    db.query(DeviceEnergyFingerprint).delete()
    db.commit()
    seed(db, 900)
    count_statements.total = count_statements.selects = count_statements.executemany = 0
    ElectricityIntelligenceEngine().analyze_device_fingerprints(db)
    large = (count_statements.total, count_statements.selects)

    assert small == large
    assert large[1] <= 2          # one windowed SELECT (+ at most one more)
    assert large[0] <= 5          # SELECT + one executemany UPDATE
    assert count_statements.executemany == 1


def test_only_the_recent_window_is_analysed(db, monkeypatch):
    monkeypatch.setattr(settings, "ANALYSIS_WINDOW_ROWS", 90)
    seed(db, 300)
    ElectricityIntelligenceEngine().analyze_device_fingerprints(db)
    db.expire_all()
    rows = db.query(DeviceEnergyFingerprint).order_by(DeviceEnergyFingerprint.timestamp).all()
    classified = [r for r in rows if r.operating_state is not None]
    assert len(classified) == 90
    assert classified == rows[-90:]   # the newest 90, nothing older


def test_too_little_data_is_left_alone(db):
    seed(db, 20)
    ElectricityIntelligenceEngine().analyze_device_fingerprints(db)
    db.expire_all()
    assert all(r.operating_state is None for r in db.query(DeviceEnergyFingerprint).all())


def test_rerunning_is_idempotent(db):
    seed(db, 300)
    engine = ElectricityIntelligenceEngine()
    engine.analyze_device_fingerprints(db)
    db.expire_all()
    first = [(r.id, r.operating_state, r.waste_quantified_kwh) for r in db.query(DeviceEnergyFingerprint).order_by(DeviceEnergyFingerprint.id)]
    engine.analyze_device_fingerprints(db)
    db.expire_all()
    second = [(r.id, r.operating_state, r.waste_quantified_kwh) for r in db.query(DeviceEnergyFingerprint).order_by(DeviceEnergyFingerprint.id)]
    assert first == second
