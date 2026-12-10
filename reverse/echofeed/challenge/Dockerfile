# syntax=docker/dockerfile:1

FROM golang:1.24-alpine AS build
RUN apk add --no-cache git
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/server ./cmd/server

FROM alpine:3.22
RUN apk add --no-cache ca-certificates \
    && addgroup -g 10001 -S app \
    && adduser -u 10001 -S -G app app
WORKDIR /app
COPY --from=build /out/server /app/server
EXPOSE 8080
USER 10001:10001
ENTRYPOINT ["/app/server"]
