FROM node:22-alpine AS builder
WORKDIR /app

# Install native build tools for packages with native addons (better-sqlite3, serialport)
RUN apk add --no-cache python3 make g++

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ── Runtime image ────────────────────────────────────────────────────────────
FROM node:22-alpine AS runtime
WORKDIR /app

RUN apk add --no-cache python3 make g++ && \
    addgroup -S relay && adduser -S relay -G relay

COPY package*.json ./
RUN npm ci --omit=dev && \
    apk del python3 make g++

COPY --from=builder /app/dist ./dist

RUN mkdir -p /data && chown relay:relay /data
VOLUME ["/data"]

USER relay

EXPOSE 3000

ENV RELAY_DEVICE_TOKEN=""
ENV RELAY_API_URL="https://app.getrelay.software"
ENV GATEWAY_PORT="3000"
ENV LOG_LEVEL="info"

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "dist/main.js", "--config", "/data/relay-gateway.json"]
