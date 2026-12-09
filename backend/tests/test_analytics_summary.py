from datetime import datetime, timedelta

from src.models.metrics import ResourceMetric

SUMMARY_KEYS = {"total_metrics", "average_utilization", "health_index", "active_alerts_count", "status"}


def add_metric(db, status, util=50.0, rtype="energy", region="R", ts=None):
    db.add(ResourceMetric(resource_type=rtype, region=region, utilization_percentage=util,
                          cost_per_unit=0.1, health_status=status,
                          **({"timestamp": ts} if ts else {})))


def test_summary_empty_database_returns_200(client):
    r = client.get("/api/v1/analytics/summary")
    assert r.status_code == 200
    body = r.json()
    assert set(body) == SUMMARY_KEYS
    assert body["total_metrics"] == 0
    assert body["health_index"] == 100
    assert body["status"] == "synchronized"


def health_index(client):
    return client.get("/api/v1/analytics/summary").json()["health_index"]


def test_summary_with_data(client, db):
    add_metric(db, "optimal", 40.0, region="A")
    add_metric(db, "warning", 60.0, region="B")
    add_metric(db, "critical", 80.0, region="C")
    db.commit()
    body = client.get("/api/v1/analytics/summary").json()
    assert body["total_metrics"] == 3
    assert body["active_alerts_count"] == 2  # all-time flagged rows, unchanged semantics
    assert body["average_utilization"] == 60.0
    assert body["health_index"] == 50  # (1.0 + 0.5 + 0.0) / 3 series


def test_health_index_all_optimal_is_100(client, db):
    for region in "ABC":
        add_metric(db, "optimal", region=region)
    db.commit()
    assert health_index(client) == 100


def test_health_index_all_warning_is_50(client, db):
    for region in "ABCD":
        add_metric(db, "warning", region=region)
    db.commit()
    assert health_index(client) == 50


def test_health_index_all_critical_is_0(client, db):
    for region in "ABCD":
        add_metric(db, "critical", region=region)
    db.commit()
    assert health_index(client) == 0


def test_health_index_mixed_series_is_weighted_mean(client, db):
    # 2 optimal + 2 warning -> 75 ; adding 4 critical series -> (2 + 1 + 0) / 8 = 37.5
    for region in ("A", "B"):
        add_metric(db, "optimal", region=region)
    for region in ("C", "D"):
        add_metric(db, "warning", region=region)
    db.commit()
    assert health_index(client) == 75


def test_health_index_ignores_history_and_uses_latest_reading_per_series(client, db):
    now = datetime(2026, 12, 8, 12, 0, 0)
    for i in range(200):  # a long history of critical readings...
        add_metric(db, "critical", region="A", ts=now - timedelta(hours=10 + i))
    add_metric(db, "optimal", region="A", ts=now)  # ...but the series is healthy right now
    db.commit()
    body = client.get("/api/v1/analytics/summary").json()
    assert body["active_alerts_count"] == 200
    assert body["health_index"] == 100  # the old formula clamped this to 0


def test_health_index_series_are_per_resource_type_and_region(client, db):
    now = datetime(2026, 12, 8, 12, 0, 0)
    add_metric(db, "critical", rtype="energy", region="A", ts=now)
    add_metric(db, "optimal", rtype="water_usage", region="A", ts=now)  # same region, other type
    db.commit()
    assert health_index(client) == 50


def test_health_index_treats_legacy_stable_as_healthy(client, db):
    add_metric(db, "stable", region="A")
    db.commit()
    assert health_index(client) == 100


def test_health_index_stays_within_bounds_on_a_large_flagged_dataset(client, db):
    for i in range(300):
        add_metric(db, "critical", region=f"R{i % 3}", ts=datetime(2026, 12, 8) + timedelta(minutes=i))
    db.commit()
    assert 0 <= health_index(client) <= 100


def test_stream_summary_has_same_contract(client, db):
    add_metric(db, "warning")
    db.commit()
    stream = client.get("/api/v1/stream").json()
    assert set(stream["summary"]) == SUMMARY_KEYS
    assert stream["summary"] == client.get("/api/v1/analytics/summary").json()
