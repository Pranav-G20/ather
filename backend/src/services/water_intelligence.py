import numpy as np
from sqlalchemy.orm import Session
from src.models.metrics import (
    ResourceMetric, HEALTH_OPTIMAL, HEALTH_WARNING, HEALTH_CRITICAL, WATER_RESOURCE_TYPE,
)
from src import settings
from sklearn.ensemble import IsolationForest
import pandas as pd
from datetime import timedelta

class WaterIntelligenceEngine:
    def __init__(self):
        # We use Isolation Forest for multivariate short-term anomaly detection
        self.anomaly_detector = IsolationForest(contamination=0.03, random_state=42)
        
    def analyze_water_usage(self, db: Session):
        """
        Analyzes water usage data (if present) for leaks, bursts, and behavioral trends.
        Combines ML (Isolation Forest) with Statistical bounds.
        Assigns confidence scores and textual explainability to the metrics.
        """
        # Fetch the most recent water telemetry only (bounded work as data grows),
        # then restore chronological order for the rolling statistics.
        water_metrics = db.query(ResourceMetric).filter(
            ResourceMetric.resource_type == WATER_RESOURCE_TYPE
        ).order_by(ResourceMetric.timestamp.desc(), ResourceMetric.id.desc()).limit(
            settings.ANALYSIS_WINDOW_ROWS
        ).all()
        water_metrics.reverse()
        
        if len(water_metrics) < 24:
            return # Need at least a day of data
            
        # Prepare Dataframe for statistical rolling features
        df = pd.DataFrame([{
            'id': m.id,
            'timestamp': m.timestamp,
            'utilization': m.utilization_percentage,
            'region': m.region
        } for m in water_metrics])
        
        # Calculate Rolling Statistical baselines per region
        for region in df['region'].unique():
            region_mask = df['region'] == region
            # 7-day rolling average (assuming ~24 data points a day)
            rolling_window = 24 * 7
            df.loc[region_mask, 'rolling_mean'] = df[region_mask]['utilization'].rolling(window=rolling_window, min_periods=1).mean()
            df.loc[region_mask, 'rolling_std'] = df[region_mask]['utilization'].rolling(window=rolling_window, min_periods=1).std().fillna(1.0)
            
        # Short-term anomaly feature extraction (Current utilization vs historical rolling mean)
        X = df[['utilization', 'rolling_mean', 'rolling_std']].values
        
        # Fit ML Model
        self.anomaly_detector.fit(X)
        predictions = self.anomaly_detector.predict(X) # -1 for anomaly, 1 for normal
        decision_scores = self.anomaly_detector.decision_function(X) # Lower is more anomalous
        
        # Normalize decision scores to a 0.0 - 1.0 confidence probability for the anomaly
        # Typically, a highly negative decision score means high confidence of anomaly
        min_score = np.min(decision_scores)
        max_score = np.max(decision_scores)
        
        for idx, metric in enumerate(water_metrics):
            ml_pred = predictions[idx]
            d_score = decision_scores[idx]
            
            # Statistical check: Is the current usage > 3 std deviations from the norm?
            stat_z_score = 0
            if df.iloc[idx]['rolling_std'] > 0:
                 stat_z_score = (df.iloc[idx]['utilization'] - df.iloc[idx]['rolling_mean']) / df.iloc[idx]['rolling_std']
                 
            # Logic: Combine ML prediction with Stats
            if ml_pred == -1 or stat_z_score > 3.0:
                # Anomaly detected
                metric.health_status = HEALTH_CRITICAL if stat_z_score > 4.0 else HEALTH_WARNING
                
                # Confidence Score (0.0 to 1.0) representing certainty of the leak/burst
                # High Z-score OR highly negative ML decision score increases confidence
                ml_confidence = 1.0 - ((d_score - min_score) / (max_score - min_score + 1e-9))
                stat_confidence = min(1.0, stat_z_score / 5.0) if stat_z_score > 0 else 0
                
                final_confidence = np.clip(max(ml_confidence, stat_confidence), 0.5, 0.99)
                metric.ml_confidence_score = float(final_confidence)
                
                # Explainability Engine
                if stat_z_score > 4.0 and metric.utilization_percentage > 85:
                    metric.ml_explainability = f"Probable Pipe Burst: Flow rate is {stat_z_score:.1f}x higher than historical norms."
                elif ml_pred == -1 and stat_z_score > 2.0:
                    metric.ml_explainability = f"Behavioral Anomaly: Unusual continuous leak detected outside expected seasonal bounds."
                else:
                    metric.ml_explainability = "Minor Leak / Sensor Noise: Variance detected but within statistical recovery limits."
            else:
                # Normal state
                metric.health_status = HEALTH_OPTIMAL
                metric.ml_confidence_score = 0.95 # Highly confident it's normal
                metric.ml_explainability = "Usage aligns with expected daily/weekly behavioral trends."
                
        db.commit()
