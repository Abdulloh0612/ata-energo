ARG USE_PREBUILT=false

FROM golang:1.25 AS local

WORKDIR /usr/src/app

RUN go install github.com/cosmtrek/air@v1.51.0 && \
    go install -tags 'postgres' github.com/golang-migrate/migrate/v4/cmd/migrate@v4.17.0

COPY go.mod go.sum ./
RUN go mod download

RUN apt-get update && apt-get install -y sshpass

COPY . .

CMD ["air"]

FROM node:22-alpine AS frontend
WORKDIR /ui
COPY web/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY web/ ./
RUN NODE_OPTIONS=--max-old-space-size=768 RAYON_NUM_THREADS=2 GOMAXPROCS=2 npm run build

FROM golang:1.25 AS build-tools

WORKDIR /usr/src/app

ENV CGO_ENABLED=0 GOOS=linux GOFLAGS=-p=1 GOMAXPROCS=2 GOGC=50 GOMEMLIMIT=512MiB

# Finish the frontend before starting Go compilation to limit peak memory.
COPY --from=frontend /ui/dist ./web/dist
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    go install -tags postgres github.com/golang-migrate/migrate/v4/cmd/migrate@v4.17.0

FROM build-tools AS backend-false

ARG GO_BUILD_JOBS=1
ARG GO_BUILD_MEMORY_LIMIT=512MiB
ARG GO_BUILD_GC_PERCENT=50

COPY go.mod go.sum main.go ./
COPY cmd/ ./cmd/
COPY db/ ./db/
COPY docs/ ./docs/
COPY handlers/ ./handlers/
COPY middleware/ ./middleware/
COPY pkg/ ./pkg/
COPY server/ ./server/
COPY services/ ./services/
COPY types/ ./types/
COPY config/ ./config/

# Limit compiler memory for the large generated Anthropic SDK package.
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    export GOFLAGS="-p=${GO_BUILD_JOBS}" GOMEMLIMIT="${GO_BUILD_MEMORY_LIMIT}" GOGC="${GO_BUILD_GC_PERCENT}" && \
    sdk_gcflags='github.com/anthropics/anthropic-sdk-go/v2=-c=1 -l -dwarf=false' && \
    mkdir -p /out/bin && \
    go build -gcflags="$sdk_gcflags" -ldflags='-s -w' -o /out/bin/ \
      . ./cmd/seed ./cmd/seeddata ./cmd/createagent ./cmd/worker ./cmd/hashpass && \
    mv /out/bin/ata-energo /out/server_process

FROM build-tools AS backend-true

COPY prebuilt/server_process /out/server_process
COPY prebuilt/bin/ /out/bin/

FROM backend-${USE_PREBUILT} AS builder

FROM alpine:3.19 AS production

WORKDIR /usr/bin/app

# Install required packages and create directories in a single layer
RUN apk add --no-cache bash curl tzdata && \
    mkdir -p /usr/bin/app/cmd/logger

# Настройки приходят из docker-compose (env_file: .env + environment), .env в образ не кладём
COPY docker/app/health-check.sh /usr/bin/app/health-check.sh
COPY docker/app/entrypoint.sh /usr/bin/app/entrypoint.sh
# на случай Windows-переводов строк (CRLF)
RUN sed -i 's/\r$//' /usr/bin/app/entrypoint.sh /usr/bin/app/health-check.sh && \
    chmod +x /usr/bin/app/entrypoint.sh /usr/bin/app/health-check.sh

COPY --from=builder /usr/src/app/web/dist ./web/dist
COPY db/migrations /usr/bin/app/db/migrations

# Copy server executable and migrate tool
COPY --from=builder --chmod=755 /out/server_process /usr/bin/app/server_process
COPY --from=builder --chmod=755 /go/bin/migrate /usr/bin/migrate

# Copy command executables
COPY --from=builder --chmod=755 /out/bin/ /usr/bin/app/cmd/

ENV SERVER_PORT=8000

EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
    CMD curl -sf "http://localhost:${SERVER_PORT}/api/health" || exit 1

CMD ["/usr/bin/app/entrypoint.sh"]
