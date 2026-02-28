"""
API routes for sustainability metrics and AI-driven projections.
"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from src.database import get_db
from src.services.sustainability_engine import SustainabilityAnalyticsEngine

router = APIRouter()
engine = SustainabilityAnalyticsEngine()


@router.get("")
def get_sustainability_metrics(db: Session = Depends(get_db)):
    """
    Returns dynamically computed energy waste, financial loss, carbon footprint
    and AI-driven Before/After savings projections.
    """
    return engine.compute_sustainability_metrics(db)
