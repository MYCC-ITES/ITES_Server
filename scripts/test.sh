#!/bin/sh
set -eu

cd "$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
docker compose build test
exec docker compose --profile test run --rm test
