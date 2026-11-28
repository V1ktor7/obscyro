FROM python:3.13-slim

WORKDIR /app

# Processor-only torch first: the default build carries the drivers of a
# graphics card, which this service does not have and would pay for in size.
COPY requirements.txt .
RUN pip install --no-cache-dir torch==2.8.0 --index-url https://download.pytorch.org/whl/cpu \
    && pip install --no-cache-dir -r requirements.txt

# The weights are part of the image: a container that starts never fetches
# anything, and what it serves is the revision the catalog names. Only what the
# fetch needs is copied before it, so that a change of code does not fetch half
# a gigabyte again.
ENV MODEL_DIR=/models
COPY models.json ./
COPY app/__init__.py app/catalog.py app/
COPY scripts/__init__.py scripts/fetch_weights.py scripts/
RUN python -m scripts.fetch_weights

COPY . .
RUN python -c "import app.main; print('model-service import ok')"

# From here on, no network: the service reads its weights from the disk.
ENV HF_HUB_OFFLINE=1 \
    TRANSFORMERS_OFFLINE=1 \
    HF_HUB_DISABLE_TELEMETRY=1
EXPOSE 8080
CMD ["sh", "-c", "echo starting on port $PORT && uvicorn app.main:app --host 0.0.0.0 --port $PORT --log-level info"]
