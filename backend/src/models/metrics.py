"""
Database models for resource intelligence metrics, gamification, and alerts.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, Float, DateTime, Boolean
from sqlalchemy.orm import declarative_base

Base = declarative_base()

# Canonical ResourceMetric.health_status vocabulary. Ownership of updates:
#   - water_usage rows -> WaterIntelligenceEngine
#   - every other resource type -> ScoringEngine
# Legacy rows may still hold 'stable'; readers treat anything that is not an
# anomaly status as healthy.
HEALTH_OPTIMAL = 'optimal'
HEALTH_WARNING = 'warning'
HEALTH_CRITICAL = 'critical'
HEALTH_STATUSES = (HEALTH_OPTIMAL, HEALTH_WARNING, HEALTH_CRITICAL)
ANOMALY_STATUSES = (HEALTH_WARNING, HEALTH_CRITICAL)
WATER_RESOURCE_TYPE = 'water_usage'

class ResourceMetric(Base):
    """
    Core resource telemetry model (Water, Energy, etc.) with ML fields.
    """
    __tablename__ = "resource_metrics"

    id = Column(Integer, primary_key=True, index=True)
    timestamp = Column(DateTime, default=datetime.utcnow, index=True)
    resource_type = Column(String, index=True)
    region = Column(String, index=True)
    utilization_percentage = Column(Float, default=0.0)
    cost_per_unit = Column(Float, default=0.0)
    health_status = Column(String, default=HEALTH_OPTIMAL)

    # ML Explainability Fields (Specifically added for Water/Advanced metrics)
    ml_confidence_score = Column(Float, default=1.0)  # 0.0 to 1.0 probability
    ml_explainability = Column(String, nullable=True)  # Textual reasoning for the score

class UserGamificationProfile(Base):
    """Tracks habit scoring, current streaks, and levels for gamification."""
    __tablename__ = "user_gamification"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String, unique=True, index=True)  # E.g., 'user-123'
    behavior_score = Column(Float, default=50.0)  # Adaptive 0-100 habit score
    current_streak_days = Column(Integer, default=0)
    level = Column(Integer, default=1)
    badges = Column(String, default="[]")  # JSON string array

class Recommendation(Base):
    """Tracks personalized recommendations and the user response wrapper."""
    __tablename__ = "recommendations"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String, index=True)
    timestamp = Column(DateTime, default=datetime.utcnow)
    nudge_category = Column(String)  # 'leak', 'efficiency', 'comparison'
    content = Column(String)
    peer_benchmark_comparison = Column(Float)  # +/- % against anonymous peers
    user_response = Column(Integer, default=0)  # 1=helpful, -1=dismissed, 0=pending

class DeviceEnergyFingerprint(Base):
    """Tracks disaggregated device-level energy consumption and phantom loads."""
    __tablename__ = "device_fingerprints"

    id = Column(Integer, primary_key=True, index=True)
    region = Column(String, index=True)  # E.g., 'facility-alpha'
    device_type = Column(String, index=True)  # E.g., 'HVAC', 'Lighting', 'Server_Rack'
    timestamp = Column(DateTime, default=datetime.utcnow)

    # Consumption metrics in kWh (scaled for simulation)
    consumption_kwh = Column(Float, default=0.0)

    # ML Classifications
    is_off_peak = Column(Boolean, default=False)
    operating_state = Column(String)  # 'idle', 'active', 'phantom_load'
    waste_quantified_kwh = Column(Float, default=0.0)  # Estimated wasted energy

    # Explainability
    ml_confidence_score = Column(Float, default=1.0)
    ml_explainability = Column(String, nullable=True)

class SmartWasteBin(Base):
    """Tracks physical waste bins, fill levels, and optimal pickup routing."""
    __tablename__ = "smart_waste_bins"

    id = Column(Integer, primary_key=True, index=True)
    region = Column(String, index=True)  # E.g., 'cafeteria-north'
    waste_category = Column(String, index=True)  # E.g., 'Recyclable', 'Biodegradable'
    last_emptied = Column(DateTime, default=datetime.utcnow)

    # Fill Level (0.0 to 100.0)
    current_fill_percentage = Column(Float, default=0.0)

    # ML Logistics Predictions
    predicted_overflow_time = Column(DateTime, nullable=True)
    requires_pickup = Column(Boolean, default=False)

    # Confidence from the CV Engine driving this bin's fills
    average_cv_confidence = Column(Float, default=1.0)

class Alert(Base):
    """Intelligent Alerts with priority, explainability, and response tracking."""
    __tablename__ = "alerts"

    id = Column(Integer, primary_key=True, index=True)
    timestamp = Column(DateTime, default=datetime.utcnow)
    resource_type = Column(String, index=True)  # 'Water', 'Energy', 'Waste', 'System'
    priority = Column(String)  # 'Low', 'Medium', 'High'
    title = Column(String)
    reason = Column(String)  # Explainability: why was it triggered?
    is_resolved = Column(Boolean, default=False)
    resolved_at = Column(DateTime, nullable=True)
    points_worth = Column(Integer, default=10)  # Reward if resolved promptly

class SustainabilityReward(Base):
    """Logs rewards given to users for sustainable actions."""
    __tablename__ = "sustainability_rewards"

    id = Column(Integer, primary_key=True, index=True)
    timestamp = Column(DateTime, default=datetime.utcnow)
    action_description = Column(String)
    points_awarded = Column(Integer)
    impact_category = Column(String)  # 'Co2', 'Water', 'Finance'

