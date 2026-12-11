# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM golang:1.26-alpine AS gobuild
RUN apk add --no-cache git
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/server ./cmd/server

FROM alpine:3.22
RUN apk add --no-cache ca-certificates \
    && addgroup -g 10001 -S app \
    && adduser -u 10001 -S -G app app \
    && mkdir -p /data \
    && chown app:app /data
WORKDIR /app
COPY --from=gobuild /out/server /app/server
COPY --from=web /web/dist /app/web
ENV PORT=8080 \
    FRONTEND_DIR=/app/web \
    DATA_DIR=/data
EXPOSE 8080
USER 10001:10001
ENTRYPOINT ["/app/server"]
