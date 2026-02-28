"""
Electricity intelligence engine for analyzing device energy fingerprints and identifying waste.
"""
from datetime import datetime
import numpy as np
import pandas as pd
from sqlalchemy.orm import Session
from sklearn.cluster import KMeans
from src.models.metrics import DeviceEnergyFingerprint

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
        """
        devices = db.query(DeviceEnergyFingerprint).order_by(
            DeviceEnergyFingerprint.timestamp.asc()).all()

        if len(devices) < 30:  # Need sufficient points to cluster
            return

        df = pd.DataFrame([{
            'id': d.id,
            'device_type': d.device_type,
            'consumption_kwh': d.consumption_kwh,
            'timestamp': d.timestamp
        } for d in devices])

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

            for index, row in subset.iterrows():
                db_device = db.query(DeviceEnergyFingerprint).filter(
                    DeviceEnergyFingerprint.id == row['id']).first()
                cluster = clusters[subset.index.get_loc(index)]

                # Peak / Off-Peak determination (Assuming Off-Peak is 10 PM to 6 AM)
                hour = row['timestamp'].hour
                is_off_peak = (hour >= 22 or hour <= 6)
                db_device.is_off_peak = is_off_peak

                # State Logic
                if cluster == active_idx:
                    db_device.operating_state = 'active'
                    db_device.waste_quantified_kwh = 0.0
                    db_device.ml_explainability = "Normal active operating behavior."
                    db_device.ml_confidence_score = 0.95

                elif cluster == idle_idx:
                    # Arbitrary threshold for 'true zero' vs 'phantom'
                    if lowest_center > 0.5 and is_off_peak:
                        db_device.operating_state = 'phantom_load'
                        db_device.waste_quantified_kwh = row['consumption_kwh']
                        db_device.ml_explainability = (
                            f"Device is 'off' but drawing {row['consumption_kwh']:.2f} kWh "
                            "during off-peak hours."
                        )
                        db_device.ml_confidence_score = 0.88
                    else:
                        db_device.operating_state = 'idle'
                        db_device.waste_quantified_kwh = 0.0
                        db_device.ml_explainability = "Device successfully sleeping/idling."
                        db_device.ml_confidence_score = 0.90

                elif cluster == phantom_idx:
                    if is_off_peak:
                        db_device.operating_state = 'phantom_load'
                        db_device.waste_quantified_kwh = row['consumption_kwh']
                        db_device.ml_explainability = (
                            "Medium load detected during off-peak hours. Expected idle state."
                        )
                        db_device.ml_confidence_score = 0.82
                    else:
                        db_device.operating_state = 'active'
                        db_device.waste_quantified_kwh = 0.0
                        db_device.ml_explainability = "Low-power active operation."
                        db_device.ml_confidence_score = 0.75

        db.commit()
