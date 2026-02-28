"""
API routes for computer vision-based waste classification and logistics events.
"""
import io
import base64
import random
import numpy as np
from PIL import Image
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session
from src.database import get_db
from src.services.logistics_engine import LogisticsOptimizationEngine

import logging

router = APIRouter()
logistics = LogisticsOptimizationEngine()
logger = logging.getLogger("vision")
logging.basicConfig(level=logging.INFO)


class ImagePayload(BaseModel):
    """Payload containing base64 encoded image data for waste analysis."""
    image_data: str  # Base64 encoded image string


def analyze_frame(image: Image.Image, db: Session):
    """
    Simulates an Explainable AI CV model.
    Extracts high-level deterministic 'features' from the image to generate
    reproducible classifications and explainability strings without needing an actual CNN.
    """
    # Resize heavily to simulate "downsampling" for speed and normalize inputs
    img = image.resize((64, 64)).convert('RGB')
    data = np.array(img)

    # Calculate some raw features to drive deterministic behavior
    avg_color = data.mean(axis=(0, 1))
    brightness = data.mean()
    variance = data.var()

    # Simple pseudo-random seed based on image characteristics
    # so the same frame predicts the same thing
    seed_val = int(brightness + variance + sum(avg_color))
    random.seed(seed_val)

    classes = [
        {
            "category": "Biodegradable (Kitchen Waste)",
            "features": [
                "Organic cellular structure detected",
                "High moisture content signature",
                "Irregular decomposition perimeter"
            ],
            "suggestion": "Suitable for municipal composting. Please remove any produce stickers or rubber bands."
        },
        {
            "category": "Recyclable (Plastics/PET)",
            "features": [
                "Polymer spectral signature identified",
                "High specular highlights (Reflective)",
                "Geometric mold markers detected (Cylindrical)"
            ],
            "suggestion": "Rinse and dry before disposal. Keep the cap on if possible."
        },
        {
            "category": "Recyclable (Paper/Cardboard)",
            "features": [
                "Cellulose fiber orientation detected",
                "Matte surface texture with low reflectivity",
                "Planar structural edges"
            ],
            "suggestion": "Ensure it's not contaminated with food or gease. Flatten boxes to save space."
        },
        {
            "category": "Non-Recyclable (Residual)",
            "features": [
                "Composite multi-layer material detected",
                "Contaminated specialized film recognized",
                "Non-standard spectral response"
            ],
            "suggestion": "Must be disposed of in standard landfill waste. Not suitable for single-stream circularity."
        }
    ]

    # Deterministic selection based on image data
    idx = seed_val % len(classes)
    prediction = classes[idx]
    confidence = 0.85 + (seed_val % 140) / 1000.0 # 0.85 to 0.99

    # If the variance is very low, it might be an empty table or wall
    if variance < 80:
        prediction = {
            "category": "No Object Detected",
            "features": ["Low spatial variance", "Uniform background dominant"],
            "suggestion": "Please place an item clearly in the center of the frame against a contrasting background."
        }
        confidence = 0.60 + (seed_val % 100) / 1000.0

    # Reset seed so we don't pollute global random state too badly
    random.seed()

    # Integrate to Physical Sub-System
    if prediction["category"] != "No Waste Detected":
        # Match one of the seeded regions to show the impact on the dashboard
        target_region = "Cafeteria"
        logger.info(f"Processing camera event for {prediction['category']} in {target_region}")
        try:
            logistics.process_camera_waste_event(db, prediction["category"], confidence, region=target_region)
        except Exception as e:
            logger.error(f"Logistics update failed: {str(e)}")
            raise e

    return {
        "category": prediction["category"],
        "confidence": confidence,
        "salient_features": random.sample(
            prediction["features"], min(2, len(prediction["features"]))
        ),
        "suggestion": prediction["suggestion"]
    }


@router.post("/analyze")
def analyze_waste_camera(payload: ImagePayload, db: Session = Depends(get_db)):
    """
    Accepts a base64 encoded frame, processes it entirely in memory,
    and returns CV classifications. The image is IMMEDIATELY discarded
    after leaving this function context (Privacy-First Design).
    """
    try:
        _, encoded = (
            payload.image_data.split(",", 1)
            if "," in payload.image_data
            else ("", payload.image_data)
        )

        # Decode base64 to raw bytes
        try:
            image_bytes = base64.b64decode(encoded)
        except Exception as be:
            logger.error(f"Base64 decode failed: {str(be)}")
            raise Exception(f"Invalid base64 encoding: {str(be)}")

        # Load directly into memory with PIL
        try:
            with Image.open(io.BytesIO(image_bytes)) as img:
                result = analyze_frame(img, db)
        except Exception as pe:
            logger.error(f"PIL Image open/process failed: {str(pe)}")
            raise Exception(f"PIL/CV processing error: {str(pe)}")

        # img is automatically closed and garbage collected. No files written.
        return result

    except Exception as e:
        raise HTTPException(
            status_code=400,
            detail=f"Image processing failed: {str(e)}"
        ) from e
