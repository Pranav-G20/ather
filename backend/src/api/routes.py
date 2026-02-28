from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from src.database import get_db
from src.models import schemas
from src.services.simulation import generate_simulation_data
from src.services.ai_engine import get_analytics_summary
from typing import List

router = APIRouter()

@router.post("/simulate", response_model=dict)
def trigger_simulation(request: schemas.SimulationRequest, db: Session = Depends(get_db)):
    """Generates synthetic historical and real-time data flow for the platform."""
    records_created = generate_simulation_data(
        db, 
        days=request.days, 
        data_points_per_day=request.data_points_per_day
    )
    return {"status": "success", "records_generated": records_created}

@router.get("/analytics/summary", response_model=schemas.AnalyticsSummary)
def get_summary(db: Session = Depends(get_db)):
    """Returns AI-driven real-time analytics summary."""
    return get_analytics_summary(db)

@router.get("/metrics", response_model=List[schemas.ResourceMetric])
def get_metrics(limit: int = 100, db: Session = Depends(get_db)):
    """Returns raw metrics for charting, sorted by latest timestamp."""
    from src.models.metrics import ResourceMetric
    return db.query(ResourceMetric).order_by(ResourceMetric.timestamp.desc()).limit(limit).all()

@router.get("/stream")
def get_stream(db: Session = Depends(get_db)):
    """Auto-wired unified endpoint for dashboard. Returns all data necessary in one call."""
    from src.models.metrics import ResourceMetric
    
    summary = get_analytics_summary(db)
    metrics = db.query(ResourceMetric).order_by(ResourceMetric.timestamp.desc()).limit(100).all()
    
    # Check ML flagged alerts
    alerts = db.query(ResourceMetric).filter(ResourceMetric.health_status.in_(['warning', 'critical'])).order_by(ResourceMetric.timestamp.desc()).limit(10).all()

    return {
        "status": "active",
        "summary": summary,
        "metrics": metrics,
        "live_alerts": alerts
    }
