FROM golang:1.25 AS local

WORKDIR /usr/src/app

RUN go install github.com/cosmtrek/air@v1.51.0 && \
    go install -tags 'postgres' github.com/golang-migrate/migrate/v4/cmd/migrate@v4.17.0

COPY go.mod go.sum ./
RUN go mod download

RUN apt-get update && apt-get install -y sshpass

COPY . .

CMD ["air"]

FROM golang:1.25 AS builder

WORKDIR /usr/src/app

# Install migrate tool
RUN CGO_ENABLED=0 GOOS=linux go install -tags 'postgres' github.com/golang-migrate/migrate/v4/cmd/migrate@v4.17.0

# Copy and download dependencies first for better layer caching
COPY go.mod go.sum ./
RUN go mod download

# Create necessary directories
RUN mkdir -p /usr/src/app/tmp/bin

# Only Go sources invalidate the server build.
COPY main.go ./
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

# Готовые бинарники из prebuilt/ (собраны на ПК: на сервере 2 ГБ памяти, компилятору SDK Anthropic не хватает).
# Если папка пустая — собираем здесь, как раньше.
COPY prebuilt/ ./prebuilt/
RUN if [ -f prebuilt/server_process ]; then       cp prebuilt/server_process /usr/src/app/tmp/server_process && cp prebuilt/bin/* /usr/src/app/tmp/bin/;     else       CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /usr/src/app/tmp/server_process ./main.go &&       CGO_ENABLED=0 GOOS=linux go build -o /usr/src/app/tmp/bin/ ./cmd/seed ./cmd/seeddata ./cmd/createagent ./cmd/worker ./cmd/hashpass;     fi

FROM node:22-alpine AS frontend
WORKDIR /ui
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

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

COPY --from=frontend /ui/dist ./web/dist
COPY db/migrations /usr/bin/app/db/migrations

# Copy server executable and migrate tool
COPY --from=builder --chmod=755 /usr/src/app/tmp/server_process /usr/bin/app/server_process
COPY --from=builder --chmod=755 /go/bin/migrate /usr/bin/migrate

# Copy command executables
COPY --from=builder --chmod=755 /usr/src/app/tmp/bin/ /usr/bin/app/cmd/

ENV SERVER_PORT=8000

EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
    CMD curl -sf "http://localhost:${SERVER_PORT}/api/health" || exit 1

CMD ["/usr/bin/app/entrypoint.sh"]
