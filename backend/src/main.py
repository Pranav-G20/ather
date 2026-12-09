from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from src.database import init_db, SessionLocal
from src.api.routes import router as api_router
import os

app = FastAPI(
    title="AI-Driven Smart Resource Intelligence Platform",
    description="Backend API for Resource Intelligence, Simulations, and Analytics",
    version="1.0.0"
)

# Allow CORS for the Next.js frontend (or any external origin in demo mode)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # For out of the box demo purposes
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Serve the static frontend
frontend_dir = os.path.join(os.path.dirname(__file__), "..", "..", "frontend")

@app.get("/favicon.ico", include_in_schema=False)
async def favicon():
    return FileResponse(os.path.join(frontend_dir, "favicon.ico")) if os.path.exists(os.path.join(frontend_dir, "favicon.ico")) else None

@app.on_event("startup")
def on_startup():
    init_db()

    # First run only: give the dashboard usable history. No-op if data already exists.
    from src.services.simulation import ensure_initial_data
    db = SessionLocal()
    try:
        ensure_initial_data(db)
    finally:
        db.close()

    # Auto-wire the Alerting / ML Scoring Daemon
    from src.services.alerting import start_alerting_engine
    start_alerting_engine()

    # Start a background generator for "Live Demo" feel
    from src.services.simulation import generate_live_tick
    from src import settings
    import logging
    import threading
    import time
    def live_generator():
        while True:
            db = SessionLocal()
            try:
                generate_live_tick(db)  # one new reading per resource/region
            except Exception:
                # Never let one failed tick kill the generator thread silently.
                logging.getLogger("simulation").exception("Live generator tick failed")
            finally:
                db.close()
            time.sleep(settings.LIVE_GENERATOR_INTERVAL_SECONDS)
    
    threading.Thread(target=live_generator, daemon=True).start()

from src.api.water_routes import router as water_router
from src.api.cognitive_routes import router as cognitive_router
from src.api.electricity_routes import router as electricity_router
from src.api.sustainability_routes import router as sustainability_router
from src.api.vision_routes import router as vision_router
from src.api.logistics_routes import router as logistics_router
from src.api.alert_routes import router as alert_router
from src.api.demo_routes import router as demo_router

app.include_router(api_router, prefix="/api/v1")
app.include_router(water_router, prefix="/api/v1/water", tags=["Water Intelligence"])
app.include_router(cognitive_router, prefix="/api/v1/cognitive", tags=["Cognitive AI"])
app.include_router(electricity_router, prefix="/api/v1/electricity", tags=["Energy Disaggregation"])
app.include_router(sustainability_router, prefix="/api/v1/sustainability", tags=["Sustainability"])
app.include_router(vision_router, prefix="/api/v1/vision", tags=["Computer Vision"])
app.include_router(logistics_router, prefix="/api/v1/logistics", tags=["Waste Logistics"])
app.include_router(alert_router, prefix="/api/v1/alerts", tags=["Intelligent Alerts"])
app.include_router(demo_router, prefix="/api/v1/demo", tags=["Demo Management"])

if os.path.exists(frontend_dir):
    app.mount("/", StaticFiles(directory=frontend_dir, html=True), name="frontend")
