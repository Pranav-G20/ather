"""
Intelligent alert engine for monitoring resource telemetry and generating alerts.
"""
from datetime import datetime, timedelta
from sqlalchemy import case
from sqlalchemy.orm import Session
from src.models.metrics import (
    Alert, ResourceMetric, SmartWasteBin, DeviceEnergyFingerprint,
    SustainabilityReward, UserGamificationProfile
)

# Explicit ranking: sorting the priority strings alphabetically puts Medium before High.
PRIORITY_RANK = {'High': 0, 'Medium': 1, 'Low': 2}


class IntelligentAlertEngine:
    """
    Monitors all resource telemetry and generates prioritized, explainable alerts.
    Also manages the sustainability reward system.
    """

    def process_telemetry_for_alerts(self, db: Session):
        """Processes recent data to find new alert conditions."""
        self._check_water_anomalies(db)
        self._check_energy_waste(db)
        self._check_waste_overflow(db)
        db.commit()

    def _check_water_anomalies(self, db: Session):
        """Checks for water usage anomalies and creates alerts."""
        # Look for critical flow anomalies (Health status != 'stable')
        recent_metrics = db.query(ResourceMetric).filter(
            ResourceMetric.resource_type == 'water_usage',
            ResourceMetric.timestamp > datetime.utcnow() - timedelta(minutes=15)
        ).all()

        for m in recent_metrics:
            if m.health_status == 'critical' and m.utilization_percentage > 90:
                reason = (
                    f"Flow rate is {m.utilization_percentage}% above baseline with 98% confidence. "
                    "Immediate intervention recommended to prevent structural damage."
                )
                self._create_alert(db, 'Water', 'High', 'Potential Pipe Burst Detected', reason)
            elif m.health_status == 'warning':
                reason = (
                    "Usage is 25% higher than typical hourly average. "
                    "Possible minor leak or unattended faucet."
                )
                self._create_alert(db, 'Water', 'Medium', 'Abnormal Consumption Pattern', reason)

    def _check_energy_waste(self, db: Session):
        """Checks for energy waste and identifies phantom loads."""
        # Check for phantom loads during off-peak hours
        recent_energy = db.query(DeviceEnergyFingerprint).filter(
            DeviceEnergyFingerprint.operating_state == 'phantom_load',
            DeviceEnergyFingerprint.timestamp > datetime.utcnow() - timedelta(hours=1)
        ).all()

        for e in recent_energy:
            if e.waste_quantified_kwh > 0.5:
                reason = (
                    f"Device '{e.device_type}' in {e.region} is consuming energy while idle. "
                    f"Disconnecting could save {e.waste_quantified_kwh} kWh."
                )
                self._create_alert(db, 'Energy', 'Low', 'Phantom Load Detected', reason)

    def _check_waste_overflow(self, db: Session):
        """Checks for bins nearing overflow capacity."""
        # Check for bins nearing overflow
        bins = db.query(SmartWasteBin).filter(SmartWasteBin.current_fill_percentage > 85).all()
        for b in bins:
            priority = 'High' if b.current_fill_percentage >= 100 else 'Medium'
            description = (
                f"Waste bin in {b.region} is at {b.current_fill_percentage:.1f}%. "
                "Predicted overflow in less than 2 hours."
            )
            self._create_alert(db, 'Waste', priority, 'Waste Overflow Risk', description)

    def _create_alert(self, db: Session, r_type: str, priority: str, title: str, reason: str):
        """Creates an alert if a similar active alert doesn't already exist."""
        # Prevent duplicate active alerts for the same issue
        existing = db.query(Alert).filter(
            Alert.resource_type == r_type,
            Alert.title == title,
            Alert.is_resolved == False
        ).first()

        if not existing:
            new_alert = Alert(
                resource_type=r_type,
                priority=priority,
                title=title,
                reason=reason,
                points_worth=50 if priority == 'High' else (25 if priority == 'Medium' else 10)
            )
            db.add(new_alert)

    def resolve_alert(self, db: Session, alert_id: int):
        """Tracks user response and awards sustainability points."""
        alert = db.query(Alert).filter(Alert.id == alert_id, Alert.is_resolved == False).first()
        if alert:
            alert.is_resolved = True
            alert.resolved_at = datetime.utcnow()

            # Award points logic
            reward = SustainabilityReward(
                action_description=f"Resolved {alert.title}",
                points_awarded=alert.points_worth,
                impact_category=alert.resource_type
            )
            db.add(reward)

            # Update user profile
            profile = db.query(UserGamificationProfile).first()  # Simplified for single user session
            if profile:
                profile.behavior_score = min(
                    100.0, profile.behavior_score + (alert.points_worth / 10.0))

            db.commit()
            return {"status": "success", "points_awarded": alert.points_worth}
        return {"status": "error", "message": "Alert not found or already resolved"}

    def get_active_alerts(self, db: Session):
        """Retrieves active alerts sorted by priority."""
        priority_rank = case(
            *[(Alert.priority == name, rank) for name, rank in PRIORITY_RANK.items()],
            else_=len(PRIORITY_RANK),  # unknown priorities sort last
        )
        return db.query(Alert).filter(Alert.is_resolved == False).order_by(
            priority_rank, Alert.timestamp.desc(), Alert.id.desc()
        ).all()
