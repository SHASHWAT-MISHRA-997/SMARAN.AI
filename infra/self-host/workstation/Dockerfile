FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    curl \
    git \
    ripgrep \
    openssh-client \
    nodejs \
    npm \
    chromium \
    libgl1 \
    libglib2.0-0 \
    libmagic1 \
    espeak-ng \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

ENV DATA_DIR=/app/data \
    HF_HOME=/app/data/models \
    HUGGINGFACE_HUB_CACHE=/app/data/models/hub \
    PYTHONUNBUFFERED=1

COPY backend/requirements.txt .
RUN grep -vi '^pywebview' requirements.txt > requirements-headless.txt \
    && pip install --no-cache-dir -r requirements-headless.txt

COPY backend/app/ ./app/
COPY backend/bootstrapper.py ./bootstrapper.py
COPY backend/frontend_dist/ ./frontend_dist/
COPY backend/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh \
    && chmod +x /usr/local/bin/docker-entrypoint.sh

RUN mkdir -p /app/data/uploads /app/data/chroma /app/data/models/hub /workspace

EXPOSE 3003

HEALTHCHECK --interval=30s --timeout=10s --start-period=25s --retries=3 \
    CMD curl -fsS http://127.0.0.1:3003/api/test/ping || exit 1

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
