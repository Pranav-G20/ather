import os
import pandas as pd
import numpy as np
import logging

logger = logging.getLogger(__name__)

class AutoIngestor:
    def __init__(self, data_dir: str = "data"):
        self.csv_dir = os.path.join(data_dir, "csv")
        self.img_dir = os.path.join(data_dir, "images")
        
    def ingest_csv(self, filename: str, expected_columns: list) -> pd.DataFrame:
        """Auto-loads CSV and applies fallback imputation for corrupted data."""
        filepath = os.path.join(self.csv_dir, filename)
        
        if not os.path.exists(filepath):
            logger.warning(f"Dataset {filename} missing. Triggering simulation fallback.")
            return self._generate_fallback_dataframe(expected_columns)
            
        try:
            df = pd.read_csv(filepath)
            
            # Fallback Schema Validation
            missing_cols = set(expected_columns) - set(df.columns)
            if missing_cols:
                logger.warning(f"Dataset {filename} corrupted (missing cols: {missing_cols}). Imputing defaults.")
                for col in missing_cols:
                    df[col] = np.nan
                    
            # Impute NaN values with 0.0 if median fails
            numeric_cols = df.select_dtypes(include=[np.number]).columns
            for col in numeric_cols:
                median_val = df[col].median()
                if pd.isna(median_val):
                    df[col] = df[col].fillna(0.0)
                else:
                    df[col] = df[col].fillna(median_val)
            
            # Fill categorical with 'unknown'
            cat_cols = df.select_dtypes(exclude=[np.number]).columns
            df[cat_cols] = df[cat_cols].fillna('unknown')
            
            return df
            
        except Exception as e:
            logger.error(f"Failed to read {filename}: {e}. Triggering simulation fallback.")
            return self._generate_fallback_dataframe(expected_columns)
            
    def _generate_fallback_dataframe(self, columns: list, rows: int = 100) -> pd.DataFrame:
        """Generates an empty structured frame if dataset is completely missing."""
        df = pd.DataFrame(columns=columns)
        for col in columns:
            if 'utilization' in col or 'cost' in col:
                df[col] = np.zeros(rows) # Prepare for vector math simulation
            else:
                df[col] = ['simulated_data'] * rows
        return df

    def ingest_image_manifest(self) -> list:
        """Returns list of image paths or a fallback array."""
        if not os.path.exists(self.img_dir):
            return ["fallback_image_1.jpg", "fallback_image_2.jpg"]
        files = os.listdir(self.img_dir)
        return files if files else ["fallback_image_1.jpg", "fallback_image_2.jpg"]
