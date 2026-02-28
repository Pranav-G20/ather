"""
API routes for managing and resolving intelligent alerts.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from src.database import get_db
from src.services.alert_engine import IntelligentAlertEngine
from src.models.metrics import SustainabilityReward

router = APIRouter()
engine = IntelligentAlertEngine()

@router.get("")
def list_active_alerts(db: Session = Depends(get_db)):
    """Fetch all active, prioritized alerts."""
    alerts = engine.get_active_alerts(db)
    return alerts

@router.post("/{alert_id}/resolve")
def resolve_alert(alert_id: int, db: Session = Depends(get_db)):
    """Acknowledge and resolve an alert, awarding sustainability points."""
    result = engine.resolve_alert(db, alert_id)
    if result["status"] == "error":
        raise HTTPException(status_code=404, detail=result["message"])
    return result

@router.get("/rewards")
def get_sustainability_rewards(db: Session = Depends(get_db)):
    """Fetch history of sustainability rewards awarded."""
    return db.query(SustainabilityReward).order_by(SustainabilityReward.timestamp.desc()).all()
