from datetime import datetime, timedelta
from src.models.metrics import Alert


def make(db, title, priority, minutes_ago=0, resolved=False):
    db.add(Alert(title=title, priority=priority, resource_type="Water", reason="r",
                 timestamp=datetime.utcnow() - timedelta(minutes=minutes_ago),
                 is_resolved=resolved))


def test_alerts_sorted_high_medium_low(client, db):
    # Inserted in an order that alphabetical sorting would get wrong
    make(db, "low-1", "Low", 1)
    make(db, "high-1", "High", 2)
    make(db, "medium-1", "Medium", 3)
    make(db, "high-2", "High", 4)
    make(db, "low-2", "Low", 5)
    db.commit()
    titles = [a["title"] for a in client.get("/api/v1/alerts").json()]
    assert titles == ["high-1", "high-2", "medium-1", "low-1", "low-2"]


def test_priority_strings_alone_would_sort_wrongly():
    # Documents the original bug: descending alphabetical order is Medium, Low, High
    assert sorted(["High", "Medium", "Low"], reverse=True) == ["Medium", "Low", "High"]


def test_resolved_alerts_still_excluded(client, db):
    make(db, "open-high", "High", 1)
    make(db, "closed-high", "High", 2, resolved=True)
    make(db, "open-low", "Low", 3)
    db.commit()
    titles = [a["title"] for a in client.get("/api/v1/alerts").json()]
    assert titles == ["open-high", "open-low"]


def test_unknown_priority_sorts_last_and_does_not_crash(client, db):
    make(db, "weird", "Urgent", 1)
    make(db, "low", "Low", 2)
    make(db, "high", "High", 3)
    db.commit()
    titles = [a["title"] for a in client.get("/api/v1/alerts").json()]
    assert titles == ["high", "low", "weird"]


def test_resolving_high_alert_leaves_correct_order(client, db):
    make(db, "high", "High", 1)
    make(db, "medium", "Medium", 2)
    make(db, "low", "Low", 3)
    db.commit()
    high_id = db.query(Alert).filter(Alert.title == "high").one().id
    assert client.post(f"/api/v1/alerts/{high_id}/resolve").status_code == 200
    assert [a["title"] for a in client.get("/api/v1/alerts").json()] == ["medium", "low"]
