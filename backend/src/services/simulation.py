import numpy as np
import pandas as pd
from sqlalchemy.orm import Session
from src.models.metrics import ResourceMetric, DeviceEnergyFingerprint, HEALTH_OPTIMAL, HEALTH_WARNING, HEALTH_CRITICAL
from src import settings
from src.ingestion.loaders import AutoIngestor
import random
import logging
from datetime import datetime, timedelta
from typing import Optional

logger = logging.getLogger("simulation")
logging.basicConfig(level=logging.INFO)

def simulate_system_dynamics(time_vector: np.ndarray, base_load: float, frequency: float, noise_level: float) -> np.ndarray:
    """
    MATLAB-style vectorized simulation.
    Generates dynamic resource loads using sine waves and random gaussian noise.
    """
    signal = base_load + 20 * np.sin(2 * np.pi * frequency * time_vector)
    noise = np.random.normal(0, noise_level, len(time_vector))
    utilization_matrix = np.clip(signal + noise, 0, 100) # Clamp between 0% and 100%
    return utilization_matrix

def generate_simulation_data(
    db: Session,
    days: int = 7,
    data_points_per_day: int = 24,
    points: Optional[int] = None,
    step: Optional[timedelta] = None,
):
    """
    Auto-wired engine: 
    1. Tries to ingest dataset.
    2. If missing/corrupted, fires MATLAB-style arrays for synthetic replacement.

    By default generates `days * data_points_per_day` hourly points of history.
    Pass `points` (and optionally `step`, the spacing between points) to generate an
    exact number of points instead, e.g. a single "live" reading per series.
    """
    ingestor = AutoIngestor()
    
    # Try fetching dataset or auto-create fallback schema
    df = ingestor.ingest_csv("telemetry.csv", expected_columns=['timestamp', 'resource_type', 'region', 'utilization_percentage', 'cost_per_unit'])
    
    resource_types = ['water_usage', 'energy']
    regions = ['Section-A', 'Section-B', 'Facility-Alpha', 'HQ-North', 'Data-Center']

    now = datetime.utcnow()
    imported = []  # rows loaded from a real dataset (see the retention warning below)
    total_points = points if points is not None else days * data_points_per_day
    step = step or timedelta(hours=1)
    
    time_vector = np.linspace(0, days, total_points) # MATLAB style time array
    metrics = []

    for r_type in resource_types:
        for region in regions:
            # Check if df has actual data for this resource/region combination, else simulate
            subset = df[(df.get('resource_type') == r_type) & (df.get('region') == region)]
            
            if len(subset) == 0 or 'simulated_data' in subset.get('region', []):
                # Data missing, auto-wire to vectorized simulation engine
                base_load = np.random.uniform(30, 60)
                freq = np.random.uniform(0.5, 2.0) # Daily cycles
                noise = np.random.uniform(5, 15)
                
                utilization_array = simulate_system_dynamics(time_vector, base_load, freq, noise)
                
                for i in range(total_points):
                    timestamp = now - step * (total_points - i)
                    util_val = float(utilization_array[i])
                    
                    health = HEALTH_OPTIMAL
                    if util_val > 90: health = HEALTH_CRITICAL
                    elif util_val > 75: health = HEALTH_WARNING
                    
                    if r_type == 'waste_segregation': cost = 0.15
                    elif r_type == 'energy': 
                        cost = 0.40
                        # Also generate sub-metered device fingerprints for the Energy Disaggregation engine
                        devices = ['HVAC-System', 'Main-Lighting', 'Server-Rack-1']
                        for dev in devices:
                            dev_util = np.random.uniform(0.1, 5.0)
                            if np.random.random() > 0.8: # Occasional phantom load anomaly
                                dev_util += np.random.uniform(1.0, 3.0)
                            
                            db.add(DeviceEnergyFingerprint(
                                region=region,
                                device_type=dev,
                                timestamp=timestamp,
                                consumption_kwh=dev_util
                            ))
                    elif r_type == 'water_usage': 
                        cost = 0.08
                        # Introduce bursts/leaks natively into the array for ML to find
                        if np.random.random() > 0.98:
                             util_val = np.random.uniform(90, 150) # Pipe Burst
                    else: cost = 0.05
                    
                    metrics.append(
                        ResourceMetric(
                            timestamp=timestamp,
                            resource_type=r_type,
                            region=region,
                            utilization_percentage=util_val,
                            cost_per_unit=cost,
                            health_status=health
                        )
                    )
            else:
                # Iterate over real/imputed dataset
                for _, row in subset.iterrows():
                    metric = ResourceMetric(
                        timestamp=pd.to_datetime(row.get('timestamp', now)),
                        resource_type=row.get('resource_type'),
                        region=row.get('region'),
                        utilization_percentage=float(row.get('utilization_percentage', 50.0)),
                        cost_per_unit=float(row.get('cost_per_unit', 0.1)),
                        health_status=HEALTH_OPTIMAL # ML scorer will re-evaluate this later
                    )
                    imported.append(metric)
                    metrics.append(metric)

    db.add_all(metrics)
    db.commit()
    _warn_if_imported_rows_expire(imported)
    logger.info(f"Simulation completed: {len(metrics)} metrics and {total_points * len(regions)} fingerprints generated.")
    return len(metrics)


def _warn_if_imported_rows_expire(imported) -> None:
    """
    Imported dataset rows are NOT protected from the retention policy: the purge deletes
    any telemetry older than RETENTION_HOURS, whatever its origin. Say so loudly instead of
    letting historical data vanish silently on the next purge cycle.
    """
    if not imported:
        return
    cutoff = datetime.utcnow() - timedelta(hours=settings.RETENTION_HOURS)
    try:
        expiring = sum(1 for metric in imported if metric.timestamp < cutoff)
    except TypeError:  # e.g. timezone-aware timestamps cannot be compared with a naive cutoff
        logger.warning(
            "Imported %d dataset rows; their timestamps could not be compared with the %dh "
            "retention window. Rows older than RETENTION_HOURS are deleted by the periodic purge.",
            len(imported), settings.RETENTION_HOURS)
        return
    if expiring:
        logger.warning(
            "%d of %d imported dataset rows are older than RETENTION_HOURS=%d and will be deleted "
            "by the periodic retention purge. Increase RETENTION_HOURS to keep imported history.",
            expiring, len(imported), settings.RETENTION_HOURS)


def generate_live_tick(db: Session):
    """One new reading per resource/region, timestamped just now (the live-demo feed)."""
    return generate_simulation_data(db, points=1, step=timedelta(seconds=1))


def ensure_initial_data(db: Session, days: Optional[int] = None) -> int:
    """
    Populate the dashboard with history on first run only.

    Does nothing when resource_metrics already holds any rows, so restarting the app (or
    running after /api/v1/demo/reset) never duplicates data. Returns rows created.
    """
    if db.query(ResourceMetric.id).first() is not None:
        return 0
    days = days if days is not None else settings.INITIAL_DATA_DAYS
    return generate_simulation_data(db, days=days, data_points_per_day=24)
