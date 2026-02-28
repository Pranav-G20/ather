"""
API routes for water intelligence metrics, leak detection, and analytics.
"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from src.database import get_db
from src.models.metrics import ResourceMetric

router = APIRouter()

@router.get("/analytics")
def get_water_analytics(db: Session = Depends(get_db)):
    """
    Returns advanced water intelligence data including leaks, confidence scores,
    and explainable ML reasoning.
    """
    # Fetch latest water intelligence metrics
    metrics = db.query(ResourceMetric).filter(
        ResourceMetric.resource_type == 'water_usage'
    ).order_by(ResourceMetric.timestamp.desc()).limit(100).all()

    # Determine anomalies (warnings/criticals) for leaks and bursts
    anomalies = [m for m in metrics if m.health_status in ['warning', 'critical']]

    return {
        "status": "active",
        "domain": "Water Usage Intelligence",
        "total_readings": len(metrics),
        "recent_anomalies_detected": len(anomalies),
        "alerts_with_explainability": [
            {
                "region": a.region,
                "timestamp": a.timestamp,
                "utilization": a.utilization_percentage,
                "status": a.health_status,
                "ml_confidence_score": a.ml_confidence_score,
                "reason": a.ml_explainability
            } for a in anomalies[:10]
        ],
        "raw_telemetry": metrics
    }
