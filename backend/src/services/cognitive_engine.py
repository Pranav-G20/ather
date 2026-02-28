import json
from sqlalchemy.orm import Session
from src.models.metrics import UserGamificationProfile, Recommendation, ResourceMetric
import numpy as np
from datetime import datetime, timedelta

class CognitiveEngine:
    def __init__(self):
        pass

    def evaluate_user_behavior(self, db: Session, user_id: str):
        """
        Calculates adaptive behavioral scores based on real usage versus ML anomaly trends.
        """
        profile = db.query(UserGamificationProfile).filter(UserGamificationProfile.user_id == user_id).first()
        if not profile:
            profile = UserGamificationProfile(user_id=user_id)
            db.add(profile)
            db.commit()

        # Simulated Logic: Find recent user-associated anomalies (mock string matching for region)
        # In a real app, ResourceMetric would map strictly to user devices/meters
        recent_anomalies = db.query(ResourceMetric).filter(
            ResourceMetric.resource_type == 'water_usage',
            ResourceMetric.health_status.in_(['warning', 'critical']),
            ResourceMetric.timestamp >= datetime.utcnow() - timedelta(days=1)
        ).count()

        # Update Behavior Score
        if recent_anomalies == 0:
            profile.behavior_score = min(100.0, profile.behavior_score + 2.5)
            profile.current_streak_days += 1
        else:
            profile.behavior_score = max(0.0, profile.behavior_score - (recent_anomalies * 5.0))
            profile.current_streak_days = 0

        # Level up logic
        if profile.behavior_score > 80 and profile.current_streak_days > 7:
            if profile.level < 2:
                profile.level = 2
                self._award_badge(profile, "Water Saver V1")
        elif profile.behavior_score > 95 and profile.current_streak_days > 30:
            if profile.level < 3:
                profile.level = 3
                self._award_badge(profile, "Eco Champion")
                
        db.commit()
        return profile

    def _award_badge(self, profile: UserGamificationProfile, badge_name: str):
        badges = json.loads(profile.badges)
        if badge_name not in badges:
            badges.append(badge_name)
            profile.badges = json.dumps(badges)

    def generate_recommendation(self, db: Session, user_id: str):
        """
        Generates contextual recommendations and peer benchmarks based on recent behavior.
        """
        profile = self.evaluate_user_behavior(db, user_id)
        
        # 1. Anonymous Peer Benchmarking
        # Calculate a mock global average for 'water_usage' today
        today_metrics = db.query(ResourceMetric).filter(
            ResourceMetric.resource_type == 'water_usage',
            ResourceMetric.timestamp >= datetime.utcnow() - timedelta(days=1)
        ).all()
        
        global_avg = np.mean([m.utilization_percentage for m in today_metrics]) if today_metrics else 100.0
        
        # Mocking user's daily usage (randomized around global avg for demo)
        user_daily_usage = global_avg * np.random.uniform(0.7, 1.3)
        peer_comparison = ((user_daily_usage - global_avg) / global_avg) * 100.0 # e.g., -15% or +20%
        
        # 2. Formulate Nudge Content
        nudge_cat = "efficiency"
        content = ""
        
        if peer_comparison > 15.0:
            nudge_cat = "comparison"
            content = f"You are using {peer_comparison:.1f}% more water than similar households in your region. Consider taking shorter showers today!"
        elif profile.current_streak_days > 3:
            nudge_cat = "gamification"
            content = f"Great job! You're on a {profile.current_streak_days}-day streak of anomaly-free usage. Keep it up to reach Level {profile.level + 1}."
        else:
            content = "Tip: Checking for silent toilet leaks can save up to 200 gallons a day."

        # Adaptive logic: If the user previously dismissed similar nudges, alter strategy
        dismissed_past = db.query(Recommendation).filter(
            Recommendation.user_id == user_id,
            Recommendation.nudge_category == nudge_cat,
            Recommendation.user_response == -1
        ).count()
        
        if dismissed_past > 2 and nudge_cat == "comparison":
            # Pivot strategy if peer pressure isn't working
            nudge_cat = "efficiency"
            content = "We noticed higher usage. Upgrading to a low-flow showerhead pays for itself in just 3 months!"

        rec = Recommendation(
            user_id=user_id,
            nudge_category=nudge_cat,
            content=content,
            peer_benchmark_comparison=peer_comparison
        )
        db.add(rec)
        db.commit()
        db.refresh(rec)
        return rec
