"""
API routes for waste logistics and route optimization dashboard.
"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from src.database import get_db
from src.services.logistics_engine import LogisticsOptimizationEngine

router = APIRouter()
engine = LogisticsOptimizationEngine()

@router.get("")
def get_logistics_dashboard(db: Session = Depends(get_db)):
    """
    Returns the real-time Waste Distribution array across all Smart Bins,
    and dynamically calculates the Before/After ML route optimization efficiency.
    """
    return engine.get_logistics_dashboard(db)
