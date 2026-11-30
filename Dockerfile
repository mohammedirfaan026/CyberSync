FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY apps/api/requirements.lock.txt ./apps/api/requirements.lock.txt
RUN pip install -r apps/api/requirements.lock.txt

COPY apps/api ./apps/api
COPY ml ./ml
COPY fixtures ./fixtures

RUN mkdir -p /app/storage

ENV STORAGE_DIR=/app/storage \
    MODEL_PATH=/app/ml/artifacts/conversion_model_v1.joblib \
    DEMO_MODE=true

EXPOSE 8080

CMD ["sh", "-c", "uvicorn apps.api.main:app --host 0.0.0.0 --port ${PORT:-8080}"]
