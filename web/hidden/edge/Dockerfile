FROM golang:1.22-alpine AS build

WORKDIR /src

COPY go.mod go.sum ./
RUN go mod download

COPY main.go .
RUN CGO_ENABLED=0 go build -o /out/hidden-edge ./main.go

FROM alpine:3.20
WORKDIR /app
COPY --from=build /out/hidden-edge /app/hidden-edge

USER 10001:10001

EXPOSE 8080

CMD ["/app/hidden-edge"]
