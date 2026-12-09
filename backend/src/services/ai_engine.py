"""
Core AI scoring engine for anomaly detection and health assessment.
"""
import numpy as np
from sklearn.ensemble import IsolationForest
from sqlalchemy.orm import Session
from src.models.metrics import (
    ResourceMetric, HEALTH_OPTIMAL, HEALTH_WARNING, HEALTH_CRITICAL,
    ANOMALY_STATUSES, WATER_RESOURCE_TYPE,
)

class ScoringEngine:
    """
    Unified scoring engine that uses Isolation Forest to detect telemetry anomalies
    and calculate a health status index.
    """
    def __init__(self, contamination_rate: float = 0.05):
        # Isolation Forest for Anomaly Detection
        self.ml_model = IsolationForest(
            contamination=contamination_rate, random_state=42)

    def evaluate_health_scores(self, db: Session, resource_type: str | None = None):
        """
        Pulls recent telemetry from DB, fits the ML model to find anomalies,
        and assigns a global 0-100 health index score based on distances.
        """
        # Water rows are owned by WaterIntelligenceEngine (it adds confidence and
        # explainability); scoring them here would overwrite its results.
        if resource_type == WATER_RESOURCE_TYPE:
            return

        query = db.query(ResourceMetric)
        if resource_type:
            query = query.filter(ResourceMetric.resource_type == resource_type)
        else:
            query = query.filter(ResourceMetric.resource_type != WATER_RESOURCE_TYPE)

        metrics = query.order_by(
            ResourceMetric.timestamp.desc()).limit(1000).all()

        if len(metrics) < 10:
            return  # Need more data for ML

        # Extract features (Utilization & Cost)
        data_matrix = np.array(
            [[m.utilization_percentage, m.cost_per_unit] for m in metrics])

        # Fit & Predict anomalies (-1 for anomaly, 1 for normal)
        self.ml_model.fit(data_matrix)
        predictions = self.ml_model.predict(data_matrix)
        anomaly_scores = self.ml_model.decision_function(
            data_matrix)  # Lower score = more anomalous

        # Calculate Unified Health Index 0-100
        # Normalize decision function score
        min_score = np.min(anomaly_scores)
        max_score = np.max(anomaly_scores)

        for idx, metric in enumerate(metrics):
            # Normalization logic
            base_score = 100 * \
                (anomaly_scores[idx] - min_score) / \
                (max_score - min_score + 1e-9)

            # Penalize high utilization
            util_penalty = max(0, metric.utilization_percentage - 80) * 2

            final_health_index = np.clip(base_score - util_penalty, 0, 100)

            # Set state based on calculated index
            if final_health_index < 30 or predictions[idx] == -1:
                metric.health_status = HEALTH_CRITICAL
            elif final_health_index < 70:
                metric.health_status = HEALTH_WARNING
            else:
                metric.health_status = HEALTH_OPTIMAL

        db.commit()


from sqlalchemy import func

# Weight of a series' latest reading in the health index. Anything that is not an
# anomaly status (including legacy 'stable') counts as fully healthy.
HEALTH_WEIGHTS = {HEALTH_WARNING: 0.5, HEALTH_CRITICAL: 0.0}


def compute_health_index(db: Session) -> int:
    """
    Current-state health, 0-100: the mean health weight of the *latest* reading of every
    (resource_type, region) series (optimal = 1.0, warning = 0.5, critical = 0.0).

    Historical rows are deliberately ignored: the table grows continuously, so counting
    every flagged row would drive any long-running dataset to 0. An empty database is
    reported as fully healthy (100).
    """
    latest = db.query(
        ResourceMetric.health_status.label("health_status"),
        func.row_number().over(
            partition_by=(ResourceMetric.resource_type, ResourceMetric.region),
            order_by=(ResourceMetric.timestamp.desc(), ResourceMetric.id.desc()),
        ).label("rank"),
    ).subquery()
    statuses = [row[0] for row in db.query(latest.c.health_status).filter(latest.c.rank == 1).all()]
    if not statuses:
        return 100
    mean_weight = sum(HEALTH_WEIGHTS.get(status, 1.0) for status in statuses) / len(statuses)
    return int(round(100 * mean_weight))


def get_analytics_summary(db: Session):
    """
    Returns a high-level summary of resource intelligence metrics.
    """
    total_metrics = db.query(ResourceMetric).count()
    avg_utilization = db.query(
        func.avg(ResourceMetric.utilization_percentage)).scalar() or 0.0
    # All-time count of flagged readings (kept as-is for API compatibility).
    active_alerts = db.query(ResourceMetric).filter(
        ResourceMetric.health_status.in_(ANOMALY_STATUSES)).count()

    return {
        "total_metrics": total_metrics,
        "average_utilization": float(avg_utilization),
        "health_index": compute_health_index(db),
        "active_alerts_count": active_alerts,
        "status": "synchronized"
    }
