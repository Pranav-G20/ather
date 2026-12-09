FROM python:3.11-slim

WORKDIR /app

COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/src/ ./src/

# main.py resolves the frontend as <src>/../../frontend, i.e. /frontend
COPY frontend/ /frontend/

CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8000"]
