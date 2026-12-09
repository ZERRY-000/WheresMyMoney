# API image: build static binaries, then copy them into a distroless image (no shell,
# runs as nonroot). Config comes from env. The same image runs in docker-compose.yml
# (profile "app") and on AWS Lambda, through the Lambda Web Adapter copied in below.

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
# The base image starts in /home/nonroot, which only uid 65532 may enter. Lambda ignores USER
# and runs as its own uid, so it could not enter that folder and failed with
# Runtime.InvalidEntrypoint. /app is readable by everyone, so any uid can start from it.
WORKDIR /app
COPY --from=build /out/api /out/seed /app/
# Lambda Web Adapter: on Lambda, every file in /opt/extensions/ starts as an extension before
# the ENTRYPOINT. The adapter turns each Lambda event into a plain HTTP request to the API on
# AWS_LWA_PORT and waits for AWS_LWA_READINESS_CHECK_PATH (/healthz) first. Nothing starts it
# outside Lambda, so docker compose and CI run the API as before. Pinned so rebuilds match.
COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:1.0.0 /lambda-adapter /opt/extensions/lambda-adapter
EXPOSE 1323
# main.go stops gracefully on SIGTERM (docker stop)
ENTRYPOINT ["/app/api"]
