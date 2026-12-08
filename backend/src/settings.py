"""
Runtime tunables, read from environment variables with safe defaults.

Invalid or non-positive values fall back to the default instead of crashing the app.
"""
import os


def env_int(name: str, default: int, minimum: int = 1) -> int:
    """Read an integer env var; fall back to `default` if unset, malformed or < `minimum`."""
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = int(raw)
    except ValueError:
        return default
    return value if value >= minimum else default


# --- Data retention (resource_metrics and device_fingerprints only) ---
# 168h = 7 days, which matches the 7-day window the sustainability engine reads.
# LIMITATION: the purge is purely age-based and cannot tell generated rows from imported
# ones. Rows loaded from a real dataset (data/csv/telemetry.csv) or created via /simulate
# with days > RETENTION_HOURS/24 are deleted too once older than this. Raise RETENTION_HOURS
# to keep longer history. (A warning is logged when imported rows fall outside the window.)
RETENTION_HOURS = env_int("RETENTION_HOURS", 168)
RETENTION_BATCH_SIZE = env_int("RETENTION_BATCH_SIZE", 1000)
RETENTION_INTERVAL_SECONDS = env_int("RETENTION_INTERVAL_SECONDS", 600)

# --- Analysis windows: ML engines only look at the most recent N rows ---
ANALYSIS_WINDOW_ROWS = env_int("ANALYSIS_WINDOW_ROWS", 5000)

# --- Demo data ---
# Days of hourly history generated once, when resource_metrics is empty.
INITIAL_DATA_DAYS = env_int("INITIAL_DATA_DAYS", 7)
# Seconds between live-demo ticks (1 data point per resource/region per tick).
LIVE_GENERATOR_INTERVAL_SECONDS = env_int("LIVE_GENERATOR_INTERVAL_SECONDS", 30)
