# Interpréteurs WebAssembly, à l'empreinte figée par package-lock.json.
FROM node:24-alpine AS runtimes
WORKDIR /runtimes
COPY runtimes/package.json runtimes/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

FROM python:3.13-slim
WORKDIR /app

COPY requirements.txt .
RUN --mount=type=cache,id=smartrecruit-pip,target=/root/.cache/pip \
    for i in 1 2 3 4 5; do \
      pip install --default-timeout=120 --retries=5 -r requirements.txt && exit 0; \
      echo "pip a échoué (essai $i/5), nouvelle tentative..."; sleep 10; \
    done; exit 1
RUN python -m pip uninstall -y pip

COPY app ./app
COPY runtimes/prelude.* /tmp/runtimes/
COPY --from=runtimes /runtimes/node_modules /tmp/runtimes/node_modules
RUN python -m app.build /tmp/runtimes/node_modules /app/runtimes/dist && rm -rf /tmp/runtimes

# Sans privilèges, UID fixe (requis par runAsNonRoot sous Kubernetes).
RUN useradd --system --uid 10001 --no-create-home app
USER 10001

EXPOSE 8090
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8090", "--no-access-log"]
