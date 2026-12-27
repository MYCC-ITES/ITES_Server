FROM node:22-alpine AS frontend-build

WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build


FROM python:3.12-slim AS app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

COPY backend/requirements.txt /tmp/requirements.txt
RUN python -m pip install --no-cache-dir -r /tmp/requirements.txt

COPY backend /app/backend
COPY wsgi.py /app/wsgi.py
COPY --from=frontend-build /build/frontend/dist /app/frontend/dist

RUN groupadd --system ites \
    && useradd --system --gid ites --create-home ites \
    && mkdir -p /app/instance/uploads \
    && chown -R ites:ites /app/instance \
    && chmod +x /app/backend/docker-test.sh

USER ites

EXPOSE 5000

CMD ["gunicorn", "--bind", "0.0.0.0:5000", "--workers", "1", "--timeout", "120", "--access-logfile", "-", "--error-logfile", "-", "wsgi:app"]
