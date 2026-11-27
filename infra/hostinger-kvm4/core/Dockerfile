FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    SMARAN_EDGE_DATA_DIR=/data

WORKDIR /app

RUN addgroup --system smaran && adduser --system --ingroup smaran smaran \
    && mkdir -p /data && chown -R smaran:smaran /data

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY main.py .
USER smaran

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/health', timeout=3)" || exit 1

# --no-access-log ensures zero IP/URL logging for privacy
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8080", "--no-access-log", "--proxy-headers"]
