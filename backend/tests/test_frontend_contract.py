"""
The dashboard reads specific fields from the alerts and recommendations endpoints
(see fetchAlerts / fetchRecommendations in frontend/app.js). These tests pin those
backend responses so a rename on either side is caught.
"""
from datetime import datetime

from src.models.metrics import Alert, Recommendation

ALERT_FIELDS = {"id", "timestamp", "resource_type", "priority", "title", "reason"}
RECOMMENDATION_FIELDS = {"id", "nudge_category", "content", "peer_benchmark_comparison"}


def test_alerts_endpoint_provides_the_fields_the_alert_center_renders(client, db):
    db.add(Alert(title="Leak", priority="High", resource_type="Water", reason="flow", timestamp=datetime.utcnow()))
    db.commit()
    body = client.get("/api/v1/alerts").json()
    assert len(body) == 1
    assert ALERT_FIELDS <= set(body[0])


def test_alert_resolve_contract_matches_the_resolve_button(client, db):
    db.add(Alert(title="Leak", priority="High", resource_type="Water", reason="flow"))
    db.commit()
    alert_id = client.get("/api/v1/alerts").json()[0]["id"]
    resolved = client.post(f"/api/v1/alerts/{alert_id}/resolve")
    assert resolved.status_code == 200 and resolved.json()["status"] == "success"
    assert client.get("/api/v1/alerts").json() == []  # resolved alerts leave the Alert Center


def test_recommendations_endpoint_provides_the_fields_the_panel_renders(client, db):
    db.add(Recommendation(user_id="u", nudge_category="comparison", content="Use less water",
                          peer_benchmark_comparison=12.5))
    db.commit()
    body = client.get("/api/v1/cognitive/recommendations").json()
    assert RECOMMENDATION_FIELDS <= set(body[0])
    assert body[0]["content"] == "Use less water"
    # the field names the old frontend wrongly expected must not be required again
    assert "recommendation_text" not in body[0] and "potential_savings_gallons" not in body[0]


def test_recommendations_endpoint_is_empty_list_when_none_exist(client):
    assert client.get("/api/v1/cognitive/recommendations").json() == []
