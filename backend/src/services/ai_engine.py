"""
Core AI scoring engine for anomaly detection and health assessment.
"""
import numpy as np
from sklearn.ensemble import IsolationForest
from sqlalchemy.orm import Session
from src.models.metrics import ResourceMetric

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
        query = db.query(ResourceMetric)
        if resource_type:
            query = query.filter(ResourceMetric.resource_type == resource_type)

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
                metric.health_status = 'critical'
            elif final_health_index < 70:
                metric.health_status = 'warning'
            else:
                metric.health_status = 'optimal'

        db.commit()


from sqlalchemy import func

def get_analytics_summary(db: Session):
    """
    Returns a high-level summary of resource intelligence metrics.
    """
    total_metrics = db.query(ResourceMetric).count()
    avg_utilization = db.query(
        func.avg(ResourceMetric.utilization_percentage)).scalar() or 0.0
    active_alerts = db.query(ResourceMetric).filter(
        ResourceMetric.health_status.in_(['warning', 'critical'])).count()

    return {
        "total_metrics": total_metrics,
        "average_utilization": float(avg_utilization),
        "health_index": 100 - (active_alerts * 5) if total_metrics > 0 else 100,
        "active_alerts_count": active_alerts,
        "status": "synchronized"
    }
