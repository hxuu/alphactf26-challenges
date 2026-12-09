# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM golang:1.24-alpine AS gobuild
RUN apk add --no-cache git
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/server ./cmd/server

FROM alpine:3.22 AS assets
RUN apk add --no-cache bash curl tar
COPY scripts/fetch-assets.sh /tmp/fetch-assets.sh
RUN DATA_DIR=/assets bash /tmp/fetch-assets.sh

FROM alpine:3.22
RUN apk add --no-cache ca-certificates \
    && addgroup -g 10001 -S app \
    && adduser -u 10001 -S -G app app \
    && mkdir -p /data \
    && chown app:app /data
WORKDIR /app
COPY --from=gobuild /out/server /app/server
COPY --from=web /web/dist /app/web
COPY --from=assets /assets/tiles/algeria.pmtiles /app/tiles/algeria.pmtiles
COPY --from=assets /assets/glyphs /app/glyphs
ENV PORT=8080 \
    FRONTEND_DIR=/app/web \
    DATA_DIR=/data \
    TILES_PATH=/app/tiles/algeria.pmtiles \
    GLYPHS_DIR=/app/glyphs
EXPOSE 8080
USER 10001:10001
ENTRYPOINT ["/app/server"]
