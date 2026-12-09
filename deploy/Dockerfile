# syntax=docker/dockerfile:1.7

# Muster runs as two processes from one image: the API (which serves the plugs and the
# console) and the worker. Both are non-root, read-only-friendly and carry no build
# toolchain into the final layer.

FROM python:3.12-slim AS build

ENV PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_CACHE_DIR=1 \
    UV_LINK_MODE=copy \
    # The default 30s is not enough for the larger wheels on a slow or contended
    # network, and a build that fails on a transient timeout wastes everyone's time.
    UV_HTTP_TIMEOUT=180

RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential \
 && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:0.5.11 /uv /usr/local/bin/uv

WORKDIR /build
COPY pyproject.toml README.md ./
COPY src ./src

# A virtual environment rather than a system install: it copies cleanly into the
# runtime layer and keeps the image free of pip metadata.
RUN uv venv /opt/venv \
 && VIRTUAL_ENV=/opt/venv uv pip install --no-cache "." "uvloop>=0.21" "httptools>=0.6"


FROM python:3.12-slim AS runtime

ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    MUSTER_LOG_JSON=true

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --system --gid 10001 muster \
 && useradd --system --uid 10001 --gid muster --home /app muster

WORKDIR /app
COPY --from=build /opt/venv /opt/venv
COPY migrations ./migrations
COPY scripts ./scripts

USER 10001:10001
EXPOSE 8080

# Readiness means the journal is writable. If it is not, Muster fails closed and this
# probe fails with it -- which is the behaviour an orchestrator should see.
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
    CMD curl -fsS http://localhost:8080/readyz || exit 1

ENTRYPOINT ["muster"]
CMD ["serve"]
