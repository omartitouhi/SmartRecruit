FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# Réseau lent ou instable : cache npm conservé entre les builds, réessais et timeouts longs.
RUN --mount=type=cache,id=smartrecruit-npm,target=/root/.npm \
    npm ci --fetch-retries=5 --fetch-retry-mintimeout=5000 --fetch-timeout=120000
COPY . .
ARG VITE_USE_MOCKS=false
ARG VITE_MOCK_MODULES=
ENV VITE_USE_MOCKS=$VITE_USE_MOCKS VITE_MOCK_MODULES=$VITE_MOCK_MODULES
RUN npm run build

# BE-OPS-11 : nginx sans root, donc sur un port au-dessus de 1024.
FROM nginxinc/nginx-unprivileged:alpine
# Correctifs Alpine parus depuis la publication de l'image de base (Trivy bloque les failles critiques corrigeables).
USER root
RUN apk upgrade --no-cache
USER 101
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
