"""
Data-retention for high-volume telemetry.

Only `resource_metrics` and `device_fingerprints` are purged, by `timestamp`. Alerts,
rewards, profiles, recommendations and waste bins are never touched.

Limitation: retention is age-based only. Rows imported from a real dataset keep their
own (possibly old) timestamps and are deleted like any other expired row; the importer
logs a warning when that will happen. Raise RETENTION_HOURS to keep longer history.
"""
import logging
import time
from datetime import datetime, timedelta
from typing import Optional
from sqlalchemy.orm import Session
from src.models.metrics import ResourceMetric, DeviceEnergyFingerprint
from src import settings

logger = logging.getLogger("retention")

RETAINED_MODELS = (ResourceMetric, DeviceEnergyFingerprint)


def purge_old_telemetry(
    db: Session,
    retention_hours: Optional[int] = None,
    batch_size: Optional[int] = None,
    now: Optional[datetime] = None,
    pause_seconds: float = 0.0,
) -> dict:
    """
    Delete telemetry older than the retention window, in small committed batches.

    Each batch is its own short transaction, so the SQLite write lock is held only briefly
    and concurrent inserts (the live generator) are not starved. A batch is "the oldest
    `batch_size` expired rows": we find the highest id in that batch and delete expired
    rows up to it, which avoids huge IN (...) lists.

    Returns {table_name: rows_deleted}.
    """
    hours = retention_hours if retention_hours is not None else settings.RETENTION_HOURS
    size = batch_size if batch_size is not None else settings.RETENTION_BATCH_SIZE
    cutoff = (now or datetime.utcnow()) - timedelta(hours=hours)
    deleted = {}

    for model in RETAINED_MODELS:
        total = 0
        while True:
            batch_ids = [
                row[0] for row in db.query(model.id)
                .filter(model.timestamp < cutoff)
                .order_by(model.id)
                .limit(size)
                .all()
            ]
            if not batch_ids:
                break
            last_id = batch_ids[-1]
            count = db.query(model).filter(
                model.timestamp < cutoff, model.id <= last_id
            ).delete(synchronize_session=False)
            db.commit()
            total += count
            if pause_seconds:
                time.sleep(pause_seconds)  # let other writers in between batches
        deleted[model.__tablename__] = total

    if any(deleted.values()):
        logger.info("Retention purge (older than %sh): %s", hours, deleted)
    return deleted
