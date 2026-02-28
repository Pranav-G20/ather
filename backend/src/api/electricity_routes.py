"""
API routes for electricity consumption and phantom load detection.
"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from src.database import get_db
from src.models.metrics import DeviceEnergyFingerprint

router = APIRouter()

@router.get("/disaggregation")
def get_energy_disaggregation(db: Session = Depends(get_db)):
    """
    Returns visual energy disaggregation insights, quantifying phantom loads 
    vs active consumption across various device fingerprints.
    """
    devices = (
        db.query(DeviceEnergyFingerprint)
        .order_by(DeviceEnergyFingerprint.timestamp.desc())
        .limit(200)
        .all()
    )

    total_phantom_waste = sum([
        d.waste_quantified_kwh for d in devices if d.operating_state == 'phantom_load'
    ])
    phantom_devices = [d for d in devices if d.operating_state == 'phantom_load']

    return {
        "status": "active",
        "domain": "Phantom Load Detection",
        "total_readings": len(devices),
        "total_quantified_waste_kwh": total_phantom_waste,
        "active_phantom_loads": [
            {
                "device_id": d.id,
                "region": d.region,
                "type": d.device_type,
                "waste_kwh": d.waste_quantified_kwh,
                "is_off_peak": d.is_off_peak,
                "reason": d.ml_explainability,
                "confidence": d.ml_confidence_score
            } for d in phantom_devices[:10]
        ],
        "raw_fingerprints": devices
    }
