# The API as Render runs it: the same Python version, hash-locked packages and start command.
# Used by monitoring/compose.yaml; Render itself builds from render.yaml, not from this file.
FROM python:3.13-slim

WORKDIR /app
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir --require-hashes -r backend/requirements.txt

COPY backend backend
COPY data-pipeline/output data-pipeline/output
COPY data-pipeline/reference data-pipeline/reference

USER nobody
EXPOSE 8000
CMD ["uvicorn", "main:app", "--app-dir", "backend", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
