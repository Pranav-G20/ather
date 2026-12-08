from sqlalchemy.orm import Session
from datetime import datetime, timedelta
import random
from src.models.metrics import HEALTH_OPTIMAL, HEALTH_CRITICAL, ResourceMetric, DeviceEnergyFingerprint, SmartWasteBin, UserGamificationProfile, Alert, SustainabilityReward

class DataSeeder:
    """Generates realistic historical and initial state data for live demos."""
    
    def seed_all(self, db: Session):
        """Wipes and seeds all necessary demo data."""
        self.clear_database(db)
        self._seed_user_profile(db)
        self._seed_historical_metrics(db)
        self._seed_energy_fingerprints(db)
        self._seed_waste_bins(db)
        self._seed_initial_alerts(db)
        db.commit()

    def clear_database(self, db: Session):
        db.query(Alert).delete()
        db.query(SustainabilityReward).delete()
        db.query(ResourceMetric).delete()
        db.query(DeviceEnergyFingerprint).delete()
        db.query(SmartWasteBin).delete()
        db.query(UserGamificationProfile).delete()
        db.commit()

    def _seed_user_profile(self, db: Session):
        profile = UserGamificationProfile(
            user_id="demo-user",
            behavior_score=75.0,
            level=3,
            current_streak_days=5,
            badges='["Early Adopter", "Water Saver"]'
        )
        db.add(profile)

    def _seed_historical_metrics(self, db: Session):
        # Seed 24 hours of Water data
        now = datetime.utcnow()
        regions = ["Section-A", "Section-B", "Data-Center"]
        
        for i in range(96): # 15 min intervals for 24 hours
            ts = now - timedelta(minutes=15 * i)
            for region in regions:
                # Base flow with some randomness
                base = 20 if region == "Data-Center" else 10
                util = base + random.uniform(-2, 5)
                
                # Add a simulated peak/anomaly in history
                if i == 40 and region == "Section-A":
                    util = 85.0
                    status = HEALTH_CRITICAL
                else:
                    status = HEALTH_OPTIMAL
                
                m = ResourceMetric(
                    timestamp=ts,
                    resource_type='water_usage',
                    region=region,
                    utilization_percentage=util,
                    health_status=status
                )
                db.add(m)

    def _seed_energy_fingerprints(self, db: Session):
        regions = ["Facility-Alpha", "HQ-North"]
        devices = ["HVAC-System", "Main-Lighting", "Server-Rack-1"]
        now = datetime.utcnow()
        
        for region in regions:
            for device in devices:
                # Seed 12 hours of footprints
                for i in range(24): # 30 min intervals
                    ts = now - timedelta(minutes=30 * i)
                    is_off_peak = ts.hour < 8 or ts.hour > 18
                    
                    state = 'active'
                    cons = random.uniform(2.0, 5.0)
                    waste = 0.0
                    
                    if is_off_peak and random.random() > 0.7:
                        state = 'phantom_load'
                        cons = 0.8
                        waste = 0.8
                    
                    f = DeviceEnergyFingerprint(
                        timestamp=ts,
                        region=region,
                        device_type=device,
                        operating_state=state,
                        consumption_kwh=cons,
                        waste_quantified_kwh=waste,
                        is_off_peak=is_off_peak
                    )
                    db.add(f)

    def _seed_waste_bins(self, db: Session):
        locations = ["Cafeteria", "Main Lobby", "Dock-B", "Parking-East"]
        categories = ["Recyclable", "Biodegradable", "Non-Recyclable", "E-Waste"]
        
        for loc in locations:
            cat = random.choice(categories)
            fill = random.uniform(30.0, 95.0)
            b = SmartWasteBin(
                region=loc,
                waste_category=cat,
                current_fill_percentage=fill,
                requires_pickup=fill > 85
            )
            db.add(b)

    def _seed_initial_alerts(self, db: Session):
        # Create one 'unresolved' high priority alert for the intro of the demo
        alert = Alert(
            resource_type='Energy',
            priority='High',
            title='Critical Energy Waste Detected',
            reason='Facility-Alpha HVAC system is running at 60% load during locked-down off-peak hours. ML Confidence: 94%.',
            points_worth=50
        )
        db.add(alert)
        
        # Add a few resolved ones for history
        for i in range(3):
            resolved = Alert(
                resource_type='Water' if i % 2 == 0 else 'Waste',
                priority='Medium',
                title=f'Historical Issue #{i+1}',
                reason='Simulated historical event successfully mitigated by AI.',
                is_resolved=True,
                resolved_at=datetime.utcnow() - timedelta(hours=i+1)
            )
            db.add(resolved)
            
            reward = SustainabilityReward(
                action_description=f"Resolved Historical Issue #{i+1}",
                points_awarded=25,
                impact_category=resolved.resource_type,
                timestamp=resolved.resolved_at
            )
            db.add(reward)
