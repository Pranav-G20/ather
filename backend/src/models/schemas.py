"""
Pydantic schemas for data validation and API response serialization.
"""
from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel

class ResourceMetricBase(BaseModel):
    """Base schema for resource metrics."""
    resource_type: str
    region: str
    utilization_percentage: float
    cost_per_unit: float
    health_status: str
    ml_confidence_score: float = 1.0
    ml_explainability: Optional[str] = None

class ResourceMetricCreate(ResourceMetricBase):
    """Schema for creating a new resource metric."""
    pass

class ResourceMetric(ResourceMetricBase):
    """Schema for resource metric response."""
    id: int
    timestamp: datetime

    class Config:
        """Pydantic config."""
        from_attributes = True

class AnalyticsSummary(BaseModel):
    """Schema for analytics summary data."""
    total_metrics: int
    average_utilization: float
    critical_alerts: int
    predicted_trend: str

class SimulationRequest(BaseModel):
    """Schema for a data simulation request."""
    days: int = 7
    data_points_per_day: int = 24

class GamificationProfileOut(BaseModel):
    """Schema for user gamification profile response."""
    user_id: str
    behavior_score: float
    current_streak_days: int
    level: int
    badges: List[str]

    class Config:
        """Pydantic config."""
        from_attributes = True

class RecommendationOut(BaseModel):
    """Schema for recommendation response."""
    id: int
    timestamp: datetime
    nudge_category: str
    content: str
    peer_benchmark_comparison: float
    user_response: int

    class Config:
        """Pydantic config."""
        from_attributes = True

class DeviceFingerprintOut(BaseModel):
    """Schema for device energy fingerprint response."""
    id: int
    region: str
    device_type: str
    timestamp: datetime
    consumption_kwh: float
    is_off_peak: bool
    operating_state: str
    waste_quantified_kwh: float
    ml_confidence_score: float
    ml_explainability: Optional[str]

    class Config:
        """Pydantic config."""
        from_attributes = True

class SmartWasteBinOut(BaseModel):
    """Schema for smart waste bin response."""
    id: int
    region: str
    waste_category: str
    current_fill_percentage: float
    predicted_overflow_time: Optional[datetime]
    requires_pickup: bool
    average_cv_confidence: float

    class Config:
        """Pydantic config."""
        from_attributes = True
