# Panfilo AI Runtime — FastAPI service (not a Cloudflare Worker).
# Build only on CI / Workers Builds / remote Linux — never require local Docker.
FROM python:3.12-slim

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8081

# libpq shared lib for any non-binary fallback; the wheel is still psycopg[binary].
RUN apt-get update \
  && apt-get install -y --no-install-recommends libpq5 \
  && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml README.md ./
COPY app ./app

# Explicit binary+pool before editable install so slim images never miss the C wheel.
RUN pip install --no-cache-dir "psycopg[binary,pool]>=3.2.0" \
  && pip install --no-cache-dir -e .

EXPOSE 8081
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8081"]
