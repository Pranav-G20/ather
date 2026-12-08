import pytest
from src.models.metrics import UserGamificationProfile
from src.models.schemas import GamificationProfileOut


def add_profile(db, user_id="u1", badges='["Early Adopter", "Water Saver"]'):
    db.add(UserGamificationProfile(user_id=user_id, badges=badges, behavior_score=75.0, level=2))
    db.commit()


def test_root_cause_badges_json_string_is_parsed(db):
    """The DB stores badges as a JSON string; the response schema needs a list."""
    add_profile(db)
    profile = db.query(UserGamificationProfile).one()
    assert isinstance(profile.badges, str)
    assert GamificationProfileOut.model_validate(profile).badges == ["Early Adopter", "Water Saver"]


def test_existing_profile_returns_200(client, db):
    add_profile(db)
    r = client.get("/api/v1/cognitive/profile/u1")
    assert r.status_code == 200
    body = r.json()
    assert body["user_id"] == "u1"
    assert body["badges"] == ["Early Adopter", "Water Saver"]
    assert isinstance(body["behavior_score"], float)


@pytest.mark.parametrize("stored", ["[]", "", "not json", '{"a": 1}'])
def test_legacy_or_malformed_badges_do_not_break_the_endpoint(client, db, stored):
    add_profile(db, badges=stored)
    r = client.get("/api/v1/cognitive/profile/u1")
    assert r.status_code == 200
    assert r.json()["badges"] == []


def test_missing_profile_returns_404_and_is_not_created(client, db):
    r = client.get("/api/v1/cognitive/profile/ghost")
    assert r.status_code == 404
    assert db.query(UserGamificationProfile).count() == 0


def test_stored_representation_is_unchanged(client, db):
    add_profile(db)
    client.get("/api/v1/cognitive/profile/u1")
    db.expire_all()
    assert db.query(UserGamificationProfile).one().badges == '["Early Adopter", "Water Saver"]'


def test_recommendation_endpoint_still_works(client, db):
    add_profile(db)
    r = client.get("/api/v1/cognitive/recommendations/u1")
    assert r.status_code == 200
    assert {"id", "content", "nudge_category"} <= set(r.json())
