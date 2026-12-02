# API image: build static binaries, then copy them into a distroless image (no shell,
# runs as nonroot). Built by docker-compose.yml (profile "app"); config comes from env.

FROM golang:1.26-alpine AS build
WORKDIR /src
# modules first, so editing code doesn't re-download them
COPY go.mod go.sum ./
RUN go mod download
COPY . .
# CGO off: pgx and everything else is pure Go, so the binary runs without libc
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/api ./cmd/api \
 && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/seed ./cmd/seed

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/api /out/seed /app/
EXPOSE 1323
# main.go stops gracefully on SIGTERM (docker stop)
ENTRYPOINT ["/app/api"]
