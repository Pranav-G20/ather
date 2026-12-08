"""
API routes for cognitive data processing and user gamification profiles.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from src.database import get_db
from src.services.cognitive_engine import CognitiveEngine
from src.models.schemas import GamificationProfileOut, RecommendationOut
from src.models.metrics import Recommendation, UserGamificationProfile

router = APIRouter()
engine = CognitiveEngine()


@router.get("/recommendations")
def get_recommendations(db: Session = Depends(get_db)):
    """General recommendations for all users / anonymous."""
    from src.models.metrics import Recommendation
    return db.query(Recommendation).limit(10).all()

@router.get("/profile/{user_id}", response_model=GamificationProfileOut)
def get_user_profile(user_id: str, db: Session = Depends(get_db)):
    """Fetches a user's gamified profile, streaks, and current level."""
    exists = db.query(UserGamificationProfile.id).filter(
        UserGamificationProfile.user_id == user_id
    ).first()
    if exists is None:
        # Reading a profile must not create one as a side effect.
        raise HTTPException(status_code=404, detail=f"Profile '{user_id}' not found")
    return engine.evaluate_user_behavior(db, user_id)


@router.get("/recommendations/{user_id}", response_model=RecommendationOut)
def get_daily_recommendation(user_id: str, db: Session = Depends(get_db)):
    """Generates a personalized insight/nudge based on behavior and peer benchmarks."""
    return engine.generate_recommendation(db, user_id)


@router.post("/recommendations/{user_id}/{rec_id}/feedback")
def submit_recommendation_feedback(
    user_id: str, rec_id: int, response: int, db: Session = Depends(get_db)
):
    """
    User feedback loop. 
    response = 1 (helpful), -1 (dismissed/not helpful)
    """
    rec = db.query(Recommendation).filter(
        Recommendation.id == rec_id,
        Recommendation.user_id == user_id
    ).first()

    if rec:
        rec.user_response = response
        db.commit()
        return {"status": "feedback logged, engine will adapt to future nudges"}
    return {"status": "recommendation not found"}
