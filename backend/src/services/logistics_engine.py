import numpy as np
import pandas as pd
from datetime import datetime, timedelta
from sqlalchemy.orm import Session
from src.models.metrics import SmartWasteBin, ResourceMetric

class LogisticsOptimizationEngine:
    def __init__(self):
        self.TRUCK_CAPACITY_GAL = 2000
        self.BIN_CAPACITY_GAL = 50
        self.MPG_TRUCK = 5.0
        self.DIESEL_COST_GALLON = 4.20
        self.KG_CO2_PER_GALLON_DIESEL = 10.18

    def process_camera_waste_event(self, db: Session, category: str, confidence: float, region: str = "Central Facility"):
        """
        Ingests a live camera ML classification event, increasing the simulated fill
        capacity of that specific real-world bin category.
        """
        bin_record = db.query(SmartWasteBin).filter(
            SmartWasteBin.region == region,
            SmartWasteBin.waste_category == category
        ).first()

        if not bin_record:
            bin_record = SmartWasteBin(region=region, waste_category=category)
            db.add(bin_record)

        # A "piece" of waste takes up ~ 0.5% to 2.5% of a bin randomly based on category
        fill_increment = np.random.uniform(0.5, 2.5) if category in ['Biodegradable', 'Non-Recyclable'] else np.random.uniform(2.0, 5.0)

        # We inject minor error based on ML confidence. If confidence is low, it might be categorized wrong
        # taking up the wrong space. But here we just adjust the rolling confidence
        # Safe handling of nulls
        current_fills = bin_record.current_fill_percentage if bin_record.current_fill_percentage is not None else 0.0
        prev_conf = bin_record.average_cv_confidence
        
        # Exponential moving average for confidence
        safe_prev_conf = prev_conf if prev_conf is not None else 1.0
        bin_record.average_cv_confidence = (safe_prev_conf * 0.9) + (confidence * 0.1)
        bin_record.current_fill_percentage = min(100.0, current_fills + fill_increment)

        self._predict_overflow(bin_record)
        db.commit()

    def _predict_overflow(self, bin_record: SmartWasteBin):
        """
        Simple linear projection. (Delta fill since empty / time) to project 100%.
        """
        now = datetime.utcnow()
        if bin_record.last_emptied and bin_record.current_fill_percentage > 5:
            hours_elapsed = (now - bin_record.last_emptied).total_seconds() / 3600.0
            fill_rate_per_hour = bin_record.current_fill_percentage / max(0.1, hours_elapsed)
            
            remaining_fill = 100.0 - bin_record.current_fill_percentage
            hours_until_full = remaining_fill / max(0.1, fill_rate_per_hour)
            
            bin_record.predicted_overflow_time = now + timedelta(hours=hours_until_full)
            
            # Action threshold
            if bin_record.current_fill_percentage > 85.0 or hours_until_full < 4.0:
                bin_record.requires_pickup = True
            else:
                bin_record.requires_pickup = False

    def get_logistics_dashboard(self, db: Session):
        """
        Dynamically calculates the "Before/After AI" efficiency of pickup routes.
        Without AI, trucks drive rigid static routes every day picking up half-empty 
        and overflowing bins. With AI, they only drive to `requires_pickup == True` bins.
        """
        bins = db.query(SmartWasteBin).all()
        
        # If no bins exist yet, mock standard setup
        if not bins:
            return {"status": "waiting_for_camera_data"}
            
        total_bins = len(bins)
        pickup_bins = [b for b in bins if b.requires_pickup]
        
        # --- Static Route (No AI) ---
        # Drives to all bins regardless. Say 5 miles between bins average
        static_miles_driven = total_bins * 5.0
        static_fuel_used = static_miles_driven / self.MPG_TRUCK
        static_cost = static_fuel_used * self.DIESEL_COST_GALLON
        static_co2 = static_fuel_used * self.KG_CO2_PER_GALLON_DIESEL
        
        # Number of overflowing bins (waste spilled on floor)
        static_overflow_count = len([b for b in bins if b.current_fill_percentage >= 100.0])
        
        # --- AI Route (With Camera CV Confidence Fills) ---
        # Drives ONLY to bins requiring pickup. 
        ai_miles_driven = len(pickup_bins) * 5.0
        ai_fuel_used = ai_miles_driven / self.MPG_TRUCK
        ai_cost = ai_fuel_used * self.DIESEL_COST_GALLON
        ai_co2 = ai_fuel_used * self.KG_CO2_PER_GALLON_DIESEL
        
        efficiency_gain = 0
        if static_miles_driven > 0:
            efficiency_gain = ((static_miles_driven - ai_miles_driven) / static_miles_driven) * 100.0

        return {
            "route_optimization": {
                "before_ai": {
                    "miles_driven": float(static_miles_driven),
                    "fuel_cost": float(static_cost),
                    "carbon_emissions_kg": float(static_co2),
                    "overflowing_bins": static_overflow_count
                },
                "after_ai": {
                    "miles_driven": float(ai_miles_driven),
                    "fuel_cost": float(ai_cost),
                    "carbon_emissions_kg": float(ai_co2),
                    "efficiency_gain_pct": float(efficiency_gain)
                }
            },
            "active_bins": [
                {
                    "id": b.id,
                    "region": b.region,
                    "category": b.waste_category,
                    "fill_level": b.current_fill_percentage,
                    "requires_pickup": b.requires_pickup,
                    "cv_confidence": b.average_cv_confidence
                } for b in bins
            ]
        }
