import random
from datetime import datetime, timedelta

from src.models.metrics import (
    ResourceMetric, HEALTH_STATUSES, ANOMALY_STATUSES, HEALTH_OPTIMAL, WATER_RESOURCE_TYPE,
)
from src.services.ai_engine import ScoringEngine
from src.services.water_intelligence import WaterIntelligenceEngine
from src.services.data_seeder import DataSeeder


def seed_metrics(db, water=120, other=120, seed=3):
    rnd = random.Random(seed)
    now = datetime.utcnow()
    for i in range(water):
        util = rnd.uniform(8, 14) if i != 60 else 140.0  # one burst
        db.add(ResourceMetric(resource_type=WATER_RESOURCE_TYPE, region="Section-A",
                              utilization_percentage=util, cost_per_unit=0.08,
                              timestamp=now - timedelta(minutes=15 * (water - i)),
                              health_status="stable"))   # legacy value on purpose
    for i in range(other):
        util = rnd.uniform(30, 60) if i != 30 else 99.0
        db.add(ResourceMetric(resource_type="energy", region="HQ-North",
                              utilization_percentage=util, cost_per_unit=0.4,
                              timestamp=now - timedelta(minutes=15 * (other - i)),
                              health_status="stable"))
    db.commit()


def statuses(db, rtype=None):
    db.expire_all()
    q = db.query(ResourceMetric)
    if rtype == "water":
        q = q.filter(ResourceMetric.resource_type == WATER_RESOURCE_TYPE)
    elif rtype == "other":
        q = q.filter(ResourceMetric.resource_type != WATER_RESOURCE_TYPE)
    return {m.id: (m.health_status, m.ml_confidence_score, m.ml_explainability) for m in q.all()}


def test_canonical_vocabulary():
    assert HEALTH_STATUSES == ("optimal", "warning", "critical")
    assert set(ANOMALY_STATUSES) < set(HEALTH_STATUSES)


def test_new_rows_default_to_optimal(db):
    db.add(ResourceMetric(resource_type="energy", region="R"))
    db.commit()
    assert db.query(ResourceMetric).one().health_status == HEALTH_OPTIMAL


def test_both_scorers_only_emit_canonical_statuses(db):
    seed_metrics(db)
    ScoringEngine().evaluate_health_scores(db)
    WaterIntelligenceEngine().analyze_water_usage(db)
    values = {s for s, _, _ in statuses(db).values()}
    assert values <= set(HEALTH_STATUSES), values
    assert "stable" not in values


def test_scoring_engine_does_not_overwrite_water_results(db):
    seed_metrics(db)
    WaterIntelligenceEngine().analyze_water_usage(db)
    water_before = statuses(db, "water")
    ScoringEngine().evaluate_health_scores(db)           # global run, as the daemon does it
    assert statuses(db, "water") == water_before
    ScoringEngine().evaluate_health_scores(db, WATER_RESOURCE_TYPE)   # explicit water: no-op
    assert statuses(db, "water") == water_before


def test_water_engine_does_not_touch_other_resources(db):
    seed_metrics(db)
    ScoringEngine().evaluate_health_scores(db)
    other_before = statuses(db, "other")
    WaterIntelligenceEngine().analyze_water_usage(db)
    assert statuses(db, "other") == other_before


def test_daemon_ordering_is_stable_across_repeated_cycles(db):
    seed_metrics(db)
    scorer, water = ScoringEngine(), WaterIntelligenceEngine()
    snapshots = []
    for _ in range(3):
        scorer.evaluate_health_scores(db)
        water.analyze_water_usage(db)
        snapshots.append(statuses(db))
    assert snapshots[0] == snapshots[1] == snapshots[2]


def test_water_burst_is_flagged_by_its_owner(db):
    seed_metrics(db)
    ScoringEngine().evaluate_health_scores(db)
    WaterIntelligenceEngine().analyze_water_usage(db)
    burst = db.query(ResourceMetric).filter(ResourceMetric.utilization_percentage == 140.0).one()
    assert burst.health_status in ANOMALY_STATUSES
    assert burst.ml_explainability  # explainability survived the global scorer


def test_seeder_uses_canonical_statuses(db):
    DataSeeder().seed_all(db)
    values = {m.health_status for m in db.query(ResourceMetric).all()}
    assert values and values <= set(HEALTH_STATUSES)


def test_legacy_stable_rows_are_healthy_for_api_filters(client, db):
    db.add(ResourceMetric(resource_type="energy", region="R", health_status="stable"))
    db.add(ResourceMetric(resource_type="energy", region="R", health_status="critical"))
    db.commit()
    live = client.get("/api/v1/stream").json()["live_alerts"]
    assert [m["health_status"] for m in live] == ["critical"]
