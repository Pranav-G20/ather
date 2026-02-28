"""
Background daemon for periodically running the resource intelligence and alerting pipeline.
"""
import time
import threading
from src.database import SessionLocal
from src.services.ai_engine import ScoringEngine
from src.services.water_intelligence import WaterIntelligenceEngine
from src.services.electricity_intelligence import ElectricityIntelligenceEngine
from src.services.alert_engine import IntelligentAlertEngine

def alert_daemon():
    """
    Background Daemon that periodically queries new metrics, runs ML pipeline,
    and detects alert conditions.
    """
    scorer = ScoringEngine()
    water_scorer = WaterIntelligenceEngine()
    electric_scorer = ElectricityIntelligenceEngine()
    intelligent_alert_engine = IntelligentAlertEngine()

    while True:
        db = SessionLocal()
        try:
            # 1. Re-evaluate logic (updates DB metrics with raw scores)
            scorer.evaluate_health_scores(db)  # Global AI Engine
            water_scorer.analyze_water_usage(db)  # Specialized Water ML Engine
            electric_scorer.analyze_device_fingerprints(db)  # Phantom Load Extractor

            # 2. Process metrics to generate explainable Alert objects
            intelligent_alert_engine.process_telemetry_for_alerts(db)

        except Exception as e:
            # Log the exception specifically for the daemon to avoid silent failures
            print(f"[ALERT DAEMON ERROR] Critical failure in alerting loop: {e}", flush=True)
        finally:
            db.close()

        time.sleep(30)  # Poll every 30 seconds

def start_alerting_engine():
    """Wired to start alongside FastAPI backend."""
    thread = threading.Thread(target=alert_daemon, daemon=True)
    thread.start()
