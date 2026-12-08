"""
Electricity intelligence engine for analyzing device energy fingerprints and identifying waste.
"""
from datetime import datetime
import numpy as np
import pandas as pd
from sqlalchemy import update
from sqlalchemy.orm import Session
from sklearn.cluster import KMeans
from src.models.metrics import DeviceEnergyFingerprint
from src import settings

class ElectricityIntelligenceEngine:
    """
    Analyzes device-level energy consumption to classify operating states and detect phantom loads.
    """
    def __init__(self):
        # Using KMeans to cluster consumption into Operating States (Idle, Active, Phantom)
        self.clustering_model = KMeans(n_clusters=3, random_state=42, n_init=10)

    def analyze_device_fingerprints(self, db: Session):
        """
        Analyzes disaggregated device energy fingerprints to classify states,
        quantify phantom energy waste, compute confidence, and provide explainability.

        Only the most recent `ANALYSIS_WINDOW_ROWS` readings are loaded (as plain columns,
        not ORM objects) and all results are written back with one bulk UPDATE by primary
        key, instead of one SELECT per row.
        """
        rows = db.query(
            DeviceEnergyFingerprint.id,
            DeviceEnergyFingerprint.device_type,
            DeviceEnergyFingerprint.consumption_kwh,
            DeviceEnergyFingerprint.timestamp,
        ).order_by(
            DeviceEnergyFingerprint.timestamp.desc(), DeviceEnergyFingerprint.id.desc()
        ).limit(settings.ANALYSIS_WINDOW_ROWS).all()
        rows.reverse()  # chronological order, as the clustering expects

        if len(rows) < 30:  # Need sufficient points to cluster
            return

        df = pd.DataFrame(
            [tuple(r) for r in rows],
            columns=['id', 'device_type', 'consumption_kwh', 'timestamp'],
        )

        updates = []

        # Analyze device types independently
        for d_type in df['device_type'].unique():
            subset = df[df['device_type'] == d_type]
            if len(subset) < 10:
                continue

            x_data = subset[['consumption_kwh']].values

            # Predict clusters
            self.clustering_model.fit(x_data)
            clusters = self.clustering_model.predict(x_data)

            # Order clusters by their centers to assign logical states
            centers = self.clustering_model.cluster_centers_.flatten()
            sorted_indices = np.argsort(centers)

            # Lowest = Idle, Mid = Phantom (or low active), High = Active
            # If lowest center is > 0, it means the device never truly shuts off (Phantom)
            idle_idx = sorted_indices[0]
            phantom_idx = sorted_indices[1]
            active_idx = sorted_indices[2]

            lowest_center = centers[idle_idx]

            for row_id, consumption, ts, cluster in zip(
                    subset['id'], subset['consumption_kwh'], subset['timestamp'], clusters):

                # Peak / Off-Peak determination (Assuming Off-Peak is 10 PM to 6 AM)
                hour = ts.hour
                is_off_peak = bool(hour >= 22 or hour <= 6)
                consumption = float(consumption)

                change = {'id': int(row_id), 'is_off_peak': is_off_peak}

                # State Logic
                if cluster == active_idx:
                    change.update(
                        operating_state='active',
                        waste_quantified_kwh=0.0,
                        ml_explainability="Normal active operating behavior.",
                        ml_confidence_score=0.95,
                    )

                elif cluster == idle_idx:
                    # Arbitrary threshold for 'true zero' vs 'phantom'
                    if lowest_center > 0.5 and is_off_peak:
                        change.update(
                            operating_state='phantom_load',
                            waste_quantified_kwh=consumption,
                            ml_explainability=(
                                f"Device is 'off' but drawing {consumption:.2f} kWh "
                                "during off-peak hours."
                            ),
                            ml_confidence_score=0.88,
                        )
                    else:
                        change.update(
                            operating_state='idle',
                            waste_quantified_kwh=0.0,
                            ml_explainability="Device successfully sleeping/idling.",
                            ml_confidence_score=0.90,
                        )

                elif cluster == phantom_idx:
                    if is_off_peak:
                        change.update(
                            operating_state='phantom_load',
                            waste_quantified_kwh=consumption,
                            ml_explainability=(
                                "Medium load detected during off-peak hours. Expected idle state."
                            ),
                            ml_confidence_score=0.82,
                        )
                    else:
                        change.update(
                            operating_state='active',
                            waste_quantified_kwh=0.0,
                            ml_explainability="Low-power active operation.",
                            ml_confidence_score=0.75,
                        )

                # Same as before: a row is only changed when one of the branches matched.
                if 'operating_state' in change:
                    updates.append(change)

        if updates:
            # One executemany UPDATE ... WHERE id = ? (works on SQLite)
            db.execute(update(DeviceEnergyFingerprint), updates)
        db.commit()
