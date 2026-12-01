#!/usr/bin/env bash
# Сборка Linux-бинарников на ПК для выкладки (сервер не тянет компиляцию SDK Anthropic).
set -euo pipefail
cd "$(dirname "$0")/.."
export CGO_ENABLED=0 GOOS=linux GOARCH=amd64
go build -ldflags="-s -w" -o prebuilt/server_process ./main.go
go build -o prebuilt/bin/ ./cmd/seed ./cmd/seeddata ./cmd/createagent ./cmd/worker ./cmd/hashpass
ls -la prebuilt prebuilt/bin
