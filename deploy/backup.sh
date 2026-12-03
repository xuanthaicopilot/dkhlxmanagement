#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [ ! -f .env ]; then echo '.env missing' >&2; exit 1; fi
stamp=$(date -u +%Y%m%dT%H%M%SZ)
docker compose --env-file .env -f deploy/compose.yml exec -T manager dotnet DKHLX.Web.dll backup "/backups/dkhlx-${stamp}.db"
echo "Verified SQLite backup in volume: dkhlx-${stamp}.db. Copy to encrypted off-host storage separately."
