"""
API routes for resetting and seeding demo data.
"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from src.database import get_db
from src.services.data_seeder import DataSeeder

router = APIRouter()
seeder = DataSeeder()


@router.post("/reset")
def reset_and_seed_demo_data(db: Session = Depends(get_db)):
    """Wipes the database and re-seeds with fresh demo data."""
    seeder.seed_all(db)
    return {"status": "success", "message": "Demo environment reset and re-seeded successfully."}
